"""Read-only RAG agent tool definitions, directory/RBAC lookup, mention extraction, and executor."""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ... import models as m
from ...security import CurrentUser, can_view_profile, serialize_user_for_viewer
from ..guardrails import sanitize_untrusted_context
from .constants import _MODE_LABELS
from .retrieval import retrieve_chunks

_KB_CHAT_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_knowledge_base",
            "description": "在当前用户权限可见的家装知识库与项目附件中执行混合检索（BM25 + 向量 RRF + Rerank），返回带原文页码出处 [文档标题 p.页码] 的切片。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "要检索的家装工艺、点位、报价、质保或内部规范问题/关键词"},
                    "top_k": {"type": "integer", "minimum": 1, "maximum": 8, "description": "返回切片数量（1-8）"},
                },
                "required": ["query"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "lookup_renovation_standard",
            "description": "查询家装标准工序的参考工期、前置依赖、常见风险和验收节点（如 拆改、水电、防水、瓦工、木工、油漆、定制柜、岩板台面、门窗）。",
            "parameters": {
                "type": "object",
                "properties": {
                    "topic": {"type": "string", "description": "工序或主材关键词，例如 水电、防水、岩板、定制柜、木门"},
                },
                "required": ["topic"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_workspace_knowledge_docs",
            "description": "列出当前用户权限范围内可访问的知识库文档清单、可见级别和切片数量。",
            "parameters": {
                "type": "object",
                "properties": {
                    "visibility": {
                        "type": "string",
                        "enum": ["all", "org_shared", "project_scoped", "staff_internal", "customer_private"],
                        "description": "可选：按可见范围筛选，默认 all",
                    },
                },
                "required": [],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "lookup_workspace_directory",
            "description": "查询当前工作区内的角色与成员名录（企业管理员、项目经理、主案设计师、工程/客服顾问、客户），严格按当前提问者权限返回可见的模拟名、实名、岗位与联系方式。只要问题涉及审批人、负责人、管理员、项目经理、设计师、客服、客诉处理或具体成员，必须调用此工具并在回答中写出对应成员名字。",
            "parameters": {
                "type": "object",
                "properties": {
                    "role": {
                        "type": "string",
                        "enum": ["all", "company_admin", "project_manager", "designer", "staff", "customer"],
                        "description": "可选：按角色筛选，默认 all",
                    },
                    "query": {
                        "type": "string",
                        "description": "可选：按姓名、别名或岗位关键词筛选",
                    },
                },
                "required": [],
                "additionalProperties": False,
            },
        },
    },
]

_ROLE_MENTION_HINTS: list[tuple[str, tuple[str, ...]]] = [
    ("company_admin", ("企业管理员", "工作室管理员", "管理员", "总负责人", "终审")),
    ("project_manager", ("项目经理", "工长", "施工经理", "现场经理")),
    ("designer", ("主案设计师", "设计师", "首席空间设计师")),
    ("staff", ("客服经理", "客服顾问", "工程顾问", "客服", "顾问")),
]


def _lookup_standard_topics(topic: str) -> list[dict[str, Any]]:
    from ..tools import RENOVATION_STANDARDS

    needle = topic.strip().lower()
    matched = [
        item for item in RENOVATION_STANDARDS
        if needle in item["trade"].lower()
        or any(kw.lower() in needle or needle in kw.lower() for kw in item["keywords"])
    ]
    return [
        {
            "trade": item["trade"],
            "typical_days": item["typical_days"],
            "dependencies": item["dependencies"],
            "key_risks": item["key_risks"],
            "checkpoint": item["checkpoint"],
        }
        for item in matched[:3]
    ]


def _parse_tool_arguments(raw_args: Any) -> dict[str, Any]:
    if isinstance(raw_args, dict):
        return raw_args
    if isinstance(raw_args, str) and raw_args.strip():
        try:
            parsed = json.loads(raw_args)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return {}
    return {}


def _extract_mentioned_users(
    db: Session,
    viewer: CurrentUser,
    query: str,
    answer_text: str,
    directory_hits: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Collect RBAC-serialized workspace users referenced by name or role in the conversation turn."""
    rows = db.scalars(
        select(m.User)
        .where(m.User.organization_id == viewer.organization_id, m.User.is_active.is_(True))
        .order_by(m.User.created_at, m.User.name)
    ).all()

    matched_by_id: dict[str, dict[str, Any]] = {}
    for item in directory_hits:
        uid = item.get("id")
        if uid and uid not in matched_by_id:
            matched_by_id[uid] = item

    combined_answer = answer_text or ""
    combined_all = f"{query}\n{combined_answer}"

    mentioned_roles: set[str] = set()
    for role_key, keywords in _ROLE_MENTION_HINTS:
        if any(kw in combined_all for kw in keywords):
            mentioned_roles.add(role_key)

    for row in rows:
        if not can_view_profile(viewer, row):
            continue
        serialized = serialize_user_for_viewer(viewer, row)
        name_hit = bool(serialized["name"] and serialized["name"] in combined_all)
        real_hit = bool(serialized.get("real_name") and serialized["real_name"] in combined_all)
        role_hit = row.role in mentioned_roles
        if name_hit or real_hit or role_hit:
            if row.id not in matched_by_id:
                matched_by_id[row.id] = serialized

    def sort_key(item: dict[str, Any]) -> tuple[int, int, str]:
        in_ans = 0 if (
            item["name"] in combined_answer
            or (item.get("real_name") and item["real_name"] in combined_answer)
        ) else 1
        role_rank = {
            "company_admin": 0,
            "project_manager": 1,
            "designer": 2,
            "staff": 3,
            "customer": 4,
        }.get(item.get("role", ""), 5)
        return (in_ans, role_rank, item.get("name", ""))

    return sorted(matched_by_id.values(), key=sort_key)[:8]


def _collect_viewer_forbidden_terms(db: Session, user: CurrentUser) -> tuple[list[str], list[str]]:
    """Collect real names and internal document titles the viewer must not see in final answers."""
    forbidden_real_names: list[str] = []
    forbidden_internal_titles: list[str] = []
    if user.role not in {"company_admin", "project_manager", "designer"}:
        other_users = db.scalars(
            select(m.User).where(
                m.User.organization_id == user.organization_id,
                m.User.id != user.id,
                m.User.real_name.is_not(None),
            )
        ).all()
        forbidden_real_names = [u.real_name for u in other_users if u.real_name]
    if user.role == "customer":
        internal_docs = db.scalars(
            select(m.KnowledgeDocument.title).where(
                m.KnowledgeDocument.organization_id == user.organization_id,
                m.KnowledgeDocument.visibility == "staff_internal",
            )
        ).all()
        forbidden_internal_titles = [t for t in internal_docs if t]
    return forbidden_real_names, forbidden_internal_titles


def _lookup_workspace_directory(
    db: Session,
    user: CurrentUser,
    *,
    role_arg: str = "all",
    query_arg: str = "",
) -> list[dict[str, Any]]:
    """Query RBAC-visible active workspace members with optional role and keyword filters."""
    q_terms = [t for t in re.split(r"[\s,，、/]+", query_arg.strip().lower()) if len(t) >= 2]
    stmt = (
        select(m.User)
        .where(m.User.organization_id == user.organization_id, m.User.is_active.is_(True))
        .order_by(m.User.created_at, m.User.name)
    )
    if role_arg not in {"", "all"}:
        stmt = stmt.where(m.User.role == role_arg)
    u_rows = db.scalars(stmt).all()
    all_visible = [
        serialize_user_for_viewer(user, row)
        for row in u_rows
        if can_view_profile(user, row)
    ]
    if not q_terms:
        return all_visible
    matched_users = [
        u for u in all_visible
        if any(
            term in " ".join(
                p for p in [
                    u["name"],
                    u.get("real_name") or "",
                    u.get("role_label") or "",
                    u.get("job_title") or "",
                ] if p
            ).lower()
            for term in q_terms
        )
    ]
    return matched_users or all_visible


def _run_kb_tool(
    db: Session,
    user: CurrentUser,
    name: str,
    args: dict[str, Any],
    *,
    docs: list[m.KnowledgeDocument],
    retrieval_query: str,
    top_k: int,
    mode: str,
    use_rerank: bool,
    project_id: str | None = None,
    on_retrieval: Callable[[dict[str, Any]], None] | None = None,
    sanitized_context_cats: list[str] | None = None,
    directory_hits: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], str, dict[str, Any]]:
    """Execute one read-only KB chat tool under the viewer's RBAC scope."""
    if name == "search_knowledge_base":
        q_arg = str(args.get("query") or retrieval_query).strip()[:240]
        k_arg = max(1, min(8, int(args.get("top_k") or top_k)))
        ret = retrieve_chunks(
            db,
            user,
            q_arg,
            top_k=k_arg,
            mode=mode,
            use_rerank=use_rerank,
            project_id=project_id,
        )
        if on_retrieval is not None:
            on_retrieval(ret)
        sanitized_hits_payload = []
        for h in ret["hits"]:
            clean_excerpt, hit_cats = sanitize_untrusted_context(h["content"][:500])
            if sanitized_context_cats is not None:
                for c in hit_cats:
                    if c not in sanitized_context_cats:
                        sanitized_context_cats.append(c)
            sanitized_hits_payload.append({
                "citation": h["citation"],
                "section": h.get("section"),
                "visibility": h["visibility"],
                "rerank_score": h["rerank_score"],
                "content": clean_excerpt,
            })
        compact = {
            "ok": True,
            "mode": ret["mode"],
            "reranked": ret["reranked"],
            "hits_count": len(ret["hits"]),
            "hits": sanitized_hits_payload,
        }
        top_cites = "、".join(h["citation"] for h in ret["hits"][:2])
        summary = (
            f"命中 {len(ret['hits'])} 条切片（{_MODE_LABELS.get(mode, mode)}"
            f"{' + Rerank' if use_rerank else ''}）"
            + (f" · {top_cites}" if top_cites else "")
        )
        preview = {
            "query": q_arg,
            "hits_count": len(ret["hits"]),
            "top_citations": [h["citation"] for h in ret["hits"][:3]],
        }
        return compact, summary, preview

    if name == "lookup_renovation_standard":
        topic = str(args.get("topic") or "").strip()[:80]
        matched = _lookup_standard_topics(topic) if topic else []
        compact = {"ok": True, "topic": topic, "matched_count": len(matched), "standards": matched}
        if matched:
            trades = "、".join(f"{s['trade']}（{s['typical_days']}）" for s in matched[:2])
            summary = f"命中 {len(matched)} 项标准工序：{trades}"
        else:
            summary = f"未匹配到「{topic}」对应的内置标准工序"
        return compact, summary, {"topic": topic, "standards": matched}

    if name == "list_workspace_knowledge_docs":
        vis = str(args.get("visibility") or "all").strip()
        scoped = docs if vis in {"", "all"} else [d for d in docs if d.visibility == vis]
        items = [
            {
                "title": d.title,
                "visibility": d.visibility,
                "source_type": d.source_type,
                "chunk_count": d.chunk_count,
            }
            for d in scoped[:20]
        ]
        compact = {"ok": True, "total": len(scoped), "documents": items}
        summary = f"返回 {len(scoped)} 篇可见文档" + (f"（筛选：{vis}）" if vis not in {"", "all"} else "")
        return compact, summary, {"total": len(scoped), "titles": [d["title"] for d in items[:6]]}

    if name == "lookup_workspace_directory":
        role_arg = str(args.get("role") or "all").strip()
        q_arg = str(args.get("query") or "")
        matched_users = _lookup_workspace_directory(db, user, role_arg=role_arg, query_arg=q_arg)
        if directory_hits is not None:
            directory_hits.extend(matched_users)
        compact = {
            "ok": True,
            "viewer_role": user.role,
            "count": len(matched_users),
            "members": [
                {
                    "name": u["name"],
                    "real_name": u.get("real_name"),
                    "role": u["role"],
                    "role_label": u["role_label"],
                    "job_title": u.get("job_title"),
                    "phone": u.get("phone"),
                    "email": u.get("email"),
                }
                for u in matched_users[:12]
            ],
        }
        names_preview = "、".join(
            f"{u['name']}（{u['real_name']}）" if u.get("real_name") else u["name"]
            for u in matched_users[:4]
        )
        summary = (
            f"按当前权限返回 {len(matched_users)} 位成员"
            + (f"：{names_preview}" if names_preview else "")
        )
        preview = {
            "role_filter": role_arg,
            "count": len(matched_users),
            "members": [
                {
                    "name": u["name"],
                    "real_name": u.get("real_name"),
                    "role": u["role_label"],
                    "phone": u.get("phone"),
                }
                for u in matched_users[:6]
            ],
        }
        return compact, summary, preview

    return {"ok": False, "error": f"未知工具：{name}"}, f"拒绝调用未知工具 {name}", {"error": "unknown_tool"}
