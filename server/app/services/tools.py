"""Bounded Function Calling tool registry with read/write separation and approval handoff."""
from __future__ import annotations

from dataclasses import dataclass
import json
import time
from typing import Any, Callable, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..security import CurrentUser
from ..workflow import audit, owned


class ToolInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class QueryHistoryArgs(ToolInput):
    lead_id: str | None = Field(default=None, min_length=1, max_length=80, description="可选：线索 ID，留空默认查询当前线索")
    project_id: str | None = Field(default=None, min_length=1, max_length=80, description="可选：项目 ID，留空默认查询当前项目")


class LookupStandardArgs(ToolInput):
    topic: str = Field(min_length=1, max_length=80, description="家装工序或主材关键词，如 防水、水电、岩板台面、定制柜、木门、吊顶")


class SearchKnowledgeArgs(ToolInput):
    query: str = Field(min_length=1, max_length=240, description="要在已授权家装知识库与附件中检索的问题或关键词")
    top_k: int = Field(default=3, ge=1, le=8, description="返回的相关切片数量（1-8）")


class ProposeApprovalActionArgs(ToolInput):
    action_type: Literal["task", "change_request"] = Field(description="待审批动作类型：task（待办任务）或 change_request（变更草稿）")
    idempotency_key: str = Field(min_length=1, max_length=80, description="幂等键，防止同一动作重复提案")
    title: str = Field(min_length=1, max_length=240, description="任务或变更标题")
    description: str = Field(default="", max_length=2000, description="详细说明（变更建议必填说明）")
    owner_role: str | None = Field(default=None, max_length=80, description="建议负责人角色（task 适用）")
    due_date: str | None = Field(default=None, max_length=40, description="建议截止日期或节点（task 适用）")
    impact: str | None = Field(default=None, max_length=1000, description="费用或工期影响说明（change_request 适用，需注明待人工核对）")


RENOVATION_STANDARDS: list[dict[str, Any]] = [
    {
        "trade": "拆改与砌筑",
        "keywords": ["拆改", "拆除", "砌墙", "空鼓", "墙体", "打通"],
        "typical_days": "3–5 天",
        "dependencies": ["物业报备与承重墙图纸核验"],
        "key_risks": ["严禁改动承重墙与剪力墙", "老房墙体空鼓铲除可能增加批荡工期与费用"],
        "checkpoint": "拆改放线确认 + 垃圾清运验收",
    },
    {
        "trade": "水电改造",
        "keywords": ["水电", "电路", "水路", "插座", "下水管", "改管", "点位", "plumbing", "electrical"],
        "typical_days": "5–8 天",
        "dependencies": ["拆改完成", "橱柜/定制柜初测与水电点位确认"],
        "key_risks": ["下水管改动需确认坡度与防返臭", "未提前定柜体/书桌会导致后期插座点位不足"],
        "checkpoint": "水管打压试验（0.8MPa 保压 30 分钟）+ 管线拍照留底",
    },
    {
        "trade": "防水与闭水试验",
        "keywords": ["防水", "卫生间", "闭水", "渗漏", "bathroom"],
        "typical_days": "3–4 天（含 48 小时闭水试验）",
        "dependencies": ["水电验收完成", "基层找平干燥"],
        "key_risks": ["老房原防水层老化需彻底铲除重做", "闭水未满 48 小时易留后期渗水隐患"],
        "checkpoint": "48 小时闭水试验并通知楼下及物业联合验收",
    },
    {
        "trade": "瓦工与瓷砖铺贴",
        "keywords": ["瓦工", "瓷砖", "地砖", "墙砖", "浅灰", "tile"],
        "typical_days": "7–12 天",
        "dependencies": ["防水闭水验收通过", "瓷砖到场核对批次色号"],
        "key_risks": ["规格或铺贴方式变更会影响切割损耗率与辅料工时", "进场色差需在铺贴前确认"],
        "checkpoint": "空鼓率抽检 + 阴阳角垂直度 + 排水坡度检查",
    },
    {
        "trade": "木工与吊顶",
        "keywords": ["木工", "吊顶", "石膏板", "造型"],
        "typical_days": "5–10 天",
        "dependencies": ["水电及中央空调/新风定位完成"],
        "key_risks": ["吊顶方案反复调整易引发返工与费用分摊争议", "需预留检修口与灯槽尺寸"],
        "checkpoint": "龙骨间距与防开裂转角整板工艺验收",
    },
    {
        "trade": "油漆与乳胶漆",
        "keywords": ["油漆", "乳胶漆", "腻子", "奶白", "喷漆", "墙面"],
        "typical_days": "7–10 天（视空气湿度与干燥周期）",
        "dependencies": ["木工与瓦工主体完成"],
        "key_risks": ["现场喷漆改色受光线影响易有色差，并增加干燥周期", "基层未干透直接涂刷易起皮开裂"],
        "checkpoint": "强光侧照平整度检查 + 色号留样核对",
    },
    {
        "trade": "定制柜与橱柜",
        "keywords": ["定制柜", "橱柜", "衣柜", "阳台柜", "收纳柜", "门板", "柜", "cabinet"],
        "typical_days": "复尺下单后 25–40 天生产周期，安装 2–4 天",
        "dependencies": ["瓦工地砖/墙砖完成或找平完成可复尺", "梁位/管道复核出图"],
        "key_risks": ["厂家下单时间未确认会直接拖延整体竣工", "受梁位影响需重新出图，门板替换需核对原五金兼容性"],
        "checkpoint": "复尺图纸三方签字确认 + 封边/五金安装验收",
    },
    {
        "trade": "台面与岩板加工",
        "keywords": ["台面", "岩板", "石英石", "countertop"],
        "typical_days": "橱柜底柜安装后复尺，加工安装约 7–12 天",
        "dependencies": ["地柜安装调平", "水槽/灶具开孔尺寸确认"],
        "key_risks": ["岩板脆性高，需核实柜体垫板支撑结构与开孔防裂工艺", "单价与加工费通常高于常规石英石"],
        "checkpoint": "台面平整度、接缝打胶及水槽/灶具试装检查",
    },
    {
        "trade": "门窗与封窗",
        "keywords": ["封窗", "窗户", "木门", "卧室门", "门"],
        "typical_days": "封窗下单 15–25 天；成品木门生产周期通常 25–35 天",
        "dependencies": ["门洞/窗洞基层尺寸复核"],
        "key_risks": ["木门交期 4 周以上需提前锁单避免影响踢脚线与安装顺序", "封窗报价需核实玻璃规格与高空吊装费"],
        "checkpoint": "型材壁厚/密封胶条检查 + 五金启闭顺畅度验收",
    },
]


def _compact_schema(node: Any) -> Any:
    """Strip Pydantic metadata noise (title/default/anyOf-null) without dropping actual property keys."""
    if isinstance(node, list):
        return [_compact_schema(item) for item in node]
    if not isinstance(node, dict):
        return node
    out: dict[str, Any] = {}
    if "anyOf" in node and isinstance(node["anyOf"], list):
        non_null = [branch for branch in node["anyOf"] if branch != {"type": "null"}]
        if len(non_null) == 1:
            merged = {**non_null[0], **{k: v for k, v in node.items() if k not in {"anyOf", "title", "default"}}}
            return _compact_schema(merged)
    for key, val in node.items():
        if key in {"title", "default"}:
            continue
        if key in {"properties", "$defs"} and isinstance(val, dict):
            out[key] = {prop_name: _compact_schema(prop_schema) for prop_name, prop_schema in val.items()}
            continue
        out[key] = _compact_schema(val)
    return out


@dataclass(frozen=True)
class ToolSpec:
    name: str
    mode: Literal["read", "write_proposal"]
    requires_approval: bool
    description: str
    args_model: type[ToolInput]
    handler: Callable[["ToolExecutor", ToolInput], dict[str, Any]]

    def to_openai_tool(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": _compact_schema(self.args_model.model_json_schema()),
            },
        }


class ToolExecutor:
    """Scoped, auditable tool runner attached to a single analysis run."""

    def __init__(self, db: Session, user: CurrentUser, intake: m.Intake):
        self.db = db
        self.user = user
        self.intake = intake
        self.trace: list[dict[str, Any]] = []
        self.pending_tasks: list[dict[str, Any]] = []
        self.pending_changes: list[dict[str, Any]] = []
        self._seen_keys: set[str] = set()
        self._seen_items: set[tuple[str, str]] = set()

    def execute(self, name: str, raw_arguments: Any) -> dict[str, Any]:
        started = time.perf_counter()
        spec = TOOL_REGISTRY.get(name)
        if spec is None:
            result = {"ok": False, "error_code": "unknown_tool", "message": f"未注册的工具：{name}"}
            self._record(name, "unknown", False, False, "unknown_tool", False, started)
            return result

        if isinstance(raw_arguments, str):
            try:
                parsed_raw = json.loads(raw_arguments) if raw_arguments.strip() else {}
            except json.JSONDecodeError:
                result = {"ok": False, "error_code": "invalid_json", "message": "工具参数不是有效 JSON 对象"}
                self._record(spec.name, spec.mode, spec.requires_approval, False, "invalid_json", False, started)
                return result
        elif isinstance(raw_arguments, dict):
            parsed_raw = raw_arguments
        else:
            result = {"ok": False, "error_code": "validation_error", "message": "工具参数必须为 JSON 对象"}
            self._record(spec.name, spec.mode, spec.requires_approval, False, "validation_error", False, started)
            return result

        if not isinstance(parsed_raw, dict):
            result = {"ok": False, "error_code": "validation_error", "message": "工具参数必须为 JSON 对象"}
            self._record(spec.name, spec.mode, spec.requires_approval, False, "validation_error", False, started)
            return result

        try:
            args = spec.args_model.model_validate(parsed_raw)
        except ValidationError as exc:
            err_msg = "; ".join(f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors())
            result = {"ok": False, "error_code": "validation_error", "message": err_msg[:400]}
            self._record(spec.name, spec.mode, spec.requires_approval, False, "validation_error", False, started)
            return result

        try:
            output = spec.handler(self, args)
        except HTTPException as exc:
            code = "unauthorized_or_not_found" if exc.status_code in {401, 403, 404} else f"http_{exc.status_code}"
            audit(self.db, self.user, "agent_tool_denied", self.intake, {
                "tool": spec.name, "mode": spec.mode, "error_code": code,
            })
            result = {"ok": False, "error_code": code, "message": str(exc.detail)}
            self._record(spec.name, spec.mode, spec.requires_approval, False, code, False, started)
            return result

        ok = bool(output.get("ok", True))
        self._record(
            spec.name,
            spec.mode,
            spec.requires_approval,
            ok,
            output.get("error_code"),
            bool(output.get("deduplicated", False)),
            started,
        )
        return output

    def _record(
        self,
        tool: str,
        mode: str,
        requires_approval: bool,
        ok: bool,
        error_code: str | None,
        deduplicated: bool,
        started: float,
    ) -> None:
        self.trace.append({
            "tool": tool,
            "mode": mode,
            "requires_approval": requires_approval,
            "ok": ok,
            "error_code": error_code,
            "deduplicated": deduplicated,
            "latency_ms": round((time.perf_counter() - started) * 1000),
        })


def _handle_query_history(ctx: ToolExecutor, args: QueryHistoryArgs) -> dict[str, Any]:
    explicit_project_id = (args.project_id or "").strip() or None
    explicit_lead_id = (args.lead_id or "").strip() or None
    if explicit_project_id is None and explicit_lead_id is None:
        target_project_id = ctx.intake.project_id
        target_lead_id = ctx.intake.lead_id
    else:
        target_project_id = explicit_project_id
        target_lead_id = explicit_lead_id

    if not target_project_id and not target_lead_id:
        return {"ok": False, "error_code": "validation_error", "message": "缺少可查询的线索或项目标识"}

    project = owned(ctx.db, m.Project, target_project_id, ctx.user) if target_project_id else None
    lead = owned(ctx.db, m.Lead, target_lead_id, ctx.user) if target_lead_id else None
    if project and lead and project.lead_id != lead.id:
        raise HTTPException(404, "记录不存在")
    if project and lead is None and project.lead_id:
        lead = owned(ctx.db, m.Lead, project.lead_id, ctx.user)
    if lead and project is None and explicit_project_id is None:
        project = ctx.db.scalar(select(m.Project).where(
            m.Project.organization_id == ctx.user.organization_id,
            m.Project.lead_id == lead.id,
        ))

    staff = ctx.user.role != "customer"
    intakes_query = select(m.Intake).where(m.Intake.organization_id == ctx.user.organization_id)
    if project:
        intakes_query = intakes_query.where(m.Intake.project_id == project.id)
    elif lead:
        intakes_query = intakes_query.where(m.Intake.lead_id == lead.id)
    if not staff:
        intakes_query = intakes_query.where(m.Intake.id.in_(
            select(m.AuditEvent.entity_id).where(
                m.AuditEvent.action == "create_intake",
                m.AuditEvent.actor_user_id == ctx.user.id,
            )
        ))
    prior_intakes = ctx.db.scalars(
        intakes_query.where(m.Intake.id != ctx.intake.id).order_by(m.Intake.created_at.desc()).limit(5)
    ).all()

    tasks_out: list[dict[str, Any]] = []
    changes_out: list[dict[str, Any]] = []
    approved_decisions: list[str] = []
    if project:
        tasks = ctx.db.scalars(select(m.Task).where(m.Task.project_id == project.id).limit(20)).all()
        tasks_out = [{"title": t.title, "status": t.status, "owner_role": t.owner_role} for t in tasks]
        changes = ctx.db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id == project.id).limit(20)).all()
        changes_out = [
            {"title": c.title, "status": c.status, "impact": c.impact}
            for c in changes if staff or c.status != "draft"
        ]
        if staff:
            approved_runs = ctx.db.scalars(
                select(m.AnalysisRun).where(
                    m.AnalysisRun.project_id == project.id,
                    m.AnalysisRun.status == "approved",
                ).order_by(m.AnalysisRun.created_at.desc()).limit(5)
            ).all()
            approved_decisions = list(dict.fromkeys(
                d for run in approved_runs for d in (run.result_json or {}).get("decisions", [])
            ))[:15]

    return {
        "ok": True,
        "lead_status": lead.status if lead else None,
        "lead_profile": lead.profile_json if lead else {},
        "project": {"id": project.id, "name": project.name, "status": project.status} if project else None,
        "prior_intakes": [{"id": i.id, "text": i.text[:240], "status": i.status} for i in prior_intakes],
        "existing_tasks": tasks_out,
        "existing_changes": changes_out,
        "approved_decisions": approved_decisions,
    }


def _handle_lookup_standard(_ctx: ToolExecutor, args: LookupStandardArgs) -> dict[str, Any]:
    topic = args.topic.strip().lower()
    if not topic:
        return {"ok": False, "error_code": "validation_error", "message": "topic 不能为空"}
    matches = []
    for item in RENOVATION_STANDARDS:
        score = 0
        if topic in item["trade"].lower() or item["trade"].lower() in topic:
            score += 3
        for kw in item["keywords"]:
            kw_low = kw.lower()
            if kw_low in topic or topic in kw_low:
                score += 2
        if score > 0:
            matches.append((score, {
                "trade": item["trade"],
                "typical_days": item["typical_days"],
                "dependencies": item["dependencies"],
                "key_risks": item["key_risks"],
                "checkpoint": item["checkpoint"],
            }))
    matches.sort(key=lambda pair: pair[0], reverse=True)
    return {
        "ok": True,
        "topic": args.topic.strip(),
        "matches": [m_item for _, m_item in matches[:3]],
        "disclaimer": "以上为家装行业常见参考工期与工艺要点，不构成最终报价或工期承诺，须工作人员现场核对确认。",
    }


def _handle_search_knowledge(ctx: ToolExecutor, args: SearchKnowledgeArgs) -> dict[str, Any]:
    from .rag import retrieve_chunks

    res = retrieve_chunks(
        ctx.db,
        ctx.user,
        args.query.strip(),
        top_k=args.top_k,
        mode="hybrid",
        use_rerank=True,
        project_id=ctx.intake.project_id,
    )
    return {
        "ok": True,
        "query": args.query.strip(),
        "backend": res["backend"],
        "hits": [
            {
                "citation": h["citation"],
                "section": h.get("section"),
                "snippet": h["content"][:240],
                "rerank_score": h["rerank_score"],
            }
            for h in res["hits"]
        ],
    }


def _handle_propose_action(ctx: ToolExecutor, args: ProposeApprovalActionArgs) -> dict[str, Any]:
    key = args.idempotency_key.strip()
    title = args.title.strip()
    if not key or not title:
        return {"ok": False, "error_code": "validation_error", "message": "idempotency_key 和 title 不能为空白"}
    item_sig = (args.action_type, title)
    if key in ctx._seen_keys or item_sig in ctx._seen_items:
        return {
            "ok": True,
            "deduplicated": True,
            "requires_human_review": True,
            "status": "already_queued",
            "action_type": args.action_type,
            "title": title,
            "message": "该待审批提案已存在（幂等去重），不会重复写入。",
        }
    ctx._seen_keys.add(key)
    ctx._seen_items.add(item_sig)
    if args.action_type == "task":
        ctx.pending_tasks.append({
            "title": title,
            "owner_role": (args.owner_role or "").strip() or None,
            "due_date": (args.due_date or "").strip() or None,
        })
    else:
        ctx.pending_changes.append({
            "title": title,
            "description": args.description.strip() or title,
            "impact": (args.impact or "").strip() or "费用和工期影响待人工核对",
        })
    return {
        "ok": True,
        "deduplicated": False,
        "requires_human_review": True,
        "status": "queued_for_approval",
        "action_type": args.action_type,
        "title": title,
        "message": "已加入本次分析的待人工审批提案，仅工作人员审批确认后才会落正式任务/变更草稿。",
    }


TOOL_REGISTRY: dict[str, ToolSpec] = {
    "query_project_history": ToolSpec(
        name="query_project_history",
        mode="read",
        requires_approval=False,
        description="【只读】查询当前线索或项目的历史需求、已有任务、变更记录和已确认决定，避免重复建议或遗漏前置上下文。",
        args_model=QueryHistoryArgs,
        handler=_handle_query_history,
    ),
    "lookup_renovation_standard": ToolSpec(
        name="lookup_renovation_standard",
        mode="read",
        requires_approval=False,
        description="【只读】查询家装常见工序参考工期、前置依赖、施工风险和验收节点（如水电、防水、瓦工、吊顶、定制柜、岩板台面、木门封窗）。",
        args_model=LookupStandardArgs,
        handler=_handle_lookup_standard,
    ),
    "search_knowledge_base": ToolSpec(
        name="search_knowledge_base",
        mode="read",
        requires_approval=False,
        description="【只读】按租户与角色权限检索家装知识库和已授权附件切片（混合检索+重排），返回带 [文档标题 p.页码] 出处的原文依据。",
        args_model=SearchKnowledgeArgs,
        handler=_handle_search_knowledge,
    ),
    "propose_approval_action": ToolSpec(
        name="propose_approval_action",
        mode="write_proposal",
        requires_approval=True,
        description="【写提案·需人工审批】提交一条带幂等键的待审批任务或设计变更草稿提案；不会直接写入正式数据表，仅进入人工审批队列。",
        args_model=ProposeApprovalActionArgs,
        handler=_handle_propose_action,
    ),
}


def get_openai_tool_schemas() -> list[dict[str, Any]]:
    return [spec.to_openai_tool() for spec in TOOL_REGISTRY.values()]


def list_tool_catalog() -> list[dict[str, Any]]:
    return [
        {
            "name": spec.name,
            "mode": spec.mode,
            "requires_approval": spec.requires_approval,
            "description": spec.description,
            "parameters": spec.args_model.model_json_schema(),
        }
        for spec in TOOL_REGISTRY.values()
    ]
