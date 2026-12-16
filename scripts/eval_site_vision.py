#!/usr/bin/env python3
"""Live Multimodal VLM Site Inspection QA & 3D Spatial Twin Auto-Sync Evaluation.

Runs the full RenoFlow FastAPI site inspection workflow end-to-end against a live
OpenAI-compatible Vision-Language Model (e.g. Windows LM Studio `qwen2.5-vl-7b-instruct`):
  1. Isolated temporary SQLite DB + upload directory (never touches dev DB)
  2. Real `POST /api/v1/assets` photo upload with `processing_consent=true`
  3. Real `POST /api/v1/projects/{id}/inspections` (`run_ai_vision=True`,
     `publish_to_customer=True`, `sync_spatial_plan=True`)
  4. Real `GET /api/v1/projects/{id}/spatial-plan` BEFORE / AFTER diff verification
     (progress_pct, auto-pinned 3D risk markers, concealed_systems sync)
  5. Real customer visibility verification (`GET /api/v1/projects/{id}/inspections`
     and `GET /api/v1/assets/{asset_id}/download` -> HTTP 200 for owning customer,
     HTTP 404 for unrelated customer)
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = REPO_ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

API_PREFIX = "/api/v1"


@dataclass(frozen=True)
class InspectionCase:
    case_id: str
    filename: str
    room_id: str
    room_label: str
    declared_phase: str
    notes: str
    focus_description: str


DEFAULT_CASES: tuple[InspectionCase, ...] = (
    InspectionCase(
        case_id="insp-01-mep-conduits",
        filename="01-mep-conduits.jpg",
        room_id="living-dining",
        room_label="客厅/餐厅",
        declared_phase="mep",
        notes="客厅水电开槽布管日常巡检打卡，请核查现场布管规范与隐蔽工程安全隐患。",
        focus_description="水电隐蔽工程布管：红蓝强弱电线管与白色给水管同槽紧贴、交叉处无锡箔屏蔽、86底盒敞口无保护盖",
    ),
    InspectionCase(
        case_id="insp-02-bathroom-waterproof",
        filename="02-bathroom-waterproof.jpg",
        room_id="bathroom-master",
        room_label="主卫",
        declared_phase="waterproof",
        notes="主卫防水涂刷完成并开始蓄水闭水试验，请核对涂刷高度、蓄水状态、给水点位及门口止水部位。",
        focus_description="卫浴防水与闭水试验：淋浴区约1.8m蓝绿色防水涂膜、地面蓄水、左热右冷花洒出水口、门口砖砌止水墩",
    ),
    InspectionCase(
        case_id="insp-03-kitchen-tiling-gas",
        filename="03-kitchen-tiling-gas.jpg",
        room_id="kitchen",
        room_label="厨房",
        declared_phase="carpentry",
        notes="厨房墙砖铺贴阶段巡检打卡，请核对铺贴进度、找平收口、燃气管道明装红线及水电点位。",
        focus_description="厨房贴砖与燃气明装：大板墙砖找平卡扣施工中、墙角黄色天然气立管及阀门全程明装、左热右冷给水口与86底盒",
    ),
)


def _room_snapshot(plan: dict[str, Any], room_id: str) -> dict[str, Any]:
    room = next((r for r in plan.get("rooms", []) if r.get("id") == room_id), None)
    if room is None:
        raise KeyError(f"Room {room_id!r} not found in spatial plan")
    return {
        "id": room["id"],
        "name": room["name"],
        "phase": room["phase"],
        "progress_pct": room["progress_pct"],
        "pins": [dict(p) for p in room.get("pins", [])],
        "concealed_systems": [dict(cs) for cs in room.get("concealed_systems", [])],
    }


def _compute_spatial_delta(
    plan_before: dict[str, Any],
    plan_after: dict[str, Any],
    room_id: str,
) -> dict[str, Any]:
    before = _room_snapshot(plan_before, room_id)
    after = _room_snapshot(plan_after, room_id)

    before_pin_ids = {p["id"] for p in before["pins"]}
    added_pins = [p for p in after["pins"] if p["id"] not in before_pin_ids]

    before_cs_by_id = {cs["id"]: cs for cs in before["concealed_systems"]}
    concealed_changes: list[dict[str, Any]] = []
    for cs in after["concealed_systems"]:
        prev = before_cs_by_id.get(cs["id"], {})
        if (
            prev.get("status") != cs.get("status")
            or prev.get("checkpoint_note") != cs.get("checkpoint_note")
        ):
            concealed_changes.append(
                {
                    "id": cs["id"],
                    "system_type": cs.get("system_type"),
                    "label": cs.get("label"),
                    "status_before": prev.get("status"),
                    "status_after": cs.get("status"),
                    "checkpoint_note_before": prev.get("checkpoint_note"),
                    "checkpoint_note_after": cs.get("checkpoint_note"),
                }
            )

    return {
        "plan_source_before": plan_before.get("source"),
        "plan_source_after": plan_after.get("source"),
        "room_id": room_id,
        "room_name": after["name"],
        "phase_before": before["phase"],
        "phase_after": after["phase"],
        "progress_before": before["progress_pct"],
        "progress_after": after["progress_pct"],
        "progress_delta": after["progress_pct"] - before["progress_pct"],
        "pins_count_before": len(before["pins"]),
        "pins_count_after": len(after["pins"]),
        "added_pins": added_pins,
        "concealed_changes": concealed_changes,
        "summary_before": plan_before.get("summary", {}),
        "summary_after": plan_after.get("summary", {}),
    }


def _seed_eval_entities() -> dict[str, Any]:
    from app import models as m
    from app.db import SessionLocal
    from app.security import create_token

    with SessionLocal() as db:
        org_id = "org-site-vision-eval"
        if not db.get(m.Organization, org_id):
            db.add(m.Organization(id=org_id, name="RenoFlow 视觉巡检实测工作室"))
            db.flush()

        staff = m.User(organization_id=org_id, name="周监理", role="project_manager")
        customer = m.User(organization_id=org_id, name="陈业主", role="customer")
        other_customer = m.User(organization_id=org_id, name="无关业主", role="customer")
        db.add_all([staff, customer, other_customer])
        db.flush()

        lead = m.Lead(
            organization_id=org_id,
            customer_user_id=customer.id,
            customer_name="陈业主",
            status="converted",
            profile_json={"area": "112平米", "budget": "28万", "style": "现代原木奶油风"},
        )
        db.add(lead)
        db.flush()

        project = m.Project(
            organization_id=org_id,
            lead_id=lead.id,
            name="云栖府 112㎡ 全屋施工巡检实测",
            address="云栖府 3 栋 1201",
            status="construction",
            service_tier="vip_patrol",
        )
        db.add(project)
        db.commit()

        return {
            "organization_id": org_id,
            "project_id": project.id,
            "staff_id": staff.id,
            "customer_id": customer.id,
            "staff_headers": {"Authorization": f"Bearer {create_token(staff)}"},
            "customer_headers": {"Authorization": f"Bearer {create_token(customer)}"},
            "other_customer_headers": {"Authorization": f"Bearer {create_token(other_customer)}"},
        }


def run_eval(args: argparse.Namespace) -> dict[str, Any]:
    photos_dir = Path(args.photos_dir).resolve()
    missing = [c.filename for c in DEFAULT_CASES if not (photos_dir / c.filename).is_file()]
    if missing:
        raise FileNotFoundError(
            f"Missing inspection photos in {photos_dir}: {', '.join(missing)}"
        )

    with tempfile.TemporaryDirectory(prefix="renoflow-site-vision-eval-") as tmpdir:
        os.environ.update(
            {
                "DATABASE_URL": f"sqlite:///{tmpdir}/eval.db",
                "UPLOAD_DIR": f"{tmpdir}/uploads",
                "APP_ENV": "development",
                "SECRET_KEY": "eval-site-vision-local-only-secret-key-32bytes",
                "DEMO_MODE": "false",
                "AI_PROVIDER": "openai",
                "AI_BASE_URL": args.ai_base_url,
                "AI_API_KEY": args.ai_api_key,
                "AI_MODEL": args.ai_model,
                "AI_VISION": "true",
                "AI_VISION_MAX_EDGE": str(args.max_edge),
                "AI_VISION_MAX_BYTES": str(args.max_bytes),
                "AI_MAX_TOKENS": str(args.max_tokens),
                "AI_TIMEOUT": str(args.timeout),
                "AI_FALLBACK_BASE_URL": "",
                "AI_FALLBACK_API_KEY": "",
                "AI_FALLBACK_MODEL": "",
                "AI_REASONING_EFFORT": args.reasoning_effort,
                "AI_EMBEDDING_PROVIDER": "hash",
                "BOOTSTRAP_ADMIN_LOGIN": "",
                "BOOTSTRAP_ADMIN_PASSWORD": "",
            }
        )

        from fastapi.testclient import TestClient

        from app import schemas as s
        from app.config import settings
        from app.deps import get_provider
        from app.main import app
        from app.services.agent import OpenAICompatibleProvider
        from app.services.parsers import prepare_image_for_vision

        # Explicitly apply settings so nothing from local .env overrides the eval config.
        settings.ai_provider = "openai"
        settings.ai_base_url = args.ai_base_url
        settings.ai_api_key = args.ai_api_key
        settings.ai_model = args.ai_model
        settings.ai_vision = True
        settings.ai_vision_max_edge = args.max_edge
        settings.ai_vision_max_bytes = args.max_bytes
        settings.ai_max_tokens = args.max_tokens
        settings.ai_timeout = args.timeout
        settings.ai_fallback_base_url = ""
        settings.ai_fallback_api_key = ""
        settings.ai_fallback_model = ""
        settings.ai_reasoning_effort = args.reasoning_effort
        settings.demo_mode = False

        # Share one real OpenAICompatibleProvider instance (with pure read-only response
        # capture) so we can log exact CallMetrics and raw VLM output on fallback diagnostics.
        class _ObservingProvider(OpenAICompatibleProvider):
            last_raw_content: str = ""

            def _request_message(self, messages, **kwargs):
                msg, metrics = super()._request_message(messages, **kwargs)
                self.last_raw_content = str(msg.get("content") or "")
                return msg, metrics

        real_provider = _ObservingProvider()
        app.dependency_overrides[get_provider] = lambda: real_provider

        records: list[dict[str, Any]] = []
        try:
            with TestClient(app) as client:
                ctx = _seed_eval_entities()
                project_id = ctx["project_id"]

                # Confirm default 6-room spatial plan exists
                init_plan_resp = client.get(
                    f"{API_PREFIX}/projects/{project_id}/spatial-plan",
                    headers=ctx["staff_headers"],
                )
                assert init_plan_resp.status_code == 200, init_plan_resp.text
                init_plan = init_plan_resp.json()
                assert len(init_plan["rooms"]) == 6, f"Expected 6 default rooms, got {len(init_plan['rooms'])}"

                for idx, case in enumerate(DEFAULT_CASES, 1):
                    photo_path = photos_dir / case.filename
                    raw_bytes = photo_path.read_bytes()

                    # Measure exact image compression stats matching vision_inspector.py
                    _, _, img_stats = prepare_image_for_vision(
                        photo_path,
                        max_edge=settings.ai_vision_max_edge,
                        max_bytes=settings.ai_vision_max_bytes,
                        jpeg_quality=settings.ai_vision_jpeg_quality,
                    )

                    # 1. Snapshot spatial plan BEFORE inspection
                    plan_before_resp = client.get(
                        f"{API_PREFIX}/projects/{project_id}/spatial-plan",
                        headers=ctx["staff_headers"],
                    )
                    assert plan_before_resp.status_code == 200, plan_before_resp.text
                    plan_before = plan_before_resp.json()

                    # 2. Upload photo via real POST /api/v1/assets
                    t_upload = time.perf_counter()
                    up_resp = client.post(
                        f"{API_PREFIX}/assets",
                        headers=ctx["staff_headers"],
                        data={"processing_consent": "true"},
                        files={"file": (case.filename, raw_bytes, "image/jpeg")},
                    )
                    upload_ms = round((time.perf_counter() - t_upload) * 1000)
                    assert up_resp.status_code == 201, f"Asset upload failed: {up_resp.status_code} {up_resp.text}"
                    asset_payload = up_resp.json()
                    asset_id = asset_payload["id"]

                    # 3. Call real POST /api/v1/projects/{id}/inspections
                    real_provider.last_metrics = None
                    real_provider.last_raw_content = ""
                    t_insp = time.perf_counter()
                    insp_resp = client.post(
                        f"{API_PREFIX}/projects/{project_id}/inspections",
                        headers=ctx["staff_headers"],
                        json={
                            "room_id": case.room_id,
                            "phase": case.declared_phase,
                            "asset_id": asset_id,
                            "notes": case.notes,
                            "run_ai_vision": True,
                            "publish_to_customer": True,
                            "sync_spatial_plan": True,
                        },
                    )
                    e2e_latency_ms = round((time.perf_counter() - t_insp) * 1000)
                    assert insp_resp.status_code == 201, f"Inspection failed: {insp_resp.status_code} {insp_resp.text}"
                    inspection = insp_resp.json()

                    ai_raw = inspection.get("ai_vision_json") or {}
                    validated_ai = s.SiteInspectionAIResult.model_validate(ai_raw)
                    provider_metrics = (
                        real_provider.last_metrics.to_dict()
                        if real_provider.last_metrics is not None
                        else {}
                    )
                    raw_vlm_diagnostic: dict[str, Any] = {}
                    if validated_ai.ai_mode != "vision_vlm" and real_provider.last_raw_content:
                        from app.services.vision_inspector import _extract_json_payload

                        raw_vlm_diagnostic["raw_content"] = real_provider.last_raw_content[:2000]
                        try:
                            parsed_raw = _extract_json_payload(real_provider.last_raw_content)
                            parsed_raw["ai_mode"] = "vision_vlm"
                            s.SiteInspectionAIResult.model_validate(parsed_raw)
                        except Exception as diag_exc:
                            raw_vlm_diagnostic["parse_or_validation_error"] = f"{type(diag_exc).__name__}: {diag_exc}"

                    # 4. Snapshot spatial plan AFTER inspection
                    plan_after_resp = client.get(
                        f"{API_PREFIX}/projects/{project_id}/spatial-plan",
                        headers=ctx["staff_headers"],
                    )
                    assert plan_after_resp.status_code == 200, plan_after_resp.text
                    plan_after = plan_after_resp.json()
                    spatial_delta = _compute_spatial_delta(plan_before, plan_after, case.room_id)

                    # 5. Verify customer visibility & cross-customer isolation
                    cust_list_resp = client.get(
                        f"{API_PREFIX}/projects/{project_id}/inspections",
                        headers=ctx["customer_headers"],
                    )
                    cust_list_ids = [item["id"] for item in cust_list_resp.json()] if cust_list_resp.status_code == 200 else []
                    cust_asset_resp = client.get(
                        f"{API_PREFIX}/assets/{asset_id}/download",
                        headers=ctx["customer_headers"],
                    )
                    other_list_resp = client.get(
                        f"{API_PREFIX}/projects/{project_id}/inspections",
                        headers=ctx["other_customer_headers"],
                    )
                    other_asset_resp = client.get(
                        f"{API_PREFIX}/assets/{asset_id}/download",
                        headers=ctx["other_customer_headers"],
                    )

                    customer_visibility = {
                        "owner_inspections_status": cust_list_resp.status_code,
                        "owner_sees_inspection": inspection["id"] in cust_list_ids,
                        "owner_asset_download_status": cust_asset_resp.status_code,
                        "owner_asset_download_bytes": len(cust_asset_resp.content),
                        "owner_asset_content_type": cust_asset_resp.headers.get("content-type", ""),
                        "other_customer_inspections_status": other_list_resp.status_code,
                        "other_customer_asset_status": other_asset_resp.status_code,
                    }

                    passed = bool(
                        validated_ai.ai_mode == "vision_vlm"
                        and customer_visibility["owner_inspections_status"] == 200
                        and customer_visibility["owner_sees_inspection"]
                        and customer_visibility["owner_asset_download_status"] == 200
                        and customer_visibility["owner_asset_download_bytes"] == len(raw_bytes)
                        and customer_visibility["other_customer_inspections_status"] == 404
                        and customer_visibility["other_customer_asset_status"] == 404
                    )

                    record = {
                        "case_id": case.case_id,
                        "filename": case.filename,
                        "room_id": case.room_id,
                        "room_name": inspection["room_name"],
                        "declared_phase": case.declared_phase,
                        "notes": case.notes,
                        "focus_description": case.focus_description,
                        "asset_id": asset_id,
                        "inspection_id": inspection["id"],
                        "upload_ms": upload_ms,
                        "e2e_latency_ms": e2e_latency_ms,
                        "provider_metrics": provider_metrics,
                        "image_stats": {
                            **img_stats,
                            "orig_kb": round(img_stats["orig_bytes"] / 1024, 1),
                            "sent_kb": round(img_stats["sent_bytes"] / 1024, 1),
                            "compression_ratio": round(
                                img_stats["sent_bytes"] / max(1, img_stats["orig_bytes"]), 3
                            ),
                        },
                        "ai_result": validated_ai.model_dump(mode="json"),
                        "raw_vlm_diagnostic": raw_vlm_diagnostic,
                        "spatial_delta": spatial_delta,
                        "customer_visibility": customer_visibility,
                        "passed": passed,
                    }
                    records.append(record)

                    print(
                        f"[{idx}/{len(DEFAULT_CASES)}] {'PASS' if passed else 'FAIL'} {case.filename:28s} "
                        f"mode={validated_ai.ai_mode} phase={case.declared_phase}->{validated_ai.detected_phase} "
                        f"prog={spatial_delta['progress_before']}%->{spatial_delta['progress_after']}% "
                        f"status={validated_ai.pass_status} "
                        f"chk={len(validated_ai.checklist_items)} def={len(validated_ai.detected_defects)} "
                        f"cs={len(validated_ai.concealed_findings)} pins=+{len(spatial_delta['added_pins'])} "
                        f"img={record['image_stats']['orig_kb']}KB->{record['image_stats']['sent_kb']}KB "
                        f"e2e={e2e_latency_ms}ms tok={provider_metrics.get('total_tokens', 0)}",
                        file=sys.stderr,
                        flush=True,
                    )

                final_plan = client.get(
                    f"{API_PREFIX}/projects/{project_id}/spatial-plan",
                    headers=ctx["staff_headers"],
                ).json()
        finally:
            app.dependency_overrides.clear()

    lats = [r["e2e_latency_ms"] for r in records]
    toks = [int((r["provider_metrics"] or {}).get("total_tokens") or 0) for r in records]
    vlm_ok = sum(1 for r in records if r["ai_result"]["ai_mode"] == "vision_vlm")
    all_passed = all(r["passed"] for r in records)

    return {
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "config": {
            "ai_provider": "openai",
            "ai_base_url": args.ai_base_url,
            "ai_model": args.ai_model,
            "ai_vision": True,
            "ai_vision_max_edge": args.max_edge,
            "ai_vision_max_bytes": args.max_bytes,
            "ai_max_tokens": args.max_tokens,
            "ai_timeout": args.timeout,
            "ai_reasoning_effort": args.reasoning_effort,
            "photos_dir": str(photos_dir),
        },
        "summary": {
            "total_cases": len(records),
            "vlm_success_count": vlm_ok,
            "passed_count": sum(1 for r in records if r["passed"]),
            "all_passed": all_passed,
            "avg_e2e_latency_ms": round(statistics.mean(lats)),
            "p50_e2e_latency_ms": round(statistics.median(lats)),
            "max_e2e_latency_ms": max(lats),
            "total_tokens": sum(toks),
            "avg_tokens": round(statistics.mean(toks)) if toks else 0,
            "total_added_risk_pins": sum(len(r["spatial_delta"]["added_pins"]) for r in records),
            "total_concealed_synced": sum(len(r["spatial_delta"]["concealed_changes"]) for r in records),
        },
        "initial_spatial_summary": init_plan.get("summary", {}),
        "final_spatial_summary": final_plan.get("summary", {}),
        "records": records,
    }


def render_markdown(report: dict[str, Any]) -> str:
    cfg = report["config"]
    sm = report["summary"]
    lines = [
        f"# RenoFlow 工地巡检 AI_VISION 多模态实测摘要（{report['timestamp']}）",
        "",
        f"- **模型端点**：`{cfg['ai_model']}` @ `{cfg['ai_base_url']}`",
        f"- **关键参数**：`AI_VISION=true`，`max_edge={cfg['ai_vision_max_edge']}px`，`max_tokens={cfg['ai_max_tokens']}`，`timeout={cfg['ai_timeout']}s`",
        f"- **总体结论**：VLM 实测成功 `{sm['vlm_success_count']}/{sm['total_cases']}`，综合验收通过 `{sm['passed_count']}/{sm['total_cases']}`，平均端到端耗时 `{sm['avg_e2e_latency_ms']} ms`，新增 3D 隐患图钉 `{sm['total_added_risk_pins']}` 枚，联动隐蔽工程状态 `{sm['total_concealed_synced']}` 项。",
        "",
        "| 照片 | 房间 | 申报→识别工序 | 压缩载荷 (KB) | 进度变化 | 质检结论 | 清单/隐患/隐蔽 | 新增 3D 风险钉 | 端到端耗时 (ms) | Token | 业主可见/下载 |",
        "| --- | --- | --- | ---: | :---: | :---: | :---: | :---: | ---: | ---: | :---: |",
    ]
    for r in report["records"]:
        ai = r["ai_result"]
        sd = r["spatial_delta"]
        im = r["image_stats"]
        cv = r["customer_visibility"]
        pm = r["provider_metrics"] or {}
        vis_str = (
            f"200 / {cv['owner_asset_download_status']} "
            f"(隔离 {cv['other_customer_inspections_status']}/{cv['other_customer_asset_status']})"
        )
        lines.append(
            f"| `{r['filename']}` | {r['room_name']} | `{r['declared_phase']} -> {ai['detected_phase']}` | "
            f"{im['orig_kb']} → {im['sent_kb']} | "
            f"{sd['progress_before']}% → {sd['progress_after']}% | "
            f"`{ai['pass_status']}` | "
            f"{len(ai['checklist_items'])} / {len(ai['detected_defects'])} / {len(ai['concealed_findings'])} | "
            f"+{len(sd['added_pins'])} | "
            f"{r['e2e_latency_ms']} | {pm.get('total_tokens', 0)} | {vis_str} |"
        )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--photos-dir",
        default=str(REPO_ROOT / "examples/site-inspections"),
        help="Directory containing the 3 site inspection photos",
    )
    parser.add_argument(
        "--ai-base-url",
        default=os.getenv("AI_BASE_URL", "http://192.168.1.253:12345/v1"),
    )
    parser.add_argument("--ai-api-key", default=os.getenv("AI_API_KEY", ""))
    parser.add_argument(
        "--ai-model",
        default=os.getenv("AI_MODEL", "qwen2.5-vl-7b-instruct"),
    )
    parser.add_argument("--max-edge", type=int, default=768)
    parser.add_argument("--max-bytes", type=int, default=450_000)
    parser.add_argument("--max-tokens", type=int, default=1200)
    parser.add_argument("--timeout", type=float, default=90.0)
    parser.add_argument("--reasoning-effort", default="")
    parser.add_argument("--output-json", default="", help="Optional path to save full JSON result")
    parser.add_argument("--output-md", default="", help="Optional path to save markdown table summary")
    args = parser.parse_args()

    report = run_eval(args)
    md = render_markdown(report)
    print(md)

    if args.output_json:
        out_json = Path(args.output_json)
        out_json.parent.mkdir(parents=True, exist_ok=True)
        out_json.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.output_md:
        out_md = Path(args.output_md)
        out_md.parent.mkdir(parents=True, exist_ok=True)
        out_md.write_text(md, encoding="utf-8")

    return 0 if report["summary"]["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
