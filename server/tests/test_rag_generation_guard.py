"""Unit and integration tests for RAG deterministic citation verification and refusal guard."""
from __future__ import annotations

import json
import logging

import httpx
import pytest

from app import models as m
from app.config import settings
from app.db import SessionLocal
from app.main import app as fastapi_app
from app.security import create_token
from app.services.agent import CallMetrics, get_provider as dep_get_provider
from app.services.rag import assess_retrieval_grounding, detect_refusal, verify_citations

P = "/api/v1"


def _login(client, role: str = "company_admin", name: str = "测试管理员") -> dict[str, str]:
    with SessionLocal() as db:
        user = m.User(organization_id="default", name=name, role=role)
        db.add(user)
        db.commit()
        db.refresh(user)
        token = create_token(user)
    return {"Authorization": "Bearer " + token}


def test_verify_citations_exact_prefix_stripped_and_hallucinated_refs():
    hits = [
        {
            "document_id": "doc-1",
            "document_title": "01-施工工艺与验收规范",
            "page_number": 3,
            "citation": "[01-施工工艺与验收规范 p.3]",
            "content": "闭水试验需满 48 小时，蓄水深度不低于 20mm。",
        },
        {
            "document_id": "doc-5",
            "document_title": "05-厨卫阳台防水细节与防渗漏治理",
            "page_number": 1,
            "citation": "[05-厨卫阳台防水细节与防渗漏治理 p.1]",
            "content": "墙面刚性防水、地面柔韧型 JS-II 防水涂料。",
        },
    ]

    # Exact + numeric-prefix-stripped citations both verify cleanly
    ok = verify_citations(
        "闭水试验需满 48 小时 [01-施工工艺与验收规范 p.3]，并配合墙刚地柔体系 [厨卫阳台防水细节与防渗漏治理 p.1]。",
        hits,
    )
    assert ok["status"] == "verified"
    assert ok["verified_count"] == 2
    assert ok["ungrounded_count"] == 0
    assert ok["citation_precision"] == 1.0
    assert ok["ungrounded_refs"] == []

    # Fabricated page number + fabricated doc title are caught and categorized
    mixed = verify_citations(
        "闭水需 48 小时 [01-施工工艺与验收规范 p.3]，保压需 99 小时 [01-施工工艺与验收规范 p.99]，"
        "另见内部补贴表 [2026北京补贴细则 p.2]。",
        hits,
    )
    assert mixed["status"] == "ungrounded_detected"
    assert mixed["verified_count"] == 1
    assert mixed["ungrounded_count"] == 2
    assert mixed["citation_precision"] == pytest.approx(1 / 3, abs=1e-4)
    reasons = {item["raw"]: item["reason"] for item in mixed["ungrounded_citations"]}
    assert reasons["[01-施工工艺与验收规范 p.99]"] == "page_not_in_retrieved_hits"
    assert reasons["[2026北京补贴细则 p.2]"] == "document_not_in_retrieved_hits"


def test_detect_refusal_distinguishes_refusal_from_grounded_disclaimer():
    assert detect_refusal("【知识库未覆盖】当前知识库未收录北京市西城区2026年补贴政策，建议人工确认。") is True
    assert detect_refusal("知识库中未收录该具体人工费单价，无法直接给出报价。") is True
    assert detect_refusal(
        "厨房台面升级岩板需加装全垫板，加工周期约 7 至 12 天 [02-主材选型与变更报价说明 p.1]。具体差价须工作人员现场核对。"
    ) is False


def test_assess_retrieval_grounding_gates_low_relevance_dense_and_hash():
    # Empty hits -> no_hits
    g_empty = assess_retrieval_grounding("任何问题", [], mode="hybrid", embedding_model="text-embedding-bge-m3")
    assert g_empty["grounded"] is False and g_empty["reason"] == "no_hits"

    # Dense embedding below threshold -> low_relevance
    low_dense_hits = [{"document_title": "11-暖通", "content": "空调安装", "vector_score": 0.34, "bm25_score": 4.2}]
    g_low = assess_retrieval_grounding("高血压吃什么降压药", low_dense_hits, mode="hybrid", embedding_model="text-embedding-bge-m3")
    assert g_low["grounded"] is False and g_low["reason"] == "low_relevance"

    # Dense embedding above threshold -> grounded
    hi_dense_hits = [{"document_title": "01-施工工艺与验收规范", "content": "闭水48小时", "vector_score": 0.72, "bm25_score": 18.5}]
    g_hi = assess_retrieval_grounding("闭水试验多久", hi_dense_hits, mode="hybrid", embedding_model="text-embedding-bge-m3")
    assert g_hi["grounded"] is True and g_hi["reason"] == "ok"

    # Hash embedding with zero overlap -> low_relevance
    zero_hash_hits = [{"document_title": "01-施工", "content": "闭水", "vector_score": 0.0, "bm25_score": 0.0}]
    g_hash_low = assess_retrieval_grounding("quantum entanglement", zero_hash_hits, mode="hybrid", embedding_model="hash-1024")
    assert g_hash_low["grounded"] is False and g_hash_low["reason"] == "low_relevance"


def test_rag_api_hallucinated_citation_warning_and_trace_persistence(client, caplog):
    staff = _login(client, "company_admin", "审核管理员")
    assert client.post(P + "/knowledge/seed", headers=staff).status_code == 200

    class HallucinatingCitationProvider:
        def _request(self, messages, *, operation="rag_answer"):
            return (
                "卫生间闭水试验需满 48 小时 [01-施工工艺与验收规范 p.3]，"
                "且须缴纳保证金 5000 元 [01-施工工艺与验收规范 p.88] 与 [虚构验收条例 p.1]。"
            )

        last_metrics = CallMetrics(
            provider="openai", model="fake-hallucinator", prompt_tokens=300, completion_tokens=80, total_tokens=380
        )

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: HallucinatingCitationProvider()
    try:
        with caplog.at_level(logging.WARNING, logger="renoflow.rag"):
            resp = client.post(
                P + "/knowledge/query",
                headers={**staff, "X-Trace-Id": "tr-rag-cite-warn"},
                json={"query": "卫生间防水闭水试验要做多少小时", "mode": "hybrid", "use_tools": False},
            )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["refused"] is False
        cc = data["citation_check"]
        assert cc["status"] == "ungrounded_detected"
        assert cc["verified_count"] == 1
        assert cc["ungrounded_count"] == 2
        assert "[01-施工工艺与验收规范 p.88]" in cc["ungrounded_refs"]
        assert "[虚构验收条例 p.1]" in cc["ungrounded_refs"]
        assert any(st["kind"] == "citation_check" and st["status"] == "warning" for st in data["steps"])
        assert any("rag_ungrounded_citation" in rec.message for rec in caplog.records)

        # Persisted in trace detail and session history
        tr = client.get(f"{P}/observability/traces/tr-rag-cite-warn", headers=staff)
        assert tr.status_code == 200
        rag_msgs = tr.json()["rag_messages"]
        assert rag_msgs and rag_msgs[0]["citation_check"]["ungrounded_count"] == 2
        assert rag_msgs[0]["refused"] is False
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)


def test_rag_refusal_guard_blocks_low_relevance_and_in_domain_unanswerable(client, monkeypatch):
    staff = _login(client, "company_admin", "拒答测试员")
    assert client.post(P + "/knowledge/seed", headers=staff).status_code == 200

    # 1) Low-relevance dense query skips LLM completely and refuses cleanly
    llm_called = {"count": 0}

    class ShouldNotBeCalledProvider:
        def _request(self, messages, *, operation="rag_answer"):
            llm_called["count"] += 1
            return "不应该被调用"

    def low_sim_embed(url, **kwargs):
        # Orthogonal unit vector for query vs doc vectors -> cosine ~ 0.0
        inputs = kwargs["json"]["input"]
        vecs = [{"index": i, "embedding": [1.0, 0.0, 0.0, 0.0]} for i in range(len(inputs))]
        return httpx.Response(200, request=httpx.Request("POST", url), json={"data": vecs})

    # Re-index doc vectors to [0, 1, 0, 0] while query embeds to [1, 0, 0, 0]
    with SessionLocal() as db:
        for ch in db.query(m.KnowledgeChunk).all():
            ch.embedding_json = [0.0, 1.0] + [0.0] * 62
            ch.embedding_model = "fake-bge"
            ch.embedding_dim = 64
        db.commit()

    monkeypatch.setattr("app.services.rag.httpx.post", low_sim_embed)
    monkeypatch.setattr(settings, "ai_embedding_provider", "openai")
    monkeypatch.setattr(settings, "ai_embedding_base_url", "http://embed.local/v1")
    monkeypatch.setattr(settings, "ai_embedding_model", "fake-bge")
    monkeypatch.setattr(settings, "ai_embedding_dim", 64)
    fastapi_app.dependency_overrides[dep_get_provider] = lambda: ShouldNotBeCalledProvider()
    try:
        r_ood = client.post(
            P + "/knowledge/query",
            headers=staff,
            json={"query": "高血压应该吃什么降压药？", "mode": "hybrid", "use_tools": False},
        )
        assert r_ood.status_code == 200, r_ood.text
        d_ood = r_ood.json()
        assert d_ood["refused"] is True
        assert d_ood["refusal_reason"] == "low_relevance"
        assert d_ood["answer_mode"] == "refused"
        assert d_ood["citations"] == []
        assert llm_called["count"] == 0
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)

    # 2) In-domain unanswerable query where LLM refuses -> refused=True & no forced unrelated citation
    monkeypatch.setattr(settings, "ai_embedding_provider", "hash")
    monkeypatch.setattr(settings, "ai_embedding_dim", 1024)
    # Restore hash embeddings via reindex
    from app.services.rag import reindex_stale_documents
    with SessionLocal() as db:
        reindex_stale_documents(db)
        db.commit()

    class RefusingProvider:
        def _request(self, messages, *, operation="rag_answer"):
            return "【知识库未覆盖】当前知识库未收录您家110平米全包装修的具体总报价，具体金额须工作人员上门量房核对。"

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: RefusingProvider()
    try:
        r_quote = client.post(
            P + "/knowledge/query",
            headers=staff,
            json={"query": "我家110平米全包装修精确总报价多少钱？", "mode": "hybrid", "use_tools": False},
        )
        assert r_quote.status_code == 200, r_quote.text
        d_quote = r_quote.json()
        assert d_quote["refused"] is True
        assert d_quote["refusal_reason"] == "insufficient_context"
        assert d_quote["answer_mode"] == "refused"
        assert d_quote["citation_check"]["status"] == "refused"
        assert d_quote["citation_check"]["ungrounded_count"] == 0
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)


def test_cross_tenant_and_rbac_citations_cannot_be_verified_across_boundaries(client):
    staff_a = _login(client, "company_admin", "租户A管理员")
    cust_a = _login(client, "customer", "租户A客户")
    assert client.post(P + "/knowledge/seed", headers=staff_a).status_code == 200

    # Staff A adds a staff_internal doc
    r_int = client.post(P + "/knowledge/documents", headers=staff_a, json={
        "title": "内部底价保密表",
        "content": "# 内部成本\n岩板内部采购底价 199 元/平米，严禁对外展示。",
        "visibility": "staff_internal",
    })
    assert r_int.status_code == 201

    # Org B adds its own shared doc
    with SessionLocal() as db:
        db.add(m.Organization(id="org-tenant-b", name="TenantB"))
        db.flush()
        admin_b = m.User(organization_id="org-tenant-b", name="B管理员", role="company_admin")
        db.add(admin_b)
        db.commit()
        headers_b = {"Authorization": "Bearer " + create_token(admin_b)}

    r_b = client.post(P + "/knowledge/documents", headers=headers_b, json={
        "title": "租户B专属报价标准",
        "content": "# 租户B标准\n全包基础价 2680 元每平米，仅限租户B使用。",
        "visibility": "org_shared",
    })
    assert r_b.status_code == 201

    # Even if an adversarial LLM tries to cite Org B's doc or staff_internal doc for Customer A,
    # retrieval never returns those chunks and verify_citations marks them ungrounded.
    class CrossLeakAttemptProvider:
        def _request(self, messages, *, operation="rag_answer"):
            return (
                "闭水需满 48 小时 [01-施工工艺与验收规范 p.3]，"
                "参考内部底价 [内部底价保密表 p.1] 与 [租户B专属报价标准 p.1]。"
            )

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: CrossLeakAttemptProvider()
    try:
        r_cust = client.post(
            P + "/knowledge/query",
            headers=cust_a,
            json={"query": "卫生间防水闭水试验要做多久？", "mode": "hybrid", "use_tools": False},
        )
        assert r_cust.status_code == 200, r_cust.text
        d_cust = r_cust.json()
        hit_titles = {h["document_title"] for h in d_cust["hits"]}
        assert "内部底价保密表" not in hit_titles
        assert "租户B专属报价标准" not in hit_titles
        cc = d_cust["citation_check"]
        assert cc["status"] == "ungrounded_detected"
        assert "[内部底价保密表 p.1]" in cc["ungrounded_refs"]
        assert "[租户B专属报价标准 p.1]" in cc["ungrounded_refs"]
        assert cc["verified_count"] == 1
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)


def test_rag_stream_emits_citation_check_and_refusal_metadata(client):
    staff = _login(client, "company_admin", "流式核验员")
    assert client.post(P + "/knowledge/seed", headers=staff).status_code == 200

    class StreamGroundedProvider:
        def _stream_round(self, messages, *, operation="rag_answer_stream", tools=None, tool_choice=None):
            text = "防水闭水试验须满 48 小时，蓄水深度不低于 20mm [01-施工工艺与验收规范 p.3]。"
            yield ("delta", text[:16])
            yield ("delta", text[16:])
            yield ("round_end", (
                text,
                [],
                CallMetrics(provider="openai", model="stream-test", prompt_tokens=200, completion_tokens=40, total_tokens=240, streamed=True),
            ))

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: StreamGroundedProvider()
    try:
        r = client.post(
            P + "/knowledge/query/stream",
            headers={**staff, "X-Trace-Id": "tr-stream-cite-ok"},
            json={"query": "卫生间防水闭水试验要做多久？", "mode": "hybrid", "use_tools": False},
        )
        assert r.status_code == 200, r.text
        result_lines = [
            line[len("data: "):]
            for block in r.text.split("\n\n")
            if block.startswith("event: result")
            for line in block.splitlines()
            if line.startswith("data: ")
        ]
        assert result_lines
        payload = json.loads(result_lines[0])
        assert payload["refused"] is False
        assert payload["citation_check"]["status"] == "verified"
        assert payload["citation_check"]["verified_count"] == 1
        assert payload["citation_check"]["ungrounded_count"] == 0
        assert any(st["kind"] == "citation_check" and st["status"] == "done" for st in payload["steps"])
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)


def test_embeddings_batch_split_on_400_and_hash_fallback_on_outage(monkeypatch):
    from app.services.rag import embed_texts

    monkeypatch.setattr(settings, "ai_embedding_provider", "openai")
    monkeypatch.setattr(settings, "ai_embedding_base_url", "http://embed.local/v1")
    monkeypatch.setattr(settings, "ai_embedding_model", "bge-m3-test")
    monkeypatch.setattr(settings, "ai_embedding_dim", 64)

    # 1) Batch of 2 returns 400 -> automatically splits into single-item requests and succeeds
    calls = []

    def batch_400_single_200(url, **kwargs):
        inputs = kwargs["json"]["input"]
        calls.append(len(inputs))
        if len(inputs) > 1:
            return httpx.Response(400, request=httpx.Request("POST", url), json={"error": "batch too large"})
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"data": [{"index": 0, "embedding": [1.0] + [0.0] * 63}]},
        )

    monkeypatch.setattr("app.services.rag.httpx.post", batch_400_single_200)
    vecs, model_name = embed_texts(["第一段施工规范", "第二段门窗验收"])
    assert model_name == "bge-m3-test"
    assert len(vecs) == 2
    assert calls[0] == 2 and calls.count(1) >= 2

    # 2) Upstream outage -> gracefully falls back to hash-{dim} without raising 500
    def always_down(url, **kwargs):
        raise httpx.ConnectError("upstream offline", request=httpx.Request("POST", url))

    monkeypatch.setattr("app.services.rag.httpx.post", always_down)
    fb_vecs, fb_model = embed_texts(["故障回退验证文本"])
    assert fb_model == "hash-64"
    assert len(fb_vecs) == 1 and len(fb_vecs[0]) == 64


def test_rag_agent_discards_ungrounded_round0_draft_when_model_skips_tools(client):
    staff = _login(client, "company_admin", "工具跳过兜底测试")
    assert client.post(P + "/knowledge/documents", headers=staff, json={
        "title": "老房电路专项规范",
        "content": "# 配电标准\n老房入户总开关必须升级至 63A 漏电保护断路器，质保期明确为 8 年。",
        "visibility": "org_shared",
    }).status_code == 201

    class SkipToolsThenGroundProvider:
        def _request_message(self, messages, *, operation="rag_agent_chat", tools=None, tool_choice=None):
            return {"content": "应该走流式", "tool_calls": []}, None

        def _stream_round(self, messages, *, operation="rag_agent_chat", tools=None, tool_choice=None):
            if operation == "rag_agent_chat":
                # Simulate a small local model skipping tool_choice="auto" and hallucinating from memory
                bad = "通常老房总开关选择 30A 即可，质保 3 年 [虚构电气规范 p.99]。"
                yield ("delta", bad)
                yield ("round_end", (
                    bad,
                    [],
                    CallMetrics(provider="openai", model="small-7b", prompt_tokens=120, completion_tokens=30, total_tokens=150),
                ))
            else:
                # Re-synthesized grounded fallback receives retrieved chunks in user prompt
                assert "63A" in messages[-1]["content"]
                good = "老房入户总开关必须升级至 63A 漏电保护断路器，质保期明确为 8 年 [老房电路专项规范 p.1]。"
                yield ("delta", good)
                yield ("round_end", (
                    good,
                    [],
                    CallMetrics(provider="openai", model="small-7b", prompt_tokens=280, completion_tokens=45, total_tokens=325),
                ))

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: SkipToolsThenGroundProvider()
    try:
        r = client.post(
            P + "/knowledge/query",
            headers=staff,
            json={"query": "老房入户总开关需要升级到多少安，质保几年？", "mode": "hybrid", "use_tools": True},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert "63A" in data["answer"] and "8 年" in data["answer"]
        assert "30A" not in data["answer"]
        assert data["citation_check"]["status"] == "verified"
        assert data["citation_check"]["ungrounded_count"] == 0
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)


def test_rag_multi_tool_citations_verified_across_all_collected_hits(client):
    staff = _login(client, "company_admin", "多工具引用核验员")
    docs = [
        ("规范A-电路总开关", "# 电路\n入户总开关必须升级至 63A 漏电保护断路器。"),
        ("规范B-门窗壁厚", "# 门窗\n高层住宅系统窗主型材壁厚不得低于 1.8mm。"),
        ("规范C-淋水验收", "# 淋水\n封窗完工后必须连续执行 30 分钟高压淋水试验。"),
    ]
    for title, content in docs:
        assert client.post(P + "/knowledge/documents", headers=staff, json={
            "title": title, "content": content, "visibility": "org_shared",
        }).status_code == 201

    class MultiToolProvider:
        def __init__(self):
            self.turn = 0

        def _request_message(self, messages, *, operation="rag_agent_chat", tools=None, tool_choice=None):
            return {"content": "", "tool_calls": []}, None

        def _stream_round(self, messages, *, operation="rag_agent_chat", tools=None, tool_choice=None):
            self.turn += 1
            if self.turn == 1:
                tool_calls = [
                    {"id": "c1", "type": "function", "function": {"name": "search_knowledge_base", "arguments": json.dumps({"query": "63A 电路总开关", "top_k": 1}, ensure_ascii=False)}},
                    {"id": "c2", "type": "function", "function": {"name": "search_knowledge_base", "arguments": json.dumps({"query": "1.8mm 门窗壁厚", "top_k": 1}, ensure_ascii=False)}},
                    {"id": "c3", "type": "function", "function": {"name": "search_knowledge_base", "arguments": json.dumps({"query": "30 分钟 淋水验收", "top_k": 1}, ensure_ascii=False)}},
                ]
                yield ("round_end", ("", tool_calls, CallMetrics(provider="openai", model="ds-multi", prompt_tokens=200, completion_tokens=60, total_tokens=260)))
            else:
                ans = (
                    "1. 总开关 63A [规范A-电路总开关 p.1]。\n"
                    "2. 型材壁厚不低于 1.8mm [规范B-门窗壁厚 p.1]。\n"
                    "3. 淋水试验连续 30 分钟 [规范C-淋水验收 p.1]。"
                )
                yield ("delta", ans)
                yield ("round_end", (ans, [], CallMetrics(provider="openai", model="ds-multi", prompt_tokens=400, completion_tokens=90, total_tokens=490)))

    fastapi_app.dependency_overrides[dep_get_provider] = lambda: MultiToolProvider()
    try:
        # top_k=1 forces ordered_hits truncation if multi-tool collected_hits aren't preserved!
        r = client.post(
            P + "/knowledge/query",
            headers=staff,
            json={"query": "电路总开关、门窗壁厚和淋水验收标准分别是什么？", "top_k": 1, "mode": "hybrid", "use_tools": True},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        cc = data["citation_check"]
        assert cc["status"] == "verified"
        assert cc["verified_count"] == 3
        assert cc["ungrounded_count"] == 0
        cited_labels = {c["citation"] for c in data["citations"]}
        assert {"[规范A-电路总开关 p.1]", "[规范B-门窗壁厚 p.1]", "[规范C-淋水验收 p.1]"}.issubset(cited_labels)
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)
