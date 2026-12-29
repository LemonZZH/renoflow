"""Standard Model Context Protocol (MCP 2025-03-26) JSON-RPC 2.0 server backed by RenoFlow RBAC."""
from __future__ import annotations

import json
import re
import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..security import (
    CurrentUser,
    STAFF_ROLES,
    can_view_profile,
    serialize_user_for_viewer,
)
from ..workflow import audit, owned
from .guardrails import sanitize_untrusted_context, scan_prompt_injection
from .rag import _lookup_standard_topics, permitted_documents, retrieve_chunks
from .spatial import get_project_spatial_plan
from .spatial_validator import validate_spatial_plan

MCP_PROTOCOL_VERSION = "2025-03-26"
MCP_SERVER_INFO = {"name": "renoflow-mcp", "version": "0.2.0"}


def _mcp_tool_definitions(user: CurrentUser) -> list[dict[str, Any]]:
    tools: list[dict[str, Any]] = [
        {
            "name": "search_knowledge_base",
            "description": (
                "在当前用户权限可见的 RenoFlow 家装知识库中执行 BM25 + 向量 RRF 混合检索与重排，"
                "返回带原文页码出处 [文档标题 p.页码] 的切片。"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "minLength": 1, "maxLength": 240, "description": "家装工艺、报价、工期或规范问题"},
                    "top_k": {"type": "integer", "minimum": 1, "maximum": 8, "default": 4},
                    "mode": {"type": "string", "enum": ["hybrid", "bm25", "vector"], "default": "hybrid"},
                },
                "required": ["query"],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
        {
            "name": "lookup_renovation_standard",
            "description": "查询家装标准工序参考工期、前置依赖、常见风险与验收节点（拆改、水电、防水、瓦工、木工、油漆、定制柜、岩板、门窗）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "topic": {"type": "string", "minLength": 1, "maxLength": 80, "description": "工序或主材关键词"},
                },
                "required": ["topic"],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
        {
            "name": "lookup_workspace_directory",
            "description": "按当前用户 RBAC 权限查询工作区成员名录（展示名、按权限脱敏或隐藏的实名与联系方式）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "role": {
                        "type": "string",
                        "enum": ["all", "company_admin", "project_manager", "designer", "staff", "customer"],
                        "default": "all",
                    },
                    "query": {"type": "string", "maxLength": 80, "description": "可选姓名、别名或岗位关键词"},
                },
                "required": [],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
        {
            "name": "list_workspace_projects",
            "description": "列出当前用户权限范围内可访问的装修项目摘要。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "minimum": 1, "maximum": 30, "default": 10},
                },
                "required": [],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
        {
            "name": "inspect_spatial_plan_and_bom",
            "description": (
                "读取指定装修项目的 3D 空间孪生布局、房间毫米尺寸、拆改隔墙记录与标准化 BOQ/BOM 报价算量明细"
                "（含 5% 地面主材铺贴损耗与家具/家电 SKU 清单）。"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": {"type": "string", "minLength": 1, "maxLength": 64, "description": "目标装修项目 ID"},
                },
                "required": ["project_id"],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
        {
            "name": "validate_spatial_compliance",
            "description": (
                "对指定装修项目的 3D 空间方案运行全部 6 条确定性建筑/安全规范校核"
                "（越界、碰撞重叠、主通道净宽、家电开门散热、燃气明装红线、拆改隔墙防水/通气提醒），返回得分与整改建议。"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": {"type": "string", "minLength": 1, "maxLength": 64, "description": "目标装修项目 ID"},
                },
                "required": ["project_id"],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
        },
    ]
    if user.role in STAFF_ROLES:
        tools.append({
            "name": "propose_project_change_draft",
            "description": (
                "【仅企业成员】为指定装修项目创建一条待客户确认（awaiting_customer）的变更草稿，绝不绕过客户确认直接生效。"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": {"type": "string", "minLength": 1, "maxLength": 64, "description": "目标装修项目 ID"},
                    "title": {"type": "string", "minLength": 1, "maxLength": 240, "description": "变更标题"},
                    "description": {"type": "string", "maxLength": 2000, "default": ""},
                    "impact": {"type": "string", "maxLength": 1000, "default": "费用和工期影响待双方核对"},
                },
                "required": ["project_id", "title"],
                "additionalProperties": False,
            },
            "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False},
        })
    return tools


def _ok_result(req_id: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _err_result(req_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


def _tool_response(payload: dict[str, Any], *, is_error: bool = False) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False, indent=2)}],
        "structuredContent": payload,
        "isError": is_error,
    }


def _execute_mcp_tool(db: Session, user: CurrentUser, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    started = time.perf_counter()
    actor = db.get(m.User, user.id)

    def _record_audit(ok: bool, extra: dict[str, Any]) -> None:
        if actor is not None:
            audit(db, user, "mcp_tool_call", actor, {
                "tool": name,
                "ok": ok,
                "latency_ms": round((time.perf_counter() - started) * 1000),
                **extra,
            })
            db.commit()

    if name == "search_knowledge_base":
        query = str(arguments.get("query") or "").strip()[:240]
        if not query:
            return _tool_response({"ok": False, "error": "query 不能为空"}, is_error=True)
        verdict = scan_prompt_injection(query)
        if verdict.risk_level == "block":
            _record_audit(False, {"blocked": True, "categories": verdict.categories})
            return _tool_response({"ok": False, "error": verdict.reason, "guardrail_blocked": True}, is_error=True)
        top_k = max(1, min(8, int(arguments.get("top_k") or 4)))
        mode = str(arguments.get("mode") or "hybrid")
        if mode not in {"hybrid", "bm25", "vector"}:
            mode = "hybrid"
        ret = retrieve_chunks(db, user, query, top_k=top_k, mode=mode, use_rerank=True)
        clean_hits = []
        for h in ret["hits"]:
            safe_text, _ = sanitize_untrusted_context(h["content"][:600])
            clean_hits.append({
                "citation": h["citation"],
                "section": h.get("section"),
                "visibility": h["visibility"],
                "rerank_score": h["rerank_score"],
                "content": safe_text,
            })
        payload = {
            "ok": True,
            "query": query,
            "mode": ret["mode"],
            "backend": ret["backend"],
            "hits_count": len(clean_hits),
            "hits": clean_hits,
        }
        _record_audit(True, {"hits_count": len(clean_hits), "mode": mode})
        return _tool_response(payload)

    if name == "lookup_renovation_standard":
        topic = str(arguments.get("topic") or "").strip()[:80]
        if not topic:
            return _tool_response({"ok": False, "error": "topic 不能为空"}, is_error=True)
        matched = _lookup_standard_topics(topic)
        payload = {"ok": True, "topic": topic, "matched_count": len(matched), "standards": matched}
        _record_audit(True, {"topic": topic, "matched_count": len(matched)})
        return _tool_response(payload)

    if name == "lookup_workspace_directory":
        role_arg = str(arguments.get("role") or "all").strip()
        q_arg = str(arguments.get("query") or "").strip().lower()
        q_terms = [t for t in re.split(r"[\s,，、/]+", q_arg) if len(t) >= 2]
        stmt = (
            select(m.User)
            .where(m.User.organization_id == user.organization_id, m.User.is_active.is_(True))
            .order_by(m.User.created_at, m.User.name)
        )
        if role_arg not in {"", "all"}:
            stmt = stmt.where(m.User.role == role_arg)
        visible = [
            serialize_user_for_viewer(user, row)
            for row in db.scalars(stmt).all()
            if can_view_profile(user, row)
        ]
        if q_terms:
            visible = [
                u for u in visible
                if any(
                    term in " ".join(
                        p for p in [u["name"], u.get("real_name") or "", u.get("role_label") or "", u.get("job_title") or ""] if p
                    ).lower()
                    for term in q_terms
                )
            ]
        payload = {"ok": True, "viewer_role": user.role, "count": len(visible), "members": visible[:20]}
        _record_audit(True, {"role_filter": role_arg, "count": len(visible)})
        return _tool_response(payload)

    if name == "list_workspace_projects":
        limit = max(1, min(30, int(arguments.get("limit") or 10)))
        stmt = select(m.Project).where(m.Project.organization_id == user.organization_id)
        if user.role == "customer":
            own_leads = select(m.Lead.id).where(
                m.Lead.organization_id == user.organization_id,
                m.Lead.customer_user_id == user.id,
            )
            stmt = stmt.where(m.Project.lead_id.in_(own_leads))
        rows = db.scalars(stmt.order_by(m.Project.created_at.desc()).limit(limit)).all()
        items = [
            {
                "id": p.id,
                "name": p.name,
                "address": p.address,
                "status": p.status,
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
            for p in rows
        ]
        payload = {"ok": True, "count": len(items), "projects": items}
        _record_audit(True, {"count": len(items)})
        return _tool_response(payload)

    if name == "inspect_spatial_plan_and_bom":
        project_id = str(arguments.get("project_id") or "").strip()
        if not project_id:
            return _tool_response({"ok": False, "error": "project_id 为必填项"}, is_error=True)
        try:
            proj = owned(db, m.Project, project_id, user)
        except Exception:
            _record_audit(False, {"error": "not_found_or_forbidden", "project_id": project_id})
            return _tool_response({"ok": False, "error": "项目不存在或无权访问"}, is_error=True)
        plan = get_project_spatial_plan(db, proj, include_draft_changes=user.role in STAFF_ROLES)
        bom_rooms = []
        total_budget = 0
        for r in plan.rooms:
            area = float(r.area_sqm)
            waste_area = round(area * 1.05, 2)
            room_budget = int(r.budget_estimate_yuan or 0)
            total_budget += room_budget
            bom_rooms.append({
                "id": r.id,
                "name": r.name,
                "room_type": r.room_type,
                "dimensions_mm": f"{int(round(r.width * 1000))}x{int(round(r.depth * 1000))}",
                "area_sqm": area,
                "floor_area_with_5pct_waste_sqm": waste_area,
                "floor_material": (r.hard_finish or {}).get("floor_material") or r.material_note,
                "phase": r.phase,
                "progress_pct": r.progress_pct,
                "budget_estimate_yuan": room_budget,
                "sku_count": len(r.catalog_items),
                "skus": [
                    {
                        "sku_id": it.get("sku_id"),
                        "name": it.get("name"),
                        "category": it.get("category"),
                        "quantity": int(it.get("quantity") or 1),
                        "unit_price_yuan": int(it.get("unit_price_yuan") or 0),
                    }
                    for it in r.catalog_items
                ],
            })
        payload = {
            "ok": True,
            "project_id": proj.id,
            "project_name": proj.name,
            "style": plan.style,
            "total_area_sqm": plan.total_area_sqm,
            "demolished_walls": plan.demolished_walls,
            "estimated_total_yuan": total_budget,
            "rooms": bom_rooms,
        }
        _record_audit(True, {"project_id": proj.id, "rooms": len(bom_rooms), "total_yuan": total_budget})
        return _tool_response(payload)

    if name == "validate_spatial_compliance":
        project_id = str(arguments.get("project_id") or "").strip()
        if not project_id:
            return _tool_response({"ok": False, "error": "project_id 为必填项"}, is_error=True)
        try:
            proj = owned(db, m.Project, project_id, user)
        except Exception:
            _record_audit(False, {"error": "not_found_or_forbidden", "project_id": project_id})
            return _tool_response({"ok": False, "error": "项目不存在或无权访问"}, is_error=True)
        plan = get_project_spatial_plan(db, proj, include_draft_changes=user.role in STAFF_ROLES)
        report = validate_spatial_plan({
            "rooms": [r.model_dump(mode="json") for r in plan.rooms],
            "demolished_walls": plan.demolished_walls,
        })
        payload = {
            "ok": True,
            "project_id": proj.id,
            "project_name": proj.name,
            **report,
        }
        _record_audit(True, {"project_id": proj.id, "score": report["score"], "issues": report["total_issues"]})
        return _tool_response(payload)

    if name == "propose_project_change_draft":
        if user.role not in STAFF_ROLES:
            _record_audit(False, {"error": "forbidden_customer_write"})
            return _tool_response({"ok": False, "error": "仅企业成员可发起待客户确认的变更草稿"}, is_error=True)
        project_id = str(arguments.get("project_id") or "").strip()
        title = str(arguments.get("title") or "").strip()[:240]
        if not project_id or not title:
            return _tool_response({"ok": False, "error": "project_id 和 title 为必填项"}, is_error=True)
        try:
            proj = owned(db, m.Project, project_id, user)
        except Exception:
            return _tool_response({"ok": False, "error": "项目不存在或无权访问"}, is_error=True)
        change = m.ChangeRequest(
            organization_id=user.organization_id,
            project_id=proj.id,
            title=title,
            description=str(arguments.get("description") or "")[:2000],
            impact=str(arguments.get("impact") or "费用和工期影响待双方核对")[:1000],
            status="awaiting_customer",
        )
        db.add(change)
        db.flush()
        audit(db, user, "draft_change_order", change, {"source": "mcp", "project_id": proj.id, "title": change.title})
        db.commit()
        payload = {
            "ok": True,
            "change_id": change.id,
            "project_id": proj.id,
            "title": change.title,
            "status": change.status,
            "requires_customer_confirmation": True,
        }
        return _tool_response(payload)

    return _tool_response({"ok": False, "error": f"未知 MCP 工具：{name}"}, is_error=True)


def dispatch_mcp_request(db: Session, user: CurrentUser, body: dict[str, Any]) -> dict[str, Any] | None:
    """Process one JSON-RPC 2.0 MCP message. Returns None for notifications without an id."""
    if not isinstance(body, dict) or body.get("jsonrpc") != "2.0" or not isinstance(body.get("method"), str):
        return _err_result(body.get("id") if isinstance(body, dict) else None, -32600, "Invalid JSON-RPC 2.0 request")

    req_id = body.get("id")
    method = body["method"]
    params = body.get("params") or {}
    if not isinstance(params, dict):
        return _err_result(req_id, -32602, "params must be an object")

    # Notifications have no id and expect no JSON-RPC response body
    if req_id is None and method.startswith("notifications/"):
        return None

    if method == "initialize":
        return _ok_result(req_id, {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {
                "tools": {"listChanged": False},
                "resources": {"subscribe": False, "listChanged": False},
            },
            "serverInfo": MCP_SERVER_INFO,
        })

    if method == "ping":
        return _ok_result(req_id, {})

    if method == "tools/list":
        return _ok_result(req_id, {"tools": _mcp_tool_definitions(user)})

    if method == "tools/call":
        tool_name = params.get("name")
        tool_args = params.get("arguments") or {}
        if not isinstance(tool_name, str) or not tool_name:
            return _err_result(req_id, -32602, "Missing tool name")
        if not isinstance(tool_args, dict):
            return _err_result(req_id, -32602, "Tool arguments must be an object")
        return _ok_result(req_id, _execute_mcp_tool(db, user, tool_name, tool_args))

    if method == "resources/list":
        docs = permitted_documents(db, user)
        resources = [
            {
                "uri": f"renoflow://knowledge/{doc.id}",
                "name": doc.title,
                "description": f"可见范围：{doc.visibility} · {doc.chunk_count} 个切片",
                "mimeType": "text/markdown",
            }
            for doc in docs[:100]
        ]
        return _ok_result(req_id, {"resources": resources})

    if method == "resources/read":
        uri = str(params.get("uri") or "").strip()
        prefix = "renoflow://knowledge/"
        if not uri.startswith(prefix):
            return _err_result(req_id, -32602, f"Unsupported resource URI: {uri}")
        doc_id = uri[len(prefix):].strip()
        allowed_docs = {d.id: d for d in permitted_documents(db, user)}
        doc = allowed_docs.get(doc_id)
        if doc is None:
            raw_doc = db.get(m.KnowledgeDocument, doc_id)
            if raw_doc is not None and raw_doc.organization_id == user.organization_id:
                return _err_result(req_id, -32003, "当前角色无权读取该知识库资源")
            return _err_result(req_id, -32002, "知识库资源不存在")
        chunks = db.scalars(
            select(m.KnowledgeChunk)
            .where(m.KnowledgeChunk.document_id == doc.id)
            .order_by(m.KnowledgeChunk.chunk_index.asc())
        ).all()
        text_body = "\n\n".join(
            f"## {c.section or f'第 {c.page_number} 页'}\n{c.content}" for c in chunks
        )
        return _ok_result(req_id, {
            "contents": [
                {
                    "uri": uri,
                    "mimeType": "text/markdown",
                    "text": f"# {doc.title}\n\n{text_body}".strip(),
                }
            ]
        })

    return _err_result(req_id, -32601, f"Method not found: {method}")
