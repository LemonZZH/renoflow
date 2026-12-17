"""10-Year Concealed Works & Project Handover Dossier builder."""
from __future__ import annotations

from pathlib import Path
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..deps import CurrentUser
from .catalog import get_catalog_item
from .spatial import get_project_spatial_plan
from .spatial_validator import validate_spatial_plan

_SERVICE_TIER_LABELS: dict[str, str] = {
    "standard": "标准节点交付",
    "vip_patrol": "VIP 每日云监理",
}

_CONCEALED_TYPE_LABELS: dict[str, str] = {
    "water_supply": "给水管路",
    "drainage": "排水排污",
    "electrical": "强弱电路",
    "waterproofing": "防水工程",
    "gas": "燃气管道",
    "fixed_cabinetry": "固定柜体",
}

_MAINTENANCE_TIPS: dict[str, str] = {
    "water_supply": "墙面打孔或加装挂件前务必核对冷热水管竖向走向（左热右冷），避开管路正上方/正下方 150mm 区域；长期离家建议关闭总角阀。",
    "drainage": "每半年清理一次地漏滤网并检查深水封防臭芯；严禁向台盆或阳台污水地漏倾倒水泥渣、油脂及毛发团块。",
    "electrical": "挂画、装支架或空调打孔前须避开开关插座正上方/正下方竖向线槽；每季度按一次配电箱漏保测试键（T键）确认跳闸灵敏。",
    "waterproofing": "卫生间与阳台严禁在地面或淋浴区 1.8m 以下墙面深孔破坏防水层；如发现门槛石周边填缝开裂须及时补打防霉耐候胶。",
    "gas": "燃气立管、表具与阀门严禁后期包封暗埋；波纹管建议每 8 年检查更换，厨柜门板保留通风孔并定期测试燃气报警器。",
    "fixed_cabinetry": "定制柜体背板预留检修口（如变压器、角阀、弱电盒）切勿封死；梅雨季保持柜内通风，定期复紧重型铰链与抽屉滑轨螺丝。",
}

_WARRANTY_TERMS: list[str] = [
    "隐蔽工程与防水质保（5 年）：依据《住宅室内装饰装修管理办法》，有防水要求的厨房、卫生间及生活阳台防渗漏及隐蔽水电管线质保期为 5 年，自竣工验收合格之日起算。",
    "基础装饰工程质保（2 年）：墙顶面乳胶漆、瓷砖铺贴、木作吊顶及常规安装工程质保期为 2 年；非人为破坏导致的空鼓、开裂或五金松动可凭本档案编号免费复检维修。",
    "10 年隐蔽管线打孔避让说明：后续 10 年内如需在墙顶面钻孔、加装挂件或局部翻新，请务必先核对本手册「隐蔽工程清单」及验收影像底档，严禁破坏水管、线管、防水层及燃气明管。",
    "项目变更双签留档说明：施工期内所有增减项、材质升级与工期顺延均以系统记录的客户确认变更单为准，未经双签确认的口头约定不作为结算与质保依据。",
]

_CUSTOMER_VISIBLE_RENDER_STATUSES = {"published", "approved", "revision_requested"}
_CUSTOMER_VISIBLE_CHANGE_STATUSES = {"awaiting_customer", "approved", "confirmed", "rejected"}
_PHONE_RE = re.compile(r"(1[3-9]\d)\d{4}(\d{4})")


def _mask_phone(contact: str | None) -> str | None:
    raw = (contact or "").strip()
    if not raw:
        return None
    compact = re.sub(r"[\s-]+", "", raw)
    if _PHONE_RE.fullmatch(compact):
        return _PHONE_RE.sub(r"\1****\2", compact)
    if len(raw) >= 7:
        return f"{raw[:3]}****{raw[-4:]}"
    return raw


def _iso(dt: Any) -> str | None:
    if dt is None:
        return None
    return dt.isoformat() if hasattr(dt, "isoformat") else str(dt)


def build_handover_dossier(
    db: Session,
    project: m.Project,
    user: CurrentUser,
) -> dict[str, Any]:
    """Compile the 10-year concealed-works & project handover dossier for staff or owning customer."""
    org = db.get(m.Organization, project.organization_id)
    lead = db.get(m.Lead, project.lead_id) if project.lead_id else None
    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    plan_dict = plan.model_dump(mode="json")
    validation = plan.validation or validate_spatial_plan(plan_dict)

    # 1. Budget & BOM breakdown across all rooms
    hard_finish_yuan = 0
    catalog_items_yuan = 0
    estimated_total_yuan = 0
    sku_agg: dict[str, dict[str, Any]] = {}
    bom_rooms: list[dict[str, Any]] = []

    for room in plan.rooms:
        room_budget = max(0, int(room.budget_estimate_yuan or 0))
        estimated_total_yuan += room_budget

        room_items_out: list[dict[str, Any]] = []
        room_cat_sum = 0
        for raw_item in room.catalog_items or []:
            if not isinstance(raw_item, dict):
                continue
            sku_id = str(raw_item.get("sku_id") or "")
            sku_meta = get_catalog_item(sku_id) or {}
            qty = max(1, int(raw_item.get("quantity") or 1))
            unit_price = max(0, int(raw_item.get("unit_price_yuan") or sku_meta.get("unit_price_yuan") or 0))
            subtotal = qty * unit_price
            room_cat_sum += subtotal

            name = str(raw_item.get("name") or sku_meta.get("name") or sku_id or "主材/软装")
            category = str(raw_item.get("category") or sku_meta.get("category") or "furniture")
            item_entry = {
                "id": str(raw_item.get("id") or sku_id),
                "sku_id": sku_id,
                "name": name,
                "category": category,
                "quantity": qty,
                "unit_price_yuan": unit_price,
                "subtotal_yuan": subtotal,
            }
            room_items_out.append(item_entry)

            agg_key = sku_id or name
            if agg_key not in sku_agg:
                sku_agg[agg_key] = {
                    "sku_id": sku_id,
                    "name": name,
                    "category": category,
                    "quantity": 0,
                    "unit_price_yuan": unit_price,
                    "subtotal_yuan": 0,
                }
            sku_agg[agg_key]["quantity"] += qty
            sku_agg[agg_key]["subtotal_yuan"] += subtotal

        catalog_items_yuan += room_cat_sum
        hard_finish_yuan += max(0, room_budget - room_cat_sum)

        bom_rooms.append({
            "room_id": room.id,
            "room_name": room.name,
            "area_sqm": room.area_sqm,
            "phase": room.phase,
            "progress_pct": room.progress_pct,
            "budget_estimate_yuan": room_budget,
            "budget_yuan": room_budget,
            "hard_finish": dict(room.hard_finish or {}),
            "catalog_items": room_items_out,
            "items": room_items_out,
        })

    # 2. 10-year concealed-works archive (flat list + grouped rooms + summary counts)
    concealed_archive: list[dict[str, Any]] = []
    concealed_rooms: list[dict[str, Any]] = []
    c_verified = 0
    c_in_progress = 0
    c_planned = 0
    c_issue = 0

    for room in plan.rooms:
        room_systems: list[dict[str, Any]] = []
        for cs in room.concealed_systems or []:
            if not isinstance(cs, dict):
                continue
            sys_type = str(cs.get("system_type") or "electrical")
            status = str(cs.get("status") or "planned")
            if status == "verified":
                c_verified += 1
            elif status == "in_progress":
                c_in_progress += 1
            elif status == "issue":
                c_issue += 1
            else:
                c_planned += 1

            record = {
                "id": str(cs.get("id") or f"cs-{room.id}-{len(room_systems) + 1}"),
                "room_id": room.id,
                "room_name": room.name,
                "system_type": sys_type,
                "system_label": _CONCEALED_TYPE_LABELS.get(sys_type, sys_type),
                "label": str(cs.get("label") or _CONCEALED_TYPE_LABELS.get(sys_type, "隐蔽节点")),
                "spec": str(cs.get("spec") or ""),
                "status": status,
                "checkpoint_note": str(cs.get("checkpoint_note") or ""),
                "maintenance_tip": _MAINTENANCE_TIPS.get(
                    sys_type,
                    "后期打孔或局部维修前请先核对隐蔽工程底档，避免损伤暗埋管线与结构节点。",
                ),
            }
            concealed_archive.append(record)
            room_systems.append(record)

        if room_systems:
            concealed_rooms.append({
                "room_id": room.id,
                "room_name": room.name,
                "systems": room_systems,
            })

    concealed_summary = {
        "total": len(concealed_archive),
        "verified": c_verified,
        "in_progress": c_in_progress,
        "planned": c_planned,
        "issue": c_issue,
    }

    # 3. Customer-visible renders
    render_rows = db.scalars(
        select(m.RoomRender)
        .where(
            m.RoomRender.project_id == project.id,
            m.RoomRender.status.in_(_CUSTOMER_VISIBLE_RENDER_STATUSES),
        )
        .order_by(m.RoomRender.created_at.desc())
    ).all()
    renders_out: list[dict[str, Any]] = []
    for r in render_rows:
        has_image = bool(r.image_path and Path(r.image_path).is_file())
        renders_out.append({
            "id": r.id,
            "room_id": r.room_id,
            "room_name": r.room_name,
            "style": r.style,
            "status": r.status,
            "source": r.source,
            "has_image": has_image,
            "image_url": f"/api/v1/renders/{r.id}/image" if has_image else None,
            "customer_feedback": r.customer_feedback,
            "created_at": _iso(r.created_at),
        })

    # 4. Published site inspections
    insp_rows = db.scalars(
        select(m.SiteInspection)
        .where(
            m.SiteInspection.project_id == project.id,
            m.SiteInspection.published_to_customer.is_(True),
        )
        .order_by(m.SiteInspection.created_at.desc())
    ).all()
    inspections_out: list[dict[str, Any]] = []
    for insp in insp_rows:
        ai_json = insp.ai_vision_json if isinstance(insp.ai_vision_json, dict) else {}
        inspections_out.append({
            "id": insp.id,
            "room_id": insp.room_id,
            "room_name": insp.room_name,
            "phase": insp.phase,
            "pass_status": insp.pass_status,
            "notes": insp.notes,
            "summary": str(ai_json.get("summary") or insp.notes or ""),
            "asset_id": insp.asset_id,
            "image_url": f"/api/v1/assets/{insp.asset_id}/download" if insp.asset_id else None,
            "ai_vision_json": ai_json,
            "inspector_name": insp.inspector_name,
            "created_at": _iso(insp.created_at),
        })

    # 5. Tasks summary
    task_rows = db.scalars(
        select(m.Task)
        .where(m.Task.project_id == project.id)
        .order_by(m.Task.created_at.asc())
    ).all()
    active_tasks = [t for t in task_rows if t.status != "cancelled"]
    t_done = sum(1 for t in active_tasks if t.status == "done")
    t_in_progress = sum(1 for t in active_tasks if t.status in {"in_progress", "doing"})
    t_todo = sum(1 for t in active_tasks if t.status not in {"done", "in_progress", "doing"})
    t_total = len(active_tasks)
    completion_pct = int(round((t_done / t_total) * 100)) if t_total > 0 else 0
    tasks_summary = {
        "total": t_total,
        "done": t_done,
        "in_progress": t_in_progress,
        "todo": t_todo,
        "completion_pct": completion_pct,
        "progress_pct": completion_pct,
        "items": [
            {
                "id": t.id,
                "title": t.title,
                "owner_role": t.owner_role,
                "status": t.status,
                "due_date": t.due_date,
            }
            for t in active_tasks
        ],
    }

    # 6. Customer-visible change requests
    change_rows = db.scalars(
        select(m.ChangeRequest)
        .where(
            m.ChangeRequest.project_id == project.id,
            m.ChangeRequest.status.in_(_CUSTOMER_VISIBLE_CHANGE_STATUSES),
        )
        .order_by(m.ChangeRequest.created_at.desc())
    ).all()
    changes_out = [
        {
            "id": ch.id,
            "title": ch.title,
            "description": ch.description,
            "impact": ch.impact,
            "status": ch.status,
            "created_at": _iso(ch.created_at),
        }
        for ch in change_rows
    ]

    tier = project.service_tier if project.service_tier in _SERVICE_TIER_LABELS else "standard"
    return {
        "archive_code": f"RF-DOC-{project.id[:8].upper()}",
        "generated_at": _iso(m.now()),
        "project": {
            "id": project.id,
            "name": project.name,
            "address": project.address,
            "status": project.status,
            "stage": str(plan.summary.get("active_phase") or project.status),
            "service_tier": tier,
            "service_tier_label": _SERVICE_TIER_LABELS[tier],
            "style": plan.style,
            "total_area_sqm": plan.total_area_sqm,
            "area_sqm": plan.total_area_sqm,
            "budget_yuan": estimated_total_yuan,
            "organization_name": org.name if org else "RenoFlow 装修工作室",
        },
        "customer": {
            "name": lead.customer_name if lead else "项目业主",
            "marketing_consent": bool(lead.marketing_consent) if lead else False,
            "phone_masked": _mask_phone(lead.contact if lead else None),
        },
        "budget_bom": {
            "estimated_total_yuan": estimated_total_yuan,
            "total_budget_yuan": estimated_total_yuan,
            "hard_finish_yuan": hard_finish_yuan,
            "hard_finish_base_yuan": hard_finish_yuan,
            "catalog_items_yuan": catalog_items_yuan,
            "optional_sku_total_yuan": catalog_items_yuan,
            "sku_summary": sorted(sku_agg.values(), key=lambda x: x["subtotal_yuan"], reverse=True),
            "rooms": bom_rooms,
        },
        "spatial_validation": validation,
        "concealed_archive": concealed_archive,
        "concealed_rooms": concealed_rooms,
        "concealed_summary": concealed_summary,
        "renders": renders_out,
        "inspections": inspections_out,
        "tasks_summary": tasks_summary,
        "changes": changes_out,
        "warranty_terms": list(_WARRANTY_TERMS),
    }


__all__ = ["build_handover_dossier"]
