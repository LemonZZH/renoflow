"""3D Spatial Renovation Twin synthesis and persistence service."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from .spatial_budget import (
    _build_hard_finish_dict,
    _build_room_catalog_items,
    _estimate_room_budget,
    _extract_area_style_and_budget,
    _parse_budget_yuan,
    compute_room_budget_yuan,
    compute_spatial_summary,
)
from .spatial_defaults import (
    _BASE_DOORS,
    _BASE_ROOMS,
    _HARD_FINISH_UNIT_YUAN,
    _PHASE_KEYWORDS,
    _ROOM_KEYWORDS,
    _ROOM_UNIT_BUDGET_YUAN,
)
from .spatial_templates import get_spatial_template, instantiate_template_plan
from .spatial_validator import validate_spatial_plan

def _match_room_id(text: str, default: str = "living-dining") -> str:
    low = (text or "").lower()
    for room_id, keywords in _ROOM_KEYWORDS:
        if any(kw in low for kw in keywords):
            return room_id
    return default


def _infer_phase(text: str, fallback: s.SpatialPhase) -> s.SpatialPhase:
    low = (text or "").lower()
    for phase, keywords in _PHASE_KEYWORDS:
        if any(kw in low for kw in keywords):
            return phase
    return fallback


def _place_pin_coords(room: dict[str, Any], index: int) -> tuple[float, float, float]:
    """Deterministically distribute pins inside a room's footprint without overlapping center."""
    offsets = (
        (-0.26, -0.22),
        (0.26, -0.22),
        (-0.26, 0.24),
        (0.26, 0.24),
        (0.0, 0.28),
        (0.0, -0.28),
    )
    ox, oz = offsets[index % len(offsets)]
    px = round(room["x"] + room["width"] * ox, 2)
    pz = round(room["z"] + room["depth"] * oz, 2)
    py = round(1.25 + (index % 3) * 0.15, 2)
    return px, py, pz


def build_default_spatial_plan(
    db: Session,
    project: m.Project,
    *,
    include_draft_changes: bool = True,
) -> s.SpatialPlanOut:
    """Deterministically synthesize an 8-room authentic 108㎡ 3BR/2BA spatial twin enriched with catalog BOM, concealed systems, tasks, changes, and risks."""
    lead = db.get(m.Lead, project.lead_id) if project.lead_id else None
    runs = list(db.scalars(
        select(m.AnalysisRun)
        .where(
            m.AnalysisRun.project_id == project.id,
            m.AnalysisRun.status.in_(["approved", "completed"]),
        )
        .order_by(m.AnalysisRun.approved_at.desc(), m.AnalysisRun.created_at.desc())
    ).all())
    approved_runs = [r for r in runs if r.status == "approved"]
    active_runs = approved_runs or runs[:1]

    tasks = list(db.scalars(
        select(m.Task)
        .where(m.Task.project_id == project.id)
        .order_by(m.Task.created_at.asc())
    ).all())
    changes = list(db.scalars(
        select(m.ChangeRequest)
        .where(m.ChangeRequest.project_id == project.id)
        .order_by(m.ChangeRequest.created_at.asc())
    ).all())
    if not include_draft_changes:
        changes = [c for c in changes if c.status != "draft"]

    target_area, style, parsed_budget_yuan = _extract_area_style_and_budget(lead, active_runs)
    base_total = sum(r["base_area"] for r in _BASE_ROOMS)
    area_scale = target_area / base_total if base_total > 0 else 1.0

    # Pre-build per-room hard finish and catalog items so budget calibration aligns smoothly with customer budget
    room_hard_finishes: dict[str, dict[str, Any]] = {}
    room_catalogs: dict[str, list[dict[str, Any]]] = {}
    raw_hard_total = 0.0
    raw_catalog_total = 0.0
    for base in _BASE_ROOMS:
        rid = base["id"]
        hf = _build_hard_finish_dict(
            base["hard_finish_preset"],
            unit_override=base.get("hard_finish_unit_override"),
        )
        items = _build_room_catalog_items(base.get("default_catalog", ()))
        room_hard_finishes[rid] = hf
        room_catalogs[rid] = items
        room_area = round(base["base_area"] * area_scale, 1)
        raw_hard_total += room_area * float(hf["unit_price_per_sqm"])
        raw_catalog_total += sum(int(it["unit_price_yuan"]) * int(it["quantity"]) for it in items)

    hard_scale = 1.0
    if parsed_budget_yuan and raw_hard_total > 0:
        target_hard = parsed_budget_yuan - raw_catalog_total
        if target_hard > 0:
            hard_scale = max(0.65, min(1.85, target_hard / raw_hard_total))
        else:
            hard_scale = 0.65

    # Group tasks by matched room
    active_tasks = [t for t in tasks if t.status != "cancelled"]
    global_done_ratio: float | None = None
    if active_tasks:
        done_weight = sum(1.0 if t.status == "done" else (0.5 if t.status == "doing" else 0.15) for t in active_tasks)
        global_done_ratio = done_weight / len(active_tasks)

    room_tasks: dict[str, list[m.Task]] = {r["id"]: [] for r in _BASE_ROOMS}
    for task in active_tasks:
        rid = _match_room_id(task.title, default="living-dining")
        room_tasks[rid].append(task)

    room_changes: dict[str, list[m.ChangeRequest]] = {r["id"]: [] for r in _BASE_ROOMS}
    for ch in changes:
        if ch.status == "rejected":
            continue
        rid = _match_room_id(f"{ch.title} {ch.description}", default="kitchen")
        room_changes[rid].append(ch)

    room_risks: dict[str, list[dict[str, Any]]] = {r["id"]: [] for r in _BASE_ROOMS}
    for run in active_runs[:1]:
        for risk in (run.result_json or {}).get("risks") or []:
            if isinstance(risk, dict) and risk.get("description"):
                desc = str(risk["description"]).strip()
                rid = _match_room_id(desc, default="bathroom-master" if "防水" in desc else "living-dining")
                room_risks[rid].append(risk)

    rooms: list[s.SpatialRoom] = []
    for base in _BASE_ROOMS:
        rid = base["id"]
        matched_t = room_tasks[rid]
        phase: s.SpatialPhase = base["default_phase"]
        progress_pct: int = base["default_progress"]

        if matched_t:
            if all(t.status == "done" for t in matched_t):
                phase = "done"
                progress_pct = 100
            else:
                t_score = sum(100 if t.status == "done" else (55 if t.status == "doing" else 20) for t in matched_t)
                progress_pct = round(t_score / len(matched_t))
                in_flight = next((t for t in matched_t if t.status in {"doing", "todo"}), matched_t[0])
                phase = _infer_phase(in_flight.title, fallback=phase)
        elif global_done_ratio is not None:
            if all(t.status == "done" for t in active_tasks):
                phase = "done"
                progress_pct = 100
            else:
                progress_pct = max(15, min(95, round(base["default_progress"] * 0.5 + global_done_ratio * 100 * 0.5)))

        pins: list[s.SpatialPinIn] = []
        dp = base["default_pin"]
        pins.append(s.SpatialPinIn(
            id=dp["id"],
            label=dp["label"],
            category=dp["category"],
            severity="info" if phase == "done" else dp["severity"],
            x=round(base["x"] + dp["dx"], 2),
            y=dp["y"],
            z=round(base["z"] + dp["dz"], 2),
            detail=dp["detail"],
        ))

        pin_idx = 0
        for ch in room_changes[rid][:3]:
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            sev: s.SpatialPinSeverity = (
                "critical"
                if ch.status == "awaiting_customer"
                else ("info" if ch.status == "confirmed" else "warning")
            )
            status_label = {
                "awaiting_customer": "待客户确认变更",
                "requested": "客户发起变更",
                "draft": "内部草拟变更",
                "confirmed": "已确认变更",
            }.get(ch.status, "项目变更")
            pins.append(s.SpatialPinIn(
                id=f"pin-chg-{ch.id[:8]}",
                label=f"{status_label}：{ch.title[:40]}",
                category="change",
                severity=sev,
                x=px,
                y=py,
                z=pz,
                detail=(ch.impact or ch.description or ch.title)[:500],
            ))

        for r_idx, risk in enumerate(room_risks[rid][:2]):
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            raw_sev = str(risk.get("severity") or "medium").lower()
            sev = "critical" if raw_sev == "high" else ("warning" if raw_sev == "medium" else "info")
            desc = str(risk.get("description") or "").strip()
            pins.append(s.SpatialPinIn(
                id=f"pin-risk-{rid[:4]}-{r_idx + 1}",
                label=f"施工风险：{desc[:36]}",
                category="risk",
                severity=sev,
                x=px,
                y=py,
                z=pz,
                detail=desc[:500],
            ))

        for t_idx, task in enumerate([t for t in matched_t if t.status != "done"][:2]):
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            pins.append(s.SpatialPinIn(
                id=f"pin-task-{task.id[:8]}-{t_idx}",
                label=f"待办：{task.title[:40]}",
                category="checkpoint",
                severity="warning" if task.status == "doing" else "info",
                x=px,
                y=py,
                z=pz,
                detail=f"负责人角色：{task.owner_role or '项目团队'} · 状态：{task.status}"
                + (f" · 截止：{task.due_date}" if task.due_date else ""),
            ))

        concealed_systems = [
            {
                **cs,
                "status": "verified" if phase == "done" else cs["status"],
            }
            for cs in base.get("default_concealed", ())
        ]

        room_area = round(base["base_area"] * area_scale, 1)
        hf = room_hard_finishes[rid]
        cat_items = room_catalogs[rid]
        budget_est = compute_room_budget_yuan(
            base["room_type"],
            room_area,
            hf,
            cat_items,
            scale=hard_scale,
        )

        rooms.append(s.SpatialRoom(
            id=rid,
            name=base["name"],
            room_type=base["room_type"],
            x=base["x"],
            z=base["z"],
            width=base["width"],
            depth=base["depth"],
            height=base["height"],
            area_sqm=room_area,
            phase=phase,
            progress_pct=progress_pct,
            budget_estimate_yuan=budget_est,
            material_note=base["material_note"],
            color_hint=base["color_hint"],
            pins=pins,
            hard_finish=hf,
            catalog_items=cat_items,
            concealed_systems=concealed_systems,
        ))

    total_area_sqm = round(sum(r.area_sqm for r in rooms), 1)
    default_doors = [s.SpatialDoor.model_validate(d) for d in _BASE_DOORS]
    validation = validate_spatial_plan({
        "rooms": [r.model_dump(mode="json") for r in rooms],
        "doors": [d.model_dump(mode="json") for d in default_doors],
        "demolished_walls": [],
    })
    return s.SpatialPlanOut(
        project_id=project.id,
        version=1,
        source="auto_generated",
        unit="m",
        template_id="flat-108-3br",
        floors_count=1,
        total_area_sqm=total_area_sqm,
        style=style,
        rooms=rooms,
        doors=default_doors,
        demolished_walls=[],
        schemes=[],
        summary=compute_spatial_summary(rooms),
        validation=validation,
    )


def _normalize_demolished_walls(raw: Any, room_ids: set[str]) -> list[str]:
    """Canonicalize demolished interior wall pair keys (`pair:<idA>|<idB>`) against existing rooms."""
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    for entry in raw:
        if not isinstance(entry, str):
            continue
        cleaned = entry.strip()
        if cleaned.startswith("pair:"):
            cleaned = cleaned[5:]
        parts = [p.strip() for p in cleaned.split("|") if p.strip()]
        if len(parts) != 2 or parts[0] == parts[1]:
            continue
        if parts[0] not in room_ids or parts[1] not in room_ids:
            continue
        a, b = sorted(parts)
        seen.add(f"pair:{a}|{b}")
    return sorted(seen)


def _parse_schemes(raw: Any) -> list[s.SpatialDesignScheme]:
    if not isinstance(raw, list):
        return []
    out: list[s.SpatialDesignScheme] = []
    for item in raw[:8]:
        try:
            out.append(s.SpatialDesignScheme.model_validate(item))
        except Exception:
            continue
    return out


def _parse_doors(raw: Any, rooms: list[s.SpatialRoom]) -> list[s.SpatialDoor]:
    if isinstance(raw, list) and len(raw) > 0:
        out: list[s.SpatialDoor] = []
        for item in raw[:80]:
            try:
                out.append(s.SpatialDoor.model_validate(item))
            except Exception:
                continue
        if out:
            return out
    # Auto-attach canonical 8-door set when stored rooms match the 8-room 108㎡ blueprint
    room_ids = {r.id for r in rooms}
    if {
        "living-dining",
        "kitchen",
        "bathroom-master",
        "bathroom-public",
        "bedroom-master",
        "bedroom-second",
        "study-guest",
    }.issubset(room_ids):
        return [s.SpatialDoor.model_validate(d) for d in _BASE_DOORS]
    return []


def get_project_spatial_plan(
    db: Session,
    project: m.Project,
    *,
    include_draft_changes: bool = True,
) -> s.SpatialPlanOut:
    """Return persisted custom spatial plan if present, otherwise synthesize a rich default layout."""
    stored = project.spatial_plan_json
    if isinstance(stored, dict) and stored.get("rooms"):
        rooms = [s.SpatialRoom.model_validate(r) for r in stored["rooms"]]
        room_ids = {r.id for r in rooms}
        demolished_walls = _normalize_demolished_walls(stored.get("demolished_walls"), room_ids)
        schemes = _parse_schemes(stored.get("schemes"))
        doors = _parse_doors(stored.get("doors"), rooms)
        floors_count = int(stored.get("floors_count") or max((r.floor_level for r in rooms), default=1))
        template_id = str(stored.get("template_id") or "flat-108-3br")
        total_area = float(stored.get("total_area_sqm") or round(sum(r.area_sqm for r in rooms), 1))
        validation = validate_spatial_plan({
            "rooms": [r.model_dump(mode="json") for r in rooms],
            "doors": [d.model_dump(mode="json") for d in doors],
            "demolished_walls": demolished_walls,
        })
        return s.SpatialPlanOut(
            project_id=project.id,
            version=int(stored.get("version") or 1),
            source="custom",
            unit=str(stored.get("unit") or "m"),
            template_id=template_id,
            floors_count=floors_count,
            total_area_sqm=round(total_area, 1),
            style=str(stored.get("style") or "现代原木简约"),
            rooms=rooms,
            doors=doors,
            demolished_walls=demolished_walls,
            schemes=schemes,
            summary=compute_spatial_summary(rooms),
            validation=validation,
        )
    return build_default_spatial_plan(db, project, include_draft_changes=include_draft_changes)


def save_project_spatial_plan(
    project: m.Project,
    body: s.SpatialPlanUpdate,
) -> s.SpatialPlanOut:
    """Persist staff-edited spatial plan onto project.spatial_plan_json and return normalized SpatialPlanOut."""
    prev = project.spatial_plan_json if isinstance(project.spatial_plan_json, dict) else {}
    prev_version = int(prev.get("version") or 0)
    next_version = body.version if body.version is not None else (prev_version + 1 if prev_version > 0 else 1)

    normalized_rooms: list[s.SpatialRoom] = []
    for room in body.rooms:
        if room.catalog_items:
            recomputed = compute_room_budget_yuan(
                room.room_type,
                room.area_sqm,
                room.hard_finish,
                room.catalog_items,
                scale=1.0,
            )
            normalized_rooms.append(room.model_copy(update={"budget_estimate_yuan": recomputed}))
        else:
            normalized_rooms.append(room)

    room_ids = {r.id for r in normalized_rooms}
    demolished_walls = _normalize_demolished_walls(body.demolished_walls, room_ids)
    schemes = (
        list(body.schemes)[:8]
        if body.schemes is not None
        else _parse_schemes(prev.get("schemes"))
    )
    doors = (
        list(body.doors)[:80]
        if body.doors is not None
        else _parse_doors(prev.get("doors"), normalized_rooms)
    )
    floors_count = (
        body.floors_count
        if body.floors_count is not None
        else max((r.floor_level for r in normalized_rooms), default=1)
    )
    template_id = (body.template_id or "").strip() or str(prev.get("template_id") or "flat-108-3br")
    total_area = (
        round(body.total_area_sqm, 1)
        if body.total_area_sqm is not None
        else round(sum(r.area_sqm for r in normalized_rooms), 1)
    )
    style = (body.style or "").strip() or str(prev.get("style") or "现代原木简约")
    summary = compute_spatial_summary(normalized_rooms)

    rooms_payload = [r.model_dump(mode="json") for r in normalized_rooms]
    doors_payload = [d.model_dump(mode="json") for d in doors]
    payload = {
        "version": next_version,
        "unit": body.unit,
        "template_id": template_id,
        "floors_count": floors_count,
        "total_area_sqm": total_area,
        "style": style,
        "rooms": rooms_payload,
        "doors": doors_payload,
        "demolished_walls": demolished_walls,
        "schemes": [sc.model_dump(mode="json") for sc in schemes],
    }
    project.spatial_plan_json = payload
    validation = validate_spatial_plan({
        "rooms": rooms_payload,
        "doors": doors_payload,
        "demolished_walls": demolished_walls,
    })
    return s.SpatialPlanOut(
        project_id=project.id,
        version=next_version,
        source="custom",
        unit=body.unit,
        template_id=template_id,
        floors_count=floors_count,
        total_area_sqm=total_area,
        style=style,
        rooms=normalized_rooms,
        doors=doors,
        demolished_walls=demolished_walls,
        schemes=schemes,
        summary=summary,
        validation=validation,
    )


def apply_project_spatial_template(
    project: m.Project,
    template_id: str,
    *,
    style: str | None = None,
) -> s.SpatialPlanOut:
    """Switch a project's spatial twin to any verified residential floorplan template."""
    if get_spatial_template(template_id) is None:
        raise ValueError(f"户型模板不存在：{template_id}")
    inst = instantiate_template_plan(template_id, style_override=style)
    body = s.SpatialPlanUpdate(
        template_id=inst["template_id"],
        floors_count=inst["floors_count"],
        total_area_sqm=inst["total_area_sqm"],
        style=inst["style"],
        rooms=[s.SpatialRoom.model_validate(r) for r in inst["rooms"]],
        doors=[s.SpatialDoor.model_validate(d) for d in inst["doors"]],
        demolished_walls=[],
    )
    return save_project_spatial_plan(project, body)
