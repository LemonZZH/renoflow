"""Tests for LLM primary->fallback auto-failover and per-org daily Token hard budget."""
from __future__ import annotations

import json
from contextlib import contextmanager

import httpx

from app import models as m
from app.config import settings
from app.db import SessionLocal
from app.security import create_token
from app.services.agent import OpenAICompatibleProvider


def _seed_two_orgs():
    with SessionLocal() as db:
        for oid, oname in (("org-budget-a", "A 工作室"), ("org-budget-b", "B 工作室")):
            if not db.get(m.Organization, oid):
                db.add(m.Organization(id=oid, name=oname))
        db.flush()
        admin_a = m.User(organization_id="org-budget-a", name="A管理员", role="company_admin")
        admin_b = m.User(organization_id="org-budget-b", name="B管理员", role="company_admin")
        db.add_all([admin_a, admin_b])
        db.flush()
        sess_a = m.KnowledgeSession(organization_id="org-budget-a", user_id=admin_a.id, title="预算测试会话")
        db.add(sess_a)
        db.commit()
        return {
            "admin_a": admin_a.id,
            "admin_b": admin_b.id,
            "sess_a": sess_a.id,
            "headers_a": {"Authorization": f"Bearer {create_token(admin_a)}"},
            "headers_b": {"Authorization": f"Bearer {create_token(admin_b)}"},
        }


def _fake_http_response(status_code: int, body: dict, url: str = "http://test-llm.local/v1/chat/completions"):
    req = httpx.Request("POST", url)
    return httpx.Response(status_code, json=body, request=req)


def test_llm_sync_primary_failover_to_fallback_and_observability(client, monkeypatch):
    ctx = _seed_two_orgs()
    calls: list[tuple[str, str]] = []

    monkeypatch.setattr(settings, "ai_base_url", "http://primary.local/v1")
    monkeypatch.setattr(settings, "ai_model", "primary-72b")
    monkeypatch.setattr(settings, "ai_fallback_base_url", "http://fallback.local/v1")
    monkeypatch.setattr(settings, "ai_fallback_api_key", "sk-fb-test")
    monkeypatch.setattr(settings, "ai_fallback_model", "fallback-mini")
    monkeypatch.setattr(settings, "ai_max_retries", 1)
    monkeypatch.setattr(settings, "ai_retry_backoff_seconds", 0.0)
    monkeypatch.setattr(settings, "ai_enable_tools", False)

    valid_analysis = {
        "summary": "客户 95 平全屋翻新，预算 25 万，现代简约风格。",
        "lead_profile": {"area": "95平米", "budget": "25万", "style": "现代简约"},
        "requirements": ["全屋翻新", "现代简约"],
        "decisions": [],
        "tasks": [{"title": "预约量房", "owner_role": "设计师", "due_date": None}],
        "risks": [],
        "changes": [],
        "questions": ["何时可以量房？"],
        "confidence": 0.85,
        "requires_human_review": True,
    }

    def fake_post(url, headers=None, json=None, timeout=None):
        calls.append((url, (json or {}).get("model", "")))
        if "primary.local" in url:
            return _fake_http_response(503, {"error": "primary overloaded"}, url=url)
        assert headers and headers.get("Authorization") == "Bearer sk-fb-test"
        return _fake_http_response(
            200,
            {
                "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": _dumps(valid_analysis)}}],
                "usage": {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
            },
            url=url,
        )

    monkeypatch.setattr(httpx, "post", fake_post)

    intake_res = client.post(
        "/api/v1/intakes",
        headers=ctx["headers_a"],
        json={"customer_name": "王先生", "text": "95平米现代简约装修，预算25万，希望月底量房。", "processing_consent": True},
    )
    assert intake_res.status_code == 201, intake_res.text
    intake_id = intake_res.json()["id"]

    ana_res = client.post(f"/api/v1/intakes/{intake_id}/analyze", headers=ctx["headers_a"])
    assert ana_res.status_code == 200, ana_res.text
    body = ana_res.json()
    assert body["status"] == "completed"
    meta = body["meta_json"]
    assert meta["fallback_used"] is True
    assert meta["fallback_from_model"] == "primary-72b"
    assert meta["model"] == "fallback-mini"
    assert meta["total_tokens"] == 200
    # 2 primary attempts (initial + 1 retry) + 1 fallback attempt
    assert [u for u, _ in calls] == [
        "http://primary.local/v1/chat/completions",
        "http://primary.local/v1/chat/completions",
        "http://fallback.local/v1/chat/completions",
    ]
    assert calls[-1][1] == "fallback-mini"

    obs = client.get("/api/v1/observability/summary", headers=ctx["headers_a"])
    assert obs.status_code == 200
    obs_data = obs.json()
    assert obs_data["fallback_runs"] >= 1
    assert obs_data["today_tokens_used"] >= 200
    assert any(t["fallback_used"] is True and t["fallback_from_model"] == "primary-72b" for t in obs_data["recent_traces"])


def test_llm_stream_primary_failover_to_fallback(monkeypatch):
    monkeypatch.setattr(settings, "ai_base_url", "http://primary.local/v1")
    monkeypatch.setattr(settings, "ai_model", "primary-stream")
    monkeypatch.setattr(settings, "ai_fallback_base_url", "http://fallback.local/v1")
    monkeypatch.setattr(settings, "ai_fallback_model", "fallback-stream")
    monkeypatch.setattr(settings, "ai_max_retries", 0)
    monkeypatch.setattr(settings, "ai_retry_backoff_seconds", 0.0)

    seen: list[tuple[str, str]] = []

    class _FakeStreamResp:
        def __init__(self, status_code: int, lines: list[str], url: str):
            self.status_code = status_code
            self._lines = lines
            self._url = url

        def raise_for_status(self):
            if self.status_code >= 400:
                req = httpx.Request("POST", self._url)
                raise httpx.HTTPStatusError("err", request=req, response=httpx.Response(self.status_code, request=req))

        def iter_lines(self):
            for line in self._lines:
                yield line

    @contextmanager
    def fake_stream(method, url, headers=None, json=None, timeout=None):
        seen.append((url, (json or {}).get("model", "")))
        if "primary.local" in url:
            yield _FakeStreamResp(429, [], url)
        else:
            lines = [
                'data: {"choices":[{"delta":{"content":"备选模型"},"finish_reason":null}]}',
                'data: {"choices":[{"delta":{"content":"流式恢复成功"},"finish_reason":"stop"}],"usage":{"prompt_tokens":30,"completion_tokens":20,"total_tokens":50}}',
                "data: [DONE]",
            ]
            yield _FakeStreamResp(200, lines, url)

    monkeypatch.setattr(httpx, "stream", fake_stream)

    provider = OpenAICompatibleProvider()
    events = list(provider._stream_round([{"role": "user", "content": "hi"}], operation="test_stream"))
    deltas = [v for k, v in events if k == "delta"]
    round_end = [v for k, v in events if k == "round_end"][0]
    content, tool_calls, metrics = round_end
    assert "".join(deltas) == "备选模型流式恢复成功"
    assert content == "备选模型流式恢复成功"
    assert tool_calls == []
    assert metrics.fallback_used is True
    assert metrics.fallback_from_model == "primary-stream"
    assert metrics.model == "fallback-stream"
    assert metrics.total_tokens == 50
    assert seen == [
        ("http://primary.local/v1/chat/completions", "primary-stream"),
        ("http://fallback.local/v1/chat/completions", "fallback-stream"),
    ]


def test_non_retryable_401_does_not_failover(monkeypatch):
    monkeypatch.setattr(settings, "ai_base_url", "http://primary.local/v1")
    monkeypatch.setattr(settings, "ai_model", "primary-m")
    monkeypatch.setattr(settings, "ai_fallback_base_url", "http://fallback.local/v1")
    monkeypatch.setattr(settings, "ai_fallback_model", "fallback-m")
    monkeypatch.setattr(settings, "ai_max_retries", 1)
    monkeypatch.setattr(settings, "ai_retry_backoff_seconds", 0.0)

    called_urls: list[str] = []

    def fake_post(url, headers=None, json=None, timeout=None):
        called_urls.append(url)
        return _fake_http_response(401, {"error": "bad api key"}, url=url)

    monkeypatch.setattr(httpx, "post", fake_post)
    provider = OpenAICompatibleProvider()
    try:
        provider._request_message([{"role": "user", "content": "hi"}])
        assert False, "Expected HTTPStatusError"
    except httpx.HTTPStatusError as exc:
        assert exc.response.status_code == 401
    assert called_urls == ["http://primary.local/v1/chat/completions"]


def test_org_daily_token_budget_enforced_with_tenant_isolation(client, monkeypatch):
    ctx = _seed_two_orgs()
    monkeypatch.setattr(settings, "daily_token_budget_per_org", 1000)

    # Seed 1050 tokens consumed today for org-budget-a
    with SessionLocal() as db:
        db.add(
            m.KnowledgeMessage(
                organization_id="org-budget-a",
                session_id=ctx["sess_a"],
                user_id=ctx["admin_a"],
                role="assistant",
                content="已消耗历史回答",
                prompt_tokens=600,
                completion_tokens=450,
                total_tokens=1050,
            )
        )
        db.commit()

    # 1) Org A LLM knowledge query (sync & stream) blocked with 429
    q_sync = client.post(
        "/api/v1/knowledge/query",
        headers=ctx["headers_a"],
        json={"query": "防水规范是什么", "generate_answer": True},
    )
    assert q_sync.status_code == 429
    assert "Token 预算已用尽" in q_sync.json()["detail"]

    q_stream = client.post(
        "/api/v1/knowledge/query/stream",
        headers=ctx["headers_a"],
        json={"query": "防水规范是什么", "generate_answer": True},
    )
    assert q_stream.status_code == 429

    # 2) Org A retrieval-only query (generate_answer=False) still succeeds
    q_retrieve_only = client.post(
        "/api/v1/knowledge/query",
        headers=ctx["headers_a"],
        json={"query": "防水规范是什么", "generate_answer": False},
    )
    assert q_retrieve_only.status_code == 200

    # 3) Org A intake analysis blocked with 429
    intake_a = client.post(
        "/api/v1/intakes",
        headers=ctx["headers_a"],
        json={"customer_name": "预算超限测试", "text": "89平厨房翻新预算18万", "processing_consent": True},
    ).json()
    ana_a = client.post(f"/api/v1/intakes/{intake_a['id']}/analyze", headers=ctx["headers_a"])
    assert ana_a.status_code == 429

    # 4) Tenant isolation: Org B is NOT affected
    intake_b = client.post(
        "/api/v1/intakes",
        headers=ctx["headers_b"],
        json={"customer_name": "正常组织测试", "text": "110平现代简约预算30万", "processing_consent": True},
    ).json()
    ana_b = client.post(f"/api/v1/intakes/{intake_b['id']}/analyze", headers=ctx["headers_b"])
    assert ana_b.status_code == 200

    # 5) Observability surfaces limit & today usage, and audit recorded token_budget_exceeded
    obs_a = client.get("/api/v1/observability/summary", headers=ctx["headers_a"]).json()
    assert obs_a["daily_token_budget_limit"] == 1000
    assert obs_a["today_tokens_used"] == 1050

    audits = client.get("/api/v1/audit-events", headers=ctx["headers_a"]).json()
    assert any(ev["action"] == "token_budget_exceeded" for ev in audits)


def _dumps(obj: dict) -> str:
    return json.dumps(obj, ensure_ascii=False)
