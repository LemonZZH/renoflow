from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..config import settings
from ..deps import (
    PREFIX,
    CurrentUser,
    SessionLocal,
    audit,
    can_view_profile,
    check_org_token_budget,
    get_current_user,
    get_db,
    get_provider,
    owned,
    require_staff,
    serialize_user_for_viewer,
    sse_frame,
)
from ..services.parsers import parse_document_segments
from ..services.rag import (
    index_document,
    permitted_documents,
    run_knowledge_chat_stream,
    seed_builtin_kb,
)
from ..tracing import get_trace_id, set_trace_id

router = APIRouter(prefix=PREFIX, tags=["knowledge"])


@router.post("/knowledge/documents", response_model=s.KnowledgeDocOut, status_code=201)
def create_knowledge_doc(
    body: s.KnowledgeDocCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if body.project_id:
        owned(db, m.Project, body.project_id, user)
    segments, _, _ = parse_document_segments(body.content.encode("utf-8"), ".md")
    doc = index_document(
        db,
        organization_id=user.organization_id,
        title=body.title,
        segments=segments,
        visibility=body.visibility,
        source_type="kb",
        project_id=body.project_id,
        uploaded_by=user.id,
    )
    if doc is None:
        raise HTTPException(422, "文档内容为空，无法建立索引")
    audit(db, user, "index_knowledge_doc", doc, {"chunks": doc.chunk_count, "visibility": doc.visibility})
    db.commit()
    db.refresh(doc)
    return doc


@router.post("/knowledge/documents/upload", response_model=s.KnowledgeDocOut, status_code=201)
async def upload_knowledge_doc(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    visibility: str = Form("org_shared"),
    project_id: str | None = Form(None),
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if visibility not in {"org_shared", "project_scoped", "staff_internal"}:
        raise HTTPException(422, "不支持的可见范围")
    if project_id:
        owned(db, m.Project, project_id, user)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".txt", ".md", ".pdf", ".docx"}:
        raise HTTPException(415, "知识库文档仅支持 TXT、MD、PDF、DOCX")
    data = await file.read(settings.max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "文件为空")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "文件超过上传大小限制")
    try:
        segments, _, note = parse_document_segments(data, suffix)
    except Exception as exc:
        raise HTTPException(422, "文件损坏或无法解析，请确认文档格式正确") from exc
    if not segments:
        raise HTTPException(422, note or "未能从文档中提取有效文字，无法建立索引")
    doc_title = (title or "").strip() or Path(file.filename or "知识库文档").stem
    doc = index_document(
        db,
        organization_id=user.organization_id,
        title=doc_title[:240],
        segments=segments,
        visibility=visibility,
        source_type="kb",
        project_id=project_id or None,
        uploaded_by=user.id,
    )
    if doc is None:
        raise HTTPException(422, "未能从文档生成切片")
    audit(db, user, "upload_knowledge_doc", doc, {
        "filename": (file.filename or "")[:120],
        "chunks": doc.chunk_count,
        "visibility": doc.visibility,
    })
    db.commit()
    db.refresh(doc)
    return doc


@router.delete("/knowledge/documents/{doc_id}", status_code=204)
def delete_knowledge_doc(
    doc_id: str,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    doc = db.get(m.KnowledgeDocument, doc_id)
    if doc is None or doc.organization_id != user.organization_id:
        raise HTTPException(404, "知识库文档不存在")
    if doc.source_type != "kb":
        raise HTTPException(409, "客户或项目附件索引随原资料管理，不能在此单独删除")
    db.execute(delete(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id == doc.id))
    audit(db, user, "delete_knowledge_doc", doc, {"title": doc.title})
    db.delete(doc)
    db.commit()
    return Response(status_code=204)


@router.get("/knowledge/documents", response_model=list[s.KnowledgeDocOut])
def list_knowledge_docs(
    project_id: str | None = None,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return permitted_documents(db, user, project_id=project_id)


@router.post("/knowledge/seed", response_model=list[s.KnowledgeDocOut])
def seed_knowledge(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    docs = seed_builtin_kb(db, user.organization_id)
    for doc in docs:
        audit(db, user, "seed_knowledge_doc", doc, {"chunks": doc.chunk_count})
    db.commit()
    return docs


def _load_session_history(db: Session, user: CurrentUser, session_id: str | None) -> list[dict[str, str]]:
    if not session_id:
        return []
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        return []
    if sess.user_id != user.id and user.role != "company_admin":
        return []
    rows = db.scalars(
        select(m.KnowledgeMessage)
        .where(m.KnowledgeMessage.session_id == sess.id)
        .order_by(m.KnowledgeMessage.created_at.desc())
        .limit(6)
    ).all()
    return [
        {"role": r.role, "content": r.content}
        for r in reversed(rows)
        if r.role in {"user", "assistant"} and r.content.strip()
    ]


def _persist_knowledge_turn(
    db: Session,
    user: CurrentUser,
    body: s.KnowledgeQueryRequest,
    result: dict,
    *,
    streamed: bool = False,
) -> dict:
    usage = result.get("usage") or {}
    prompt_tok = int(usage.get("prompt_tokens") or 0)
    completion_tok = int(usage.get("completion_tokens") or 0)
    total_tok = int(usage.get("total_tokens") or 0)
    est_cost = round(float(usage.get("estimated_cost") or 0.0), 6)
    model_name = str(usage.get("model") or settings.ai_model or settings.ai_provider)
    tool_calls = result.get("tool_calls") or []
    trace_id = str(result.get("trace_id") or get_trace_id() or "")

    session: m.KnowledgeSession | None = None
    if body.save_history:
        if body.session_id:
            cand = db.get(m.KnowledgeSession, body.session_id)
            if cand is not None and cand.organization_id == user.organization_id and (
                cand.user_id == user.id or user.role == "company_admin"
            ):
                session = cand
        if session is None:
            raw_title = body.query.strip().replace("\n", " ")
            session = m.KnowledgeSession(
                organization_id=user.organization_id,
                user_id=user.id,
                title=raw_title[:60] + ("…" if len(raw_title) > 60 else ""),
            )
            db.add(session)
            db.flush()

        user_msg = m.KnowledgeMessage(
            organization_id=user.organization_id,
            session_id=session.id,
            user_id=user.id,
            role="user",
            content=body.query,
            trace_id=trace_id or None,
        )
        assistant_msg = m.KnowledgeMessage(
            organization_id=user.organization_id,
            session_id=session.id,
            user_id=user.id,
            role="assistant",
            content=str(result.get("answer") or ""),
            trace_id=trace_id or None,
            model=model_name,
            mode=str(result.get("mode") or body.mode),
            answer_mode=str(result.get("answer_mode") or ""),
            latency_ms=int(result.get("latency_ms") or 0),
            prompt_tokens=prompt_tok,
            completion_tokens=completion_tok,
            total_tokens=total_tok,
            estimated_cost=est_cost,
            tool_calls_count=len(tool_calls),
            meta_json={
                "query": body.query,
                "retrieval_query": result.get("retrieval_query"),
                "reranked": bool(result.get("reranked")),
                "backend": result.get("backend"),
                "embedding_model": result.get("embedding_model"),
                "steps": result.get("steps") or [],
                "tool_calls": tool_calls,
                "hits": result.get("hits") or [],
                "citations": result.get("citations") or [],
                "citation_check": result.get("citation_check"),
                "refused": bool(result.get("refused")),
                "refusal_reason": result.get("refusal_reason"),
                "grounding": result.get("grounding"),
                "mentioned_user_ids": [u["id"] for u in (result.get("mentioned_users") or []) if u.get("id")],
                "fallback_used": bool(usage.get("fallback_used")),
                "fallback_from_model": usage.get("fallback_from_model"),
                "streamed": streamed,
            },
        )
        db.add_all([user_msg, assistant_msg])
        session.message_count = int(session.message_count or 0) + 2
        session.total_prompt_tokens = int(session.total_prompt_tokens or 0) + prompt_tok
        session.total_completion_tokens = int(session.total_completion_tokens or 0) + completion_tok
        session.total_tokens = int(session.total_tokens or 0) + total_tok
        session.total_estimated_cost = round(float(session.total_estimated_cost or 0.0) + est_cost, 6)
        session.total_tool_calls = int(session.total_tool_calls or 0) + len(tool_calls)
        session.updated_at = m.now()
        db.flush()
        result = {
            **result,
            "session_id": session.id,
            "session_title": session.title,
            "session_totals": {
                "message_count": session.message_count,
                "total_tokens": session.total_tokens,
                "total_estimated_cost": session.total_estimated_cost,
                "total_tool_calls": session.total_tool_calls,
            },
        }

    actor_entity = db.get(m.User, user.id)
    if actor_entity is not None:
        c_check = result.get("citation_check") or {}
        audit(db, user, "rag_query", actor_entity, {
            "mode": body.mode,
            "reranked": body.use_rerank,
            "backend": result["backend"],
            "hits": len(result["hits"]),
            "tool_calls": [t["name"] for t in tool_calls],
            "latency_ms": result["latency_ms"],
            "model": model_name,
            "prompt_tokens": prompt_tok,
            "completion_tokens": completion_tok,
            "total_tokens": total_tok,
            "estimated_cost": est_cost,
            "session_id": session.id if session is not None else None,
            "history_turns": len(body.history),
            "streamed": streamed,
            "refused": bool(result.get("refused")),
            "refusal_reason": result.get("refusal_reason"),
            "citation_status": c_check.get("status"),
            "verified_citations_count": int(c_check.get("verified_count") or 0),
            "ungrounded_citations_count": int(c_check.get("ungrounded_count") or 0),
        })
    db.commit()
    return result


@router.get("/knowledge/sessions")
def list_knowledge_sessions(
    scope: str = "mine",
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(m.KnowledgeSession).where(m.KnowledgeSession.organization_id == user.organization_id)
    if scope != "all" or user.role != "company_admin":
        stmt = stmt.where(m.KnowledgeSession.user_id == user.id)
    rows = db.scalars(stmt.order_by(m.KnowledgeSession.updated_at.desc()).limit(50)).all()
    user_ids = {r.user_id for r in rows}
    users_map = {
        u.id: u for u in db.scalars(select(m.User).where(m.User.id.in_(user_ids))).all()
    } if user_ids else {}
    return [
        {
            **s.KnowledgeSessionOut.model_validate(r).model_dump(mode="json"),
            "owner_name": users_map[r.user_id].name if r.user_id in users_map else None,
        }
        for r in rows
    ]


@router.get("/knowledge/sessions/{session_id}")
def get_knowledge_session(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        raise HTTPException(404, "历史对话不存在")
    if sess.user_id != user.id and user.role != "company_admin":
        raise HTTPException(403, "无权查看该历史对话")
    msgs = db.scalars(
        select(m.KnowledgeMessage)
        .where(m.KnowledgeMessage.session_id == sess.id)
        .order_by(m.KnowledgeMessage.created_at.asc())
    ).all()

    # Re-serialize mentioned users under current viewer's RBAC permissions
    all_mentioned_ids = {
        uid
        for msg in msgs
        for uid in ((msg.meta_json or {}).get("mentioned_user_ids") or [])
    }
    mentioned_map: dict[str, dict] = {}
    if all_mentioned_ids:
        for u_row in db.scalars(select(m.User).where(m.User.id.in_(all_mentioned_ids))).all():
            if can_view_profile(user, u_row):
                mentioned_map[u_row.id] = serialize_user_for_viewer(user, u_row)

    out_msgs = []
    for msg in msgs:
        meta = msg.meta_json or {}
        mentioned = [
            mentioned_map[uid]
            for uid in (meta.get("mentioned_user_ids") or [])
            if uid in mentioned_map
        ]
        out_msgs.append({
            "id": msg.id,
            "role": msg.role,
            "content": msg.content,
            "trace_id": msg.trace_id,
            "model": msg.model,
            "mode": msg.mode,
            "answer_mode": msg.answer_mode,
            "latency_ms": msg.latency_ms,
            "prompt_tokens": msg.prompt_tokens,
            "completion_tokens": msg.completion_tokens,
            "total_tokens": msg.total_tokens,
            "estimated_cost": msg.estimated_cost,
            "tool_calls_count": msg.tool_calls_count,
            "steps": meta.get("steps") or [],
            "tool_calls": meta.get("tool_calls") or [],
            "hits": meta.get("hits") or [],
            "citations": meta.get("citations") or [],
            "citation_check": meta.get("citation_check"),
            "refused": bool(meta.get("refused")),
            "refusal_reason": meta.get("refusal_reason"),
            "mentioned_users": mentioned,
            "retrieval_query": meta.get("retrieval_query"),
            "reranked": bool(meta.get("reranked")),
            "backend": meta.get("backend"),
            "embedding_model": meta.get("embedding_model"),
            "created_at": msg.created_at,
        })
    return {
        "session": s.KnowledgeSessionOut.model_validate(sess).model_dump(mode="json"),
        "messages": out_msgs,
    }


@router.delete("/knowledge/sessions/{session_id}", status_code=204)
def delete_knowledge_session(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        raise HTTPException(404, "历史对话不存在")
    if sess.user_id != user.id and user.role != "company_admin":
        raise HTTPException(403, "无权删除该历史对话")
    db.execute(delete(m.KnowledgeMessage).where(m.KnowledgeMessage.session_id == sess.id))
    audit(db, user, "delete_knowledge_session", sess, {"title": sess.title})
    db.delete(sess)
    db.commit()
    return Response(status_code=204)


@router.post("/knowledge/query")
def query_knowledge(
    body: s.KnowledgeQueryRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    if body.generate_answer:
        check_org_token_budget(db, user)
    history_dicts = [turn.model_dump() for turn in body.history] or _load_session_history(db, user, body.session_id)
    trace_id = get_trace_id()
    result: dict | None = None
    for event_type, payload in run_knowledge_chat_stream(
        db,
        user,
        provider,
        query=body.query,
        top_k=body.top_k,
        mode=body.mode,
        use_rerank=body.use_rerank,
        generate_answer=body.generate_answer,
        use_tools=body.use_tools,
        project_id=body.project_id,
        history=history_dicts,
        trace_id=trace_id,
    ):
        if event_type == "result":
            result = payload
    assert result is not None
    return _persist_knowledge_turn(db, user, body, result, streamed=False)


@router.post("/knowledge/query/stream")
def query_knowledge_stream(
    body: s.KnowledgeQueryRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    if body.generate_answer:
        check_org_token_budget(db, user)
    stream_trace_id = get_trace_id()

    def event_stream():
        set_trace_id(stream_trace_id)
        try:
            with SessionLocal() as stream_db:
                history_dicts = [turn.model_dump() for turn in body.history] or _load_session_history(
                    stream_db, user, body.session_id
                )
                final_result: dict | None = None
                for event_type, payload in run_knowledge_chat_stream(
                    stream_db,
                    user,
                    provider,
                    query=body.query,
                    top_k=body.top_k,
                    mode=body.mode,
                    use_rerank=body.use_rerank,
                    generate_answer=body.generate_answer,
                    use_tools=body.use_tools,
                    project_id=body.project_id,
                    history=history_dicts,
                    trace_id=stream_trace_id,
                ):
                    if event_type == "step":
                        yield sse_frame("step", payload)
                    elif event_type == "delta":
                        yield sse_frame("delta", payload)
                    elif event_type == "result":
                        final_result = payload
                if final_result is not None:
                    persisted = _persist_knowledge_turn(stream_db, user, body, final_result, streamed=True)
                    yield sse_frame("result", persisted)
                yield sse_frame("done", {"trace_id": stream_trace_id})
        except HTTPException as exc:
            yield sse_frame("error", {"detail": exc.detail, "trace_id": stream_trace_id})
        except Exception as exc:
            yield sse_frame("error", {"detail": f"知识库对话检索失败：{exc}", "trace_id": stream_trace_id})
        finally:
            set_trace_id("")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Content-Encoding": "identity",
            "X-Accel-Buffering": "no",
            "X-Trace-Id": stream_trace_id,
        },
    )
