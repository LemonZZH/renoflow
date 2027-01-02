"""One-click flagship showcase project seeder (108㎡ 南山海岸城 现代原木奶油风).

Builds a fully populated, idempotent demo project so that both staff and customer views
immediately show: 6-room 3D spatial twin (31 SKUs, hard finishes, X-Ray concealed systems),
tasks, a pending change order, a published progress report, 4 room renders and 3 site inspections.
Sample images are copied from the repo (docs/assets/renders, examples/site-inspections) when present;
slim containers without those files degrade cleanly to prompt-ready renders and photo-less inspections.
"""
from __future__ import annotations

from copy import deepcopy
import shutil
from datetime import timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..security import CurrentUser
from ..workflow import audit
from .rag import seed_builtin_kb
from .render_studio import compile_room_render_spec, save_validated_image_bytes
from .spatial import build_default_spatial_plan, compute_room_budget_yuan
from .spatial_validator import validate_spatial_plan

SHOWCASE_PROJECT_NAME = "南山海岸城 108㎡ 现代原木奶油风（旗舰样板）"
SHOWCASE_ADDRESS = "深圳市南山区海岸城 3 栋 1201"
SHOWCASE_CUSTOMER_NAME = "南山业主林女士"
SHOWCASE_STYLE = "现代原木奶油风"

_REPO_ROOT = Path(__file__).resolve().parents[3]
_RENDER_SAMPLE_DIR = _REPO_ROOT / "docs" / "assets" / "renders"
_INSPECTION_SAMPLE_DIR = _REPO_ROOT / "examples" / "site-inspections"

# (room_id, sample file, status, projection_mode, designer note)
_RENDER_PLAN: tuple[tuple[str, str, str, str, str], ...] = (
    ("living-dining", "living-room-render.jpg", "approved", "perspective", "客餐厅一体化方案，业主已确认：奶油白墙面 + 浅橡木地板 + 无主灯线性灯带。"),
    ("kitchen", "kitchen-render.jpg", "published", "perspective", "L 型厨房，嵌入式洗碗机与 20mm 岩板台面升级方案待业主确认。"),
    ("bedroom-master", "bedroom-render.jpg", "published", "perspective", "主卧暖光氛围，床头背景采用原木格栅 + 3000K 灯带。"),
    ("balcony", "balcony-render.jpg", "published", "perspective", "封阳台洗衣 + 休闲一体：洗烘柜、折叠晾衣杆与休闲摇椅。"),
    ("living-dining", "living-room-panorama-360.jpg", "approved", "equirectangular_360", "客餐厅 360° 球面全景效果：支持任意角度环视沙发区、电视背景墙、餐厨与落地窗采光。"),
    ("bedroom-master", "bedroom-panorama-360.jpg", "published", "equirectangular_360", "主卧 360° 球面全景效果：环视原木格栅床头、隐形拉手衣柜、飘窗与卫浴玻璃门。"),
)

_TASKS: tuple[tuple[str, str, str, int], ...] = (
    ("户型复尺与3D确认", "设计师", "done", -21),
    ("拆除与砌墙验收", "项目经理", "done", -14),
    ("强弱电开槽验收", "水电工长", "done", -7),
    ("主卫 1800mm 防水与 48h 闭水试验", "防水工长", "in_progress", 1),
    ("厨房岩板台面复尺下单", "橱柜顾问", "todo", 5),
)

_CHANGE_TITLE = "厨房台面升级 20mm 进口岩板并增配嵌入式洗碗机"
_UPDATE_TITLE = "第 2 周施工进度播报：水电验收完毕，主卫进入闭水试验"

_INTAKE_TEXT = (
    "客户林女士，南山海岸城 3 栋 1201，三室两厅一厨两卫，建筑面积约 108 平米，预算 28 万元，希望 90 天内完工入住。"
    "风格偏好现代原木奶油风：浅橡木 + 奶油白 + 暖灰，客餐厅一体化，无主灯设计，要求低 VOC 环保材料。"
    "家庭成员为夫妻二人加一个 5 岁孩子，需要儿童房兼书房，主卫要求干湿分离并预留浴缸。"
    "厨房希望 L 型布局，台面用岩板，预留嵌入式洗碗机和双开门冰箱位置；封阳台用作洗衣和休闲区。"
    "已确认：全屋水电改造按 3D 方案点位走，主卫防水刷到 1800mm，卫生间与厨房必须做 48 小时闭水试验。"
    "待确认：厨房台面材质是否升级为进口岩板，以及是否增配洗碗机，需出增项报价。"
)


def _rel(days: int) -> str:
    return (m.now() + timedelta(days=days)).strftime("%Y-%m-%d")


def _analysis_result() -> dict[str, Any]:
    return {
        "summary": (
            "南山海岸城 108㎡ 三室两厅，现代原木奶油风，预算 28 万元；"
            "水电与防水节点需全程留痕，厨房台面升级与洗碗机增配待客户确认。"
        ),
        "lead_profile": {"area": "108平米", "budget": "28万元", "style": SHOWCASE_STYLE, "timeline": "90 天"},
        "requirements": [
            "客餐厅一体化，无主灯线性照明",
            "主卫干湿分离，防水刷至 1800mm，48h 闭水试验",
            "厨房 L 型布局，岩板台面，预留嵌入式洗碗机",
            "封阳台洗衣 + 休闲一体",
            "全屋低 VOC 环保材料",
        ],
        "decisions": [
            "全屋水电改造按 3D 方案点位施工",
            "主卫防水高度 1800mm，厨卫必须闭水试验 48 小时",
        ],
        "tasks": [{"title": t, "owner_role": role, "due_date": _rel(days)} for t, role, _, days in _TASKS],
        "risks": [
            {"description": "客餐厅强弱电管线间距不足 50mm，存在信号干扰风险，需整改后封槽。", "severity": "medium"},
            {"description": "厨房台面升级将带来增项与工期顺延，需客户书面确认。", "severity": "low"},
        ],
        "questions": ["厨房台面是否升级为 20mm 进口岩板？", "是否增配嵌入式洗碗机？"],
        "changes": [{
            "title": _CHANGE_TITLE,
            "description": "客户希望将厨房台面升级为 20mm 进口岩板，并在水槽旁增配嵌入式洗碗机，需增加电源与进排水点位。",
            "impact": "预计增项 4,200 元，工期顺延 2 天",
        }],
        "confidence": 0.92,
        "requires_human_review": True,
    }


def _copy_sample_to_uploads(src: Path) -> tuple[str, int] | None:
    """Copy a bundled sample photo into UPLOAD_DIR; returns (path, size) or None when unavailable."""
    if not src.is_file():
        return None
    try:
        upload_root = Path(settings.upload_dir)
        upload_root.mkdir(parents=True, exist_ok=True)
        dest = upload_root / f"showcase-{uuid4().hex}{src.suffix.lower() or '.jpg'}"
        shutil.copyfile(src, dest)
        return str(dest), dest.stat().st_size
    except OSError:
        return None


def _save_render_image(src: Path) -> str | None:
    if not src.is_file():
        return None
    try:
        path, _ = save_validated_image_bytes(src.read_bytes(), prefix="showcase")
        return path
    except (HTTPException, OSError):
        return None


def _inspection_specs() -> list[dict[str, Any]]:
    return [
        {
            "room_id": "living-dining",
            "phase": "mep",
            "file": "01-mep-conduits.jpg",
            "pass_status": "warning",
            "inspector": "陈工（驻场监理）",
            "notes": "客餐厅顶面及墙面强弱电开槽完成，抽检发现强电线管与网线管并行间距偏小，要求整改后再封槽。",
            "ai": {
                "ai_mode": "vision_vlm",
                "detected_phase": "mep",
                "estimated_progress_pct": 62,
                "pass_status": "warning",
                "summary": (
                    "识别到客餐厅墙面已完成强弱电开槽并穿管，线管走向横平竖直、PVC 管卡固定间距合规；"
                    "但强电管与弱电（网线/电视）管存在并行间距不足（约 20–30mm，规范要求 ≥ 50mm）的位置，"
                    "存在信号干扰隐患，建议整改后再封槽。"
                ),
                "checklist_items": [
                    {"item": "线管横平竖直、卡扣固定", "status": "pass", "note": "走向规整，固定间距满足 ≤ 1m 要求"},
                    {"item": "强弱电间距 ≥ 50mm", "status": "warning", "note": "部分并行段间距约 20–30mm，需拉开或加屏蔽"},
                    {"item": "线管接头与弯头处理", "status": "pass", "note": "使用专用弯头，未见硬折"},
                    {"item": "槽深与管径匹配", "status": "pass", "note": "槽深不小于管径 + 15mm"},
                ],
                "detected_defects": [
                    {"title": "强弱电间距不足", "severity": "warning", "detail": "电视墙位置强电管与网线管并行距离偏近，建议整改拉开至 50mm 以上。"},
                ],
                "concealed_findings": [
                    {"system_type": "electrical", "status": "issue", "note": "强弱电间距不足，整改复检前不得封槽"},
                ],
                "notice": "演示样板数据：基于预置工地实拍样张生成的结构化质检示例，最终验收仍以工长/监理签字为准。",
            },
        },
        {
            "room_id": "bathroom-master",
            "phase": "waterproof",
            "file": "02-bathroom-waterproof.jpg",
            "pass_status": "pass",
            "inspector": "陈工（驻场监理）",
            "notes": "主卫防水涂刷两遍完成，墙面上返 1800mm，地面已开始 48h 闭水试验，等待水位复检。",
            "ai": {
                "ai_mode": "vision_vlm",
                "detected_phase": "waterproof",
                "estimated_progress_pct": 70,
                "pass_status": "pass",
                "summary": (
                    "识别到主卫地面及墙面已满涂柔性防水涂料，涂层颜色均匀无漏刷，管根与阴角做了加强处理，"
                    "已进入闭水试验准备阶段。"
                ),
                "checklist_items": [
                    {"item": "防水涂层均匀无漏刷", "status": "pass", "note": "满涂两遍，厚度均匀"},
                    {"item": "墙面上返高度 1800mm", "status": "pass", "note": "淋浴区上返至 1800mm"},
                    {"item": "管根与阴角加强处理", "status": "pass", "note": "已附加网格布加强"},
                    {"item": "48h 闭水试验", "status": "not_visible", "note": "试验进行中，待 48h 后复检水位"},
                ],
                "detected_defects": [],
                "concealed_findings": [
                    {"system_type": "waterproofing", "status": "in_progress", "note": "闭水试验进行中"},
                ],
                "notice": "演示样板数据：基于预置工地实拍样张生成的结构化质检示例，最终验收仍以工长/监理签字为准。",
            },
        },
        {
            "room_id": "kitchen",
            "phase": "carpentry",
            "file": "03-kitchen-tiling-gas.jpg",
            "pass_status": "pass",
            "inspector": "陈工（驻场监理）",
            "notes": "厨房墙地砖铺贴完成，燃气管路已做标识，橱柜与台面预留位置复核无误。",
            "ai": {
                "ai_mode": "vision_vlm",
                "detected_phase": "carpentry",
                "estimated_progress_pct": 75,
                "pass_status": "pass",
                "summary": (
                    "识别到厨房墙地砖铺贴平整、缝隙均匀，空鼓与色差未见异常；燃气管路已明装并保留检修空间，"
                    "橱柜安装位置已预留。"
                ),
                "checklist_items": [
                    {"item": "墙地砖平整度与缝隙", "status": "pass", "note": "目测平整，缝隙均匀"},
                    {"item": "燃气管路保护与标识", "status": "pass", "note": "管路明装，预留检修空间"},
                    {"item": "橱柜与台面点位预留", "status": "pass", "note": "水槽、灶具、洗碗机点位已预留"},
                ],
                "detected_defects": [],
                "concealed_findings": [
                    {"system_type": "gas", "status": "verified", "note": "燃气管路已按规范明装并留检修口"},
                    {"system_type": "fixed_cabinetry", "status": "in_progress", "note": "橱柜尺寸待台面复尺后下单"},
                ],
                "notice": "演示样板数据：基于预置工地实拍样张生成的结构化质检示例，最终验收仍以工长/监理签字为准。",
            },
        },
    ]


def _find_customer(db: Session, organization_id: str) -> m.User | None:
    return db.scalar(
        select(m.User)
        .where(
            m.User.organization_id == organization_id,
            m.User.role == "customer",
            m.User.is_active.is_(True),
        )
        .order_by(m.User.created_at)
    )


def _summarize(db: Session, project: m.Project, *, created: bool) -> dict[str, Any]:
    def count(model) -> int:
        return int(db.scalar(select(func.count()).select_from(model).where(model.project_id == project.id)) or 0)

    plan = project.spatial_plan_json if isinstance(project.spatial_plan_json, dict) else {}
    return {
        "created": created,
        "project_id": project.id,
        "project_name": project.name,
        "service_tier": project.service_tier,
        "rooms_count": len(plan.get("rooms") or []),
        "renders_count": count(m.RoomRender),
        "inspections_count": count(m.SiteInspection),
        "tasks_count": count(m.Task),
        "changes_count": count(m.ChangeRequest),
    }


def seed_flagship_showcase(
    db: Session,
    *,
    organization_id: str,
    staff_user: CurrentUser,
    customer_user: m.User | None = None,
) -> dict[str, Any]:
    """Idempotently seed the 108㎡ flagship showcase project into ``organization_id``."""
    existing = db.scalar(
        select(m.Project).where(
            m.Project.organization_id == organization_id,
            m.Project.name == SHOWCASE_PROJECT_NAME,
        )
    )
    if existing is not None:
        return _summarize(db, existing, created=False)

    customer = customer_user or _find_customer(db, organization_id)
    if customer is None:
        customer = m.User(organization_id=organization_id, name=SHOWCASE_CUSTOMER_NAME, role="customer")
        db.add(customer)
        db.flush()

    seed_builtin_kb(db, organization_id)

    now_ts = m.now()
    lead = m.Lead(
        organization_id=organization_id,
        customer_user_id=customer.id,
        customer_name=SHOWCASE_CUSTOMER_NAME,
        contact="138-0000-1080",
        source="mini_program",
        status="converted",
        profile_json={"area": "108平米", "budget": "28万元", "style": SHOWCASE_STYLE},
        marketing_consent=True,
        consent_at=now_ts,
    )
    db.add(lead)
    db.flush()

    project = m.Project(
        organization_id=organization_id,
        lead_id=lead.id,
        name=SHOWCASE_PROJECT_NAME,
        address=SHOWCASE_ADDRESS,
        status="in_progress",
        service_tier="vip_patrol",
        contract_budget_yuan=198000,
    )
    db.add(project)
    db.flush()

    intake = m.Intake(
        organization_id=organization_id,
        lead_id=lead.id,
        project_id=project.id,
        text=_INTAKE_TEXT,
        asset_ids=[],
        status="approved",
    )
    db.add(intake)
    db.flush()

    run = m.AnalysisRun(
        organization_id=organization_id,
        intake_id=intake.id,
        project_id=project.id,
        status="approved",
        result_json=_analysis_result(),
        meta_json={"model": "showcase-seed", "total_tokens": 0, "approved_by": staff_user.id},
        approved_at=now_ts,
        provider="mock",
    )
    db.add(run)
    db.flush()

    for title, role, status, days in _TASKS:
        db.add(m.Task(
            organization_id=organization_id,
            project_id=project.id,
            title=title,
            owner_role=role,
            status=status,
            due_date=_rel(days),
            source_analysis_id=run.id,
        ))

    change_item = _analysis_result()["changes"][0]
    db.add(m.ChangeRequest(
        organization_id=organization_id,
        project_id=project.id,
        title=_CHANGE_TITLE,
        description=change_item["description"],
        impact=change_item["impact"],
        cost_delta_yuan=4200,
        status="awaiting_customer",
        source_analysis_id=run.id,
    ))

    # Seed 4 installment payment milestones for budget ledger showcase
    for sort_idx, (ms_title, stage_key, ratio, amount, ms_status, ms_due, ms_note) in enumerate([
        ("开工首付款 30%", "deposit", 30.0, 59400, "paid", _rel(-20), "合同签约与进场交底完成"),
        ("水电验收款 35%", "mep", 35.0, 69300, "paid", _rel(-6), "强弱电与给水打压验收合格"),
        ("泥木验收款 30%", "carpentry", 30.0, 59400, "awaiting_acceptance", _rel(12), "防水闭水及泥木验收合格后放款"),
        ("竣工质保尾款 5%", "handover", 5.0, 9900, "planned", _rel(35), "全屋竣工交付与隐蔽档案交接后支付"),
    ]):
        db.add(m.BudgetMilestone(
            organization_id=organization_id,
            project_id=project.id,
            title=ms_title,
            stage_key=stage_key,
            ratio_pct=ratio,
            amount_yuan=amount,
            status=ms_status,
            due_date=ms_due,
            paid_at=now_ts - timedelta(days=20 - sort_idx * 10) if ms_status == "paid" else None,
            sort_order=sort_idx,
            note=ms_note,
        ))

    # Seed 3 acceptance & rectification snag items covering all states (rectified, open, verified)
    db.add_all([
        m.SnagItem(
            organization_id=organization_id,
            project_id=project.id,
            room_id="kitchen",
            room_name="厨房",
            title="弱电箱回路标签补齐与强弱电交叉处锡箔屏蔽",
            description="施工方已完成全屋网线回路打印贴标与强弱电交叉段锡箔屏蔽包裹，请业主核对复验。",
            severity="warning",
            source="staff",
            status="rectified",
            resolution_note="已完成标签粘贴与锡箔屏蔽包裹并留底，待业主确认销项。",
            due_date=_rel(2),
            created_by=staff_user.id,
            created_at=now_ts - timedelta(days=2),
            updated_at=now_ts - timedelta(hours=6),
        ),
        m.SnagItem(
            organization_id=organization_id,
            project_id=project.id,
            room_id="bathroom-master",
            room_name="主卫",
            title="管根阴角防水涂刷高度复检（目标 ≥ 1800mm）",
            description="淋浴区花洒背墙局部上返高度偏低，需补刷第二遍柔性防水并重新拍摄标尺照。",
            severity="warning",
            source="ai_vision",
            status="open",
            due_date=_rel(3),
            created_by=staff_user.id,
            created_at=now_ts - timedelta(days=1),
            updated_at=now_ts - timedelta(days=1),
        ),
        m.SnagItem(
            organization_id=organization_id,
            project_id=project.id,
            room_id="living-dining",
            room_name="客厅 / 餐厅",
            title="阳台推拉门轨道内侧 2 处地砖边角空鼓复检合格",
            description="已完成边角灌浆压实，空鼓锤敲击复检无异响，业主与监理双签销项。",
            severity="info",
            source="staff",
            status="verified",
            resolution_note="灌浆压实完成，复检合格。",
            customer_note="现场已核对确认无空鼓。",
            verified_at=now_ts - timedelta(days=3),
            created_by=staff_user.id,
            created_at=now_ts - timedelta(days=5),
            updated_at=now_ts - timedelta(days=3),
        ),
    ])

    db.add(m.ClientUpdate(
        organization_id=organization_id,
        project_id=project.id,
        status="published",
        body=(
            f"【{_UPDATE_TITLE}】\n"
            "本周完成：全屋强弱电开槽、布管与隐蔽验收，所有点位已按 3D 方案核对；主卫防水涂刷完成并上返 1800mm，已开始 48 小时闭水试验。\n"
            "监理提醒：客餐厅发现强弱电并行间距不足，已通知水电工长整改，复检通过前不会封槽。\n"
            "待您确认：厨房台面升级 20mm 进口岩板并增配嵌入式洗碗机，预计增项 4,200 元，工期顺延 2 天，请在“变更”中确认。\n"
            "下周计划：闭水试验验收、厨房台面复尺下单、墙地砖铺贴。"
        ),
    ))
    db.flush()

    plan = build_default_spatial_plan(db, project)
    base_rooms_payload = [r.model_dump(mode="json") for r in plan.rooms]
    base_budget = int(sum(int(r.budget_estimate_yuan or 0) for r in plan.rooms))
    base_val = validate_spatial_plan({"rooms": base_rooms_payload, "demolished_walls": []})

    # Pre-seed Scheme A (baseline) & Scheme B (open-plan kitchen + marble master bedroom) for instant A/B demo
    scheme_b_rooms = deepcopy(base_rooms_payload)
    for rm in scheme_b_rooms:
        if rm.get("id") == "bedroom-master":
            hf = dict(rm.get("hard_finish") or {})
            hf["floor_material"] = "爵士白大理石砖"
            rm["hard_finish"] = hf
            rm["budget_estimate_yuan"] = compute_room_budget_yuan(
                str(rm.get("room_type") or "bedroom"),
                float(rm.get("area_sqm") or 15.0),
                hf,
                rm.get("catalog_items") or [],
                scale=1.0,
            )
    scheme_b_walls = ["pair:kitchen|living-dining"]
    scheme_b_budget = int(sum(int(r.get("budget_estimate_yuan") or 0) for r in scheme_b_rooms))
    scheme_b_val = validate_spatial_plan({"rooms": scheme_b_rooms, "demolished_walls": scheme_b_walls})

    seeded_schemes = [
        {
            "id": "scheme-a-standard",
            "name": "方案 A · 保留隔墙标准版",
            "note": "封闭厨房防油烟，全屋原木橡木基线方案",
            "style": plan.style,
            "total_area_sqm": plan.total_area_sqm,
            "estimated_budget_yuan": base_budget,
            "validation_score": int(base_val.get("score") or 100),
            "demolished_walls": [],
            "rooms": base_rooms_payload,
            "created_at": now_ts.isoformat(),
        },
        {
            "id": "scheme-b-openplan",
            "name": "方案 B · 开放客餐厨 + 爵士白大理石",
            "note": "打通客厅与厨房非承重隔墙，主卧升级爵士白大理石地砖",
            "style": plan.style,
            "total_area_sqm": plan.total_area_sqm,
            "estimated_budget_yuan": scheme_b_budget,
            "validation_score": int(scheme_b_val.get("score") or 94),
            "demolished_walls": scheme_b_walls,
            "rooms": scheme_b_rooms,
            "created_at": now_ts.isoformat(),
        },
    ]

    project.spatial_plan_json = {
        "version": plan.version,
        "unit": plan.unit,
        "total_area_sqm": plan.total_area_sqm,
        "style": plan.style,
        "rooms": base_rooms_payload,
        "demolished_walls": [],
        "schemes": seeded_schemes,
    }
    rooms_by_id = {r.id: r for r in plan.rooms}
    snapshot_sample = _RENDER_SAMPLE_DIR / "spatial-3d-snapshot.png"

    # Room renders: real sample images + 3D snapshot on key perspective rooms for Before/After curtain compare.
    for idx, (room_id, filename, status, projection_mode, note) in enumerate(_RENDER_PLAN):
        room = rooms_by_id.get(room_id)
        if room is None:
            continue
        compiled = compile_room_render_spec(
            project,
            room,
            style=SHOWCASE_STYLE,
            extra_notes=note,
            projection_mode="equirectangular_360" if projection_mode == "equirectangular_360" else "perspective",
        )
        spec_json = dict(compiled["spec_json"])
        spec_json["showcase_seed"] = True
        image_path = _save_render_image(_RENDER_SAMPLE_DIR / filename)
        snapshot_path = (
            _save_render_image(snapshot_sample)
            if projection_mode == "perspective" and room_id in {"living-dining", "bedroom-master"}
            else None
        )
        if image_path:
            spec_json["image_generation_mode"] = "designer_uploaded"
            spec_json["uploaded_filename"] = filename
        if snapshot_path:
            spec_json["generation_mode"] = "image_to_image"
        render_ts = now_ts + timedelta(seconds=idx)
        db.add(m.RoomRender(
            organization_id=organization_id,
            project_id=project.id,
            room_id=room.id,
            room_name=room.name,
            style=compiled["style"],
            prompt_zh=compiled["prompt_zh"],
            prompt_en=compiled["prompt_en"],
            spec_json=spec_json,
            source="uploaded_render" if image_path else "prompt_ready",
            status=status,
            projection_mode=compiled["projection_mode"],
            image_path=image_path,
            snapshot_path=snapshot_path,
            customer_feedback="整体很喜欢，确认按此方案施工。" if status == "approved" else None,
            created_by=staff_user.id,
            created_at=render_ts,
            updated_at=render_ts,
        ))

    # Site inspections with real Asset rows when sample photos are available.
    for offset, spec in enumerate(_inspection_specs()):
        room = rooms_by_id.get(spec["room_id"])
        if room is None:
            continue
        asset_id: str | None = None
        copied = _copy_sample_to_uploads(_INSPECTION_SAMPLE_DIR / spec["file"])
        if copied:
            path, size = copied
            asset = m.Asset(
                organization_id=organization_id,
                uploaded_by=staff_user.id,
                lead_id=lead.id,
                project_id=project.id,
                filename=spec["file"],
                mime_type="image/jpeg",
                path=path,
                size_bytes=size,
                parse_note="旗舰样板预置工地实拍照片",
            )
            db.add(asset)
            db.flush()
            asset_id = asset.id
        ai = dict(spec["ai"])
        if asset_id is None:
            ai["ai_mode"] = "checklist_fallback"
            ai["notice"] = "演示样板数据：当前环境未携带预置工地照片，以下为结构化质检示例，最终验收仍以工长/监理签字为准。"
        db.add(m.SiteInspection(
            organization_id=organization_id,
            project_id=project.id,
            room_id=room.id,
            room_name=room.name,
            phase=spec["phase"],
            inspector_user_id=staff_user.id,
            inspector_name=spec["inspector"],
            asset_id=asset_id,
            notes=spec["notes"],
            ai_vision_json=ai,
            pass_status=spec["pass_status"],
            published_to_customer=True,
            service_tier="vip_patrol",
            created_at=now_ts - timedelta(days=3 - offset),
        ))

    db.flush()
    summary = _summarize(db, project, created=True)
    audit(db, staff_user, "seed_showcase_project", project, {
        "renders": summary["renders_count"],
        "inspections": summary["inspections_count"],
        "tasks": summary["tasks_count"],
        "rooms": summary["rooms_count"],
    })
    db.commit()
    return summary


__all__ = ["SHOWCASE_PROJECT_NAME", "seed_flagship_showcase"]
