import json
import os
import tempfile
import time
from typing import Any, Iterator

# Tests never open or modify the development database.
_temp = tempfile.TemporaryDirectory(prefix="renoflow-tests-")
os.environ.update(
    DATABASE_URL=f"sqlite:///{_temp.name}/test.db",
    UPLOAD_DIR=f"{_temp.name}/uploads",
    AI_PROVIDER="openai",
    AI_BASE_URL="http://test-llm.local/v1",
    AI_MODEL="test-fake-model",
    AI_FALLBACK_BASE_URL="",
    AI_FALLBACK_API_KEY="",
    AI_FALLBACK_MODEL="",
    AI_IMAGE_BASE_URL="",
    AI_IMAGE_API_KEY="",
    AI_IMAGE_MODEL="",
    AI_IMAGE_SIZE="1536x1024",
    AI_IMAGE_EDIT_MODE="auto",
    AI_ASR_BASE_URL="",
    AI_ASR_API_KEY="",
    AI_ASR_MODEL="large-v3-turbo",
    AI_ASR_TIMEOUT="45",
    AI_RERANK_URL="",
    AI_RERANK_API_KEY="",
    AI_RERANK_MODEL="",
    AI_FAST_MODEL="",
    AI_SEMANTIC_GUARDRAIL="false",
    DAILY_TOKEN_BUDGET_PER_ORG="0",
    AI_EMBEDDING_PROVIDER="hash",
    AI_REASONING_EFFORT="",
    DEMO_MODE="false",
    BOOTSTRAP_ADMIN_LOGIN="",
    BOOTSTRAP_ADMIN_PASSWORD="",
    APP_ENV="development",
    SECRET_KEY="test-only-key-with-at-least-32-bytes",
)

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import Base, engine
from app.main import _demo_rate_buckets, app
from app.services.agent import (
    CallMetrics,
    OpenAICompatibleProvider,
    extract_project_facts,
    get_provider,
)
from app.services.tools import ToolExecutor

_REAL_HTTPX_POST = httpx.post
_REAL_HTTPX_STREAM = httpx.stream


class FakeLLMProvider:
    """Test-only deterministic LLM double kept strictly outside production app code."""

    last_metrics: CallMetrics | None = None

    def _run_test_tools(self, text: str, result: Any, tool_executor: ToolExecutor | None) -> None:
        if tool_executor is None or not settings.ai_enable_tools or not isinstance(result, dict):
            return
        for kw in ("防水", "岩板", "定制柜", "水电", "瓷砖", "吊顶", "木门"):
            if kw in text:
                tool_executor.execute("lookup_renovation_standard", {"topic": kw})
                break
        for idx, change in enumerate(result.get("changes") or []):
            title = change.get("title")
            if title:
                tool_executor.execute("propose_approval_action", {
                    "action_type": "change_request",
                    "idempotency_key": f"test-change-{idx}",
                    "title": title,
                    "description": change.get("description") or title,
                    "impact": change.get("impact") or "费用和工期影响待人工核对",
                })

    def analyze(self, text: str, images: list[dict], tool_executor: ToolExecutor | None = None) -> Any:
        if images and not settings.ai_vision:
            raise ValueError("图片分析需要启用 AI_VISION 并配置视觉模型")
        started = time.perf_counter()
        result = extract_project_facts(text)
        self._run_test_tools(text, result, tool_executor)
        trace = list(tool_executor.trace) if tool_executor else []
        self.last_metrics = CallMetrics(
            provider=settings.ai_provider,
            model=settings.ai_model,
            latency_ms=round((time.perf_counter() - started) * 1000),
            attempts=1,
            tool_rounds=1 if trace else 0,
            tool_calls=trace,
        )
        return result

    def analyze_stream(self, text: str, images: list[dict], tool_executor: ToolExecutor | None = None) -> Iterator[Any]:
        started = time.perf_counter()
        if type(self).analyze is FakeLLMProvider.analyze:
            result = self.analyze(text, images, tool_executor=tool_executor)
        else:
            result = self.analyze(text, images)
        trace = list(tool_executor.trace) if tool_executor else []
        for entry in trace:
            yield ("tool_call", entry)
        raw = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
        for idx in range(0, len(raw), 64):
            yield ("delta", raw[idx:idx + 64])
        self.last_metrics = CallMetrics(
            provider=settings.ai_provider,
            model=settings.ai_model,
            latency_ms=round((time.perf_counter() - started) * 1000),
            attempts=1,
            streamed=True,
            tool_rounds=1 if trace else 0,
            tool_calls=trace,
        )

    def marketing(self, context: str, draft_type: str) -> Any:
        labels = {"moments": "装修需求与方案灵感", "case_study": "项目方案记录", "follow_up": "装修需求跟进"}
        prefix = "您好，以下是已核对的需求，期待一起确认下一步：" if draft_type == "follow_up" else "从已经确认的需求出发，记录空间规划的思路："
        return {
            "title": labels[draft_type],
            "body": prefix + "\n\n" + context + "\n\n具体方案、费用及工期以双方最终确认为准。",
            "tags": ["家装", "空间规划"],
        }

    def repair(self, raw: Any, error: str, schema: dict) -> Any:
        self.last_metrics = CallMetrics(
            provider=settings.ai_provider,
            model=settings.ai_model,
            latency_ms=0,
            attempts=1,
            repaired=True,
        )
        return raw


def _default_test_provider():
    # Automatically exercise real OpenAICompatibleProvider whenever a test monkeypatches httpx.
    if httpx.post is not _REAL_HTTPX_POST or httpx.stream is not _REAL_HTTPX_STREAM:
        return OpenAICompatibleProvider()
    return FakeLLMProvider()


@pytest.fixture
def client():
    Base.metadata.drop_all(engine)
    _demo_rate_buckets.clear()
    app.dependency_overrides[get_provider] = _default_test_provider
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    _demo_rate_buckets.clear()
