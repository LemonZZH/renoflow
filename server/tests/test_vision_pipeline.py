"""Unit and integration tests for AI_VISION preprocessing, multimodal OpenAI protocol, and guardrails."""
from __future__ import annotations

import base64
from io import BytesIO
import json
from pathlib import Path

import httpx
from PIL import Image, ImageDraw
import pytest

from app import models as m
from app.config import settings
from app.db import SessionLocal
from app.security import create_token
from app.services.parsers import prepare_image_for_vision
from app.tracing import classify_error

P = "/api/v1"


def _login(client, role: str = "customer", name: str = "视觉测试用户") -> dict[str, str]:
    with SessionLocal() as db:
        user = m.User(organization_id="default", name=name, role=role)
        db.add(user)
        db.commit()
        db.refresh(user)
        token = create_token(user)
    return {"Authorization": "Bearer " + token}


def _make_png_bytes(width: int = 320, height: int = 200, *, noisy: bool = False, rgba: bool = False) -> bytes:
    mode = "RGBA" if rgba else "RGB"
    img = Image.new(mode, (width, height), (245, 245, 240, 255) if rgba else (245, 245, 240))
    if noisy:
        # Deterministic pseudo-random checkerboard/stripes so PNG is large and requires real compression
        px = img.load()
        for y in range(0, height, 2):
            for x in range(0, width, 2):
                val = ((x * 37 + y * 91) ^ (x * y)) & 255
                color = (val, (val * 3) & 255, (val * 7) & 255, 255) if rgba else (val, (val * 3) & 255, (val * 7) & 255)
                px[x, y] = color
    else:
        draw = ImageDraw.Draw(img)
        draw.rectangle([10, 10, width - 10, height - 10], outline=(180, 40, 40), width=3)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_prepare_image_for_vision_downscales_compresses_and_handles_fast_path(tmp_path: Path):
    # Oversized noisy RGBA PNG gets downscaled, flattened to RGB JPEG, and compressed under max_bytes
    big_path = tmp_path / "oversized_quote.png"
    big_bytes = _make_png_bytes(2400, 1800, noisy=True, rgba=True)
    big_path.write_bytes(big_bytes)

    data_url, mime, stats = prepare_image_for_vision(big_path, max_edge=1024, max_bytes=180_000, jpeg_quality=80)
    assert mime == "image/jpeg"
    assert data_url.startswith("data:image/jpeg;base64,")
    assert stats["compressed"] is True
    assert max(stats["sent_dimensions"]) <= 1024
    assert stats["sent_bytes"] <= 180_000
    assert stats["sent_bytes"] < stats["orig_bytes"]

    # Decoded base64 is a valid JPEG image
    raw_out = base64.b64decode(data_url.split(",", 1)[1])
    with Image.open(BytesIO(raw_out)) as check_img:
        assert check_img.format == "JPEG"
        assert max(check_img.size) <= 1024

    # Small valid PNG takes fast path without re-encoding
    small_path = tmp_path / "small.png"
    small_path.write_bytes(_make_png_bytes(320, 200))
    s_url, s_mime, s_stats = prepare_image_for_vision(small_path, max_edge=1280, max_bytes=450_000)
    assert s_mime == "image/png"
    assert s_url.startswith("data:image/png;base64,")
    assert s_stats["compressed"] is False

    # Empty or corrupt files raise cleanly
    bad_path = tmp_path / "corrupt.png"
    bad_path.write_bytes(b"not-a-valid-image")
    with pytest.raises(Exception):
        prepare_image_for_vision(bad_path)


def test_vision_enabled_multimodal_payload_truncation_and_confidence_guard(client, monkeypatch):
    c = _login(client, "customer", "多图业主")
    monkeypatch.setattr(settings, "ai_vision", True)
    monkeypatch.setattr(settings, "ai_vision_max_images", 3)
    monkeypatch.setattr(settings, "ai_vision_max_edge", 800)
    monkeypatch.setattr(settings, "ai_vision_max_bytes", 160_000)
    monkeypatch.setattr(settings, "ai_enable_tools", False)

    asset_ids = []
    for i in range(5):
        raw = _make_png_bytes(1600, 1200, noisy=(i == 0))
        r_up = client.post(
            P + "/assets",
            headers=c,
            data={"processing_consent": "true"},
            files={"file": (f"quote-{i + 1}.png", raw, "image/png")},
        )
        assert r_up.status_code == 201, r_up.text
        assert "视觉模型" in (r_up.json()["parse_note"] or "")
        asset_ids.append(r_up.json()["id"])

    intake = client.post(
        P + "/intakes",
        headers=c,
        json={
            "customer_name": "周先生",
            "text": "请审核这几张95平米现代简约风装修报价单图片，预算18万元。",
            "asset_ids": asset_ids,
            "processing_consent": True,
        },
    ).json()

    captured_payloads = []

    def fake_vlm_post(url, **kwargs):
        captured_payloads.append(kwargs["json"])
        result = {
            "summary": "识别到报价单图片中缺少垃圾清运与成品保护费，水电按实结算存在增项风险。",
            "lead_profile": {"area": "95平米", "budget": "18万元", "style": "现代简约"},
            "requirements": ["全屋95平米现代简约装修", "核对报价单漏项"],
            "decisions": [],
            "tasks": [{"title": "补充报价单垃圾清运与成品保护明细", "owner_role": "设计师", "due_date": None}],
            "risks": [{"description": "报价单缺失垃圾清运与上楼搬运费，存在后期增项风险", "severity": "high"}],
            "questions": ["请核对水电改造是否按闭口包干计价？"],
            "changes": [],
            "confidence": 0.92,
            "requires_human_review": True,
        }
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": json.dumps(result, ensure_ascii=False)}}],
                "usage": {"prompt_tokens": 620, "completion_tokens": 180, "total_tokens": 800},
            },
        )

    monkeypatch.setattr("app.services.agent.httpx.post", fake_vlm_post)

    run = client.post(f"{P}/intakes/{intake['id']}/analyze", headers=c)
    assert run.status_code == 200, run.text
    data = run.json()
    assert data["status"] == "completed"
    assert len(captured_payloads) == 1

    user_content = captured_payloads[0]["messages"][1]["content"]
    assert isinstance(user_content, list)
    assert user_content[0]["type"] == "text"
    img_parts = [p for p in user_content if p.get("type") == "image_url"]
    assert len(img_parts) == 3
    for part in img_parts:
        assert part["image_url"]["url"].startswith("data:image/")

    vision_meta = data["meta_json"]["vision"]
    assert vision_meta["enabled"] is True
    assert vision_meta["total_image_assets"] == 5
    assert vision_meta["attached_count"] == 3
    assert vision_meta["truncated_count"] == 2
    assert vision_meta["items"][0]["compressed"] is True
    assert max(vision_meta["items"][0]["sent_dimensions"]) <= 800

    # Truncation notice is surfaced transparently and confidence is capped <= 0.7
    assert any("超出视觉单次上限" in q for q in data["result_json"]["questions"])
    assert data["result_json"]["confidence"] <= 0.7


def test_vision_disabled_honest_degradation_image_only_and_mixed(client, monkeypatch):
    c = _login(client, "customer", "关闭视觉业主")
    monkeypatch.setattr(settings, "ai_vision", False)

    # 1) Image-only intake with AI_VISION=False -> explicit needs_review with vision_disabled
    r_up1 = client.post(
        P + "/assets",
        headers=c,
        data={"processing_consent": "true"},
        files={"file": ("only-photo.png", _make_png_bytes(300, 200), "image/png")},
    )
    assert r_up1.status_code == 201
    intake_img_only = client.post(
        P + "/intakes",
        headers=c,
        json={"customer_name": "仅图客户", "text": "", "asset_ids": [r_up1.json()["id"]], "processing_consent": True},
    ).json()
    run1 = client.post(f"{P}/intakes/{intake_img_only['id']}/analyze", headers=c).json()
    assert run1["status"] == "needs_review"
    assert run1["meta_json"]["error_category"] == "vision_disabled"
    assert "AI_VISION" in (run1["error"] or "")

    # 2) Mixed text + image intake with AI_VISION=False -> completes on text with honest skip notice
    r_up2 = client.post(
        P + "/assets",
        headers=c,
        data={"processing_consent": "true"},
        files={"file": ("with-text.png", _make_png_bytes(300, 200), "image/png")},
    )
    assert r_up2.status_code == 201
    intake_mixed = client.post(
        P + "/intakes",
        headers=c,
        json={
            "customer_name": "图文客户",
            "text": "100平米三居室，现代简约风格，预算22万元，附图为现场照片。",
            "asset_ids": [r_up2.json()["id"]],
            "processing_consent": True,
        },
    ).json()
    run2 = client.post(f"{P}/intakes/{intake_mixed['id']}/analyze", headers=c).json()
    assert run2["status"] == "completed"
    assert run2["meta_json"]["vision"]["skipped_count"] == 1
    assert any("未启用 AI_VISION" in q for q in run2["result_json"]["questions"])
    assert run2["result_json"]["confidence"] <= 0.7


def test_vision_corrupted_disk_file_and_upstream_unsupported_error(client, monkeypatch):
    c = _login(client, "customer", "损坏图测试")
    monkeypatch.setattr(settings, "ai_vision", True)
    monkeypatch.setattr(settings, "ai_enable_tools", False)

    # Upload 2 valid PNGs, then corrupt one on disk to simulate storage corruption
    up_ok = client.post(
        P + "/assets", headers=c, data={"processing_consent": "true"},
        files={"file": ("ok.png", _make_png_bytes(240, 180), "image/png")},
    ).json()
    up_bad = client.post(
        P + "/assets", headers=c, data={"processing_consent": "true"},
        files={"file": ("broken.png", _make_png_bytes(240, 180), "image/png")},
    ).json()
    with SessionLocal() as db:
        bad_row = db.get(m.Asset, up_bad["id"])
        Path(bad_row.path).write_bytes(b"corrupted-binary")

    # 1) Partial corruption: valid image still sent, corrupted image reported honestly
    def fake_ok_vlm(url, **kwargs):
        result = {
            "summary": "已识别有效图片中的现场信息。",
            "lead_profile": {},
            "requirements": ["核查现场施工情况"],
            "decisions": [],
            "tasks": [{"title": "核查损坏附件原图", "owner_role": "项目经理", "due_date": None}],
            "risks": [],
            "questions": [],
            "changes": [],
            "confidence": 0.65,
            "requires_human_review": True,
        }
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": json.dumps(result, ensure_ascii=False)}}]},
        )

    monkeypatch.setattr("app.services.agent.httpx.post", fake_ok_vlm)
    intake_partial = client.post(
        P + "/intakes", headers=c,
        json={"customer_name": "部分损坏", "text": "", "asset_ids": [up_ok["id"], up_bad["id"]], "processing_consent": True},
    ).json()
    r_partial = client.post(f"{P}/intakes/{intake_partial['id']}/analyze", headers=c).json()
    assert r_partial["status"] == "completed"
    assert r_partial["meta_json"]["vision"]["attached_count"] == 1
    assert r_partial["meta_json"]["vision"]["corrupted_count"] == 1
    assert any("损坏" in q for q in r_partial["result_json"]["questions"])

    # 2) Upstream returns 400 vision unsupported -> classified as vision_unsupported
    up_ok2 = client.post(
        P + "/assets", headers=c, data={"processing_consent": "true"},
        files={"file": ("ok2.png", _make_png_bytes(240, 180), "image/png")},
    ).json()
    intake_unsup = client.post(
        P + "/intakes", headers=c,
        json={"customer_name": "非视觉模型", "text": "", "asset_ids": [up_ok2["id"]], "processing_consent": True},
    ).json()

    def fake_unsup_vlm(url, **kwargs):
        req = httpx.Request("POST", url)
        return httpx.Response(400, request=req, json={"error": {"message": "Model does not support image_url input"}})

    monkeypatch.setattr("app.services.agent.httpx.post", fake_unsup_vlm)
    r_unsup = client.post(f"{P}/intakes/{intake_unsup['id']}/analyze", headers=c).json()
    assert r_unsup["status"] == "needs_review"
    assert r_unsup["meta_json"]["error_category"] == "vision_unsupported"
    assert "不支持图片输入" in (r_unsup["error"] or "")

    # Direct classify_error check for 413 payload_too_large
    err_413 = httpx.HTTPStatusError(
        "413", request=httpx.Request("POST", "http://x"), response=httpx.Response(413, request=httpx.Request("POST", "http://x"))
    )
    assert classify_error(err_413) == "payload_too_large"


def test_analysis_result_strips_null_lead_profile_and_repair_uses_compact_schema(monkeypatch):
    from app.schemas import AnalysisResult
    from app.services.agent import OpenAICompatibleProvider

    # LLMs obeying "未知值使用 null 或留空" produce null values inside lead_profile;
    # validator cleans them cleanly without requiring a repair round-trip.
    parsed = AnalysisResult.model_validate({
        "summary": "水电隐患巡检摘要",
        "lead_profile": {"area": 85, "budget": None, "style": "  "},
        "requirements": ["整改强弱电间距"],
        "decisions": [],
        "tasks": [],
        "risks": [],
        "questions": [],
        "changes": [],
        "confidence": 0.6,
        "requires_human_review": True,
    })
    assert parsed.lead_profile == {"area": "85"}

    # repair() compacts schema and strips Pydantic doc URLs so small-context local models don't overflow
    captured = []

    def fake_post(url, **kwargs):
        captured.append(kwargs["json"])
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": "{}"}}]},
        )

    monkeypatch.setattr("app.services.agent.httpx.post", fake_post)
    provider = OpenAICompatibleProvider()
    provider.repair(
        "{bad}",
        "1 validation error\nFor further information visit https://errors.pydantic.dev/2.10/v/missing",
        AnalysisResult.model_json_schema(),
    )
    sys_msg = captured[0]["messages"][0]["content"]
    user_msg = captured[0]["messages"][1]["content"]
    assert '"title": "AnalysisResult"' not in sys_msg
    assert '"anyOf"' not in sys_msg
    assert "errors.pydantic.dev" not in user_msg
