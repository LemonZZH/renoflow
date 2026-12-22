"""Tests for 360-degree equirectangular panorama rendering, seam feathering, and API persistence."""
from __future__ import annotations

from io import BytesIO

from PIL import Image

from app import models as m
from app.security import create_token
from app.services.render_studio import prepare_equirectangular_image

P = "/api/v1"


def _make_split_image(width: int = 320, height: int = 180) -> bytes:
    """Create a 16:9 image with sharp left-vs-right color contrast to test 2:1 normalization + seam blending."""
    img = Image.new("RGB", (width, height))
    px = img.load()
    for y in range(height):
        for x in range(width):
            px[x, y] = (220, 40, 40) if x < width // 2 else (40, 60, 220)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_prepare_equirectangular_image_normalizes_ratio_and_blends_seam():
    raw = _make_split_image(320, 180)
    out_bytes, meta = prepare_equirectangular_image(raw, blend_px=20)

    assert meta["aspect_ratio"] == 2.0
    assert meta["width"] == 320
    assert meta["height"] == 160
    assert meta["normalized_2_to_1"] is True
    assert meta["seam_blended_px"] == 20

    with Image.open(BytesIO(out_bytes)) as result:
        assert result.size == (320, 160)
        mid_y = result.height // 2
        left_edge = result.getpixel((0, mid_y))
        right_edge = result.getpixel((result.width - 1, mid_y))
        # After symmetric cosine wrap feathering, left and right edges converge to the same color (within JPEG tolerance).
        for ch in range(3):
            assert abs(left_edge[ch] - right_edge[ch]) <= 8


def _setup_staff_project(client):
    from app.db import SessionLocal

    with SessionLocal() as db:
        org = m.Organization(id="org-pano", name="全景测试工作室")
        db.add(org)
        db.flush()
        staff = m.User(id="staff-pano", organization_id=org.id, role="company_admin", name="测试设计师")
        cust = m.User(id="cust-pano", organization_id=org.id, role="customer", name="测试业主")
        db.add_all([staff, cust])
        db.flush()
        lead = m.Lead(organization_id=org.id, customer_user_id=cust.id, customer_name=cust.name)
        db.add(lead)
        db.flush()
        proj = m.Project(
            organization_id=org.id,
            lead_id=lead.id,
            name="全景测试项目",
            status="in_progress",
        )
        db.add(proj)
        db.commit()
        staff_token = create_token(staff)
        cust_token = create_token(cust)
        return proj.id, {"Authorization": f"Bearer {staff_token}"}, {"Authorization": f"Bearer {cust_token}"}


def test_generate_and_upload_equirectangular_360_renders(client):
    proj_id, staff_h, cust_h = _setup_staff_project(client)

    # 1. Generate equirectangular 360 prompt-ready render
    gen = client.post(
        f"{P}/projects/{proj_id}/renders/generate",
        headers=staff_h,
        json={
            "room_id": "living-dining",
            "projection_mode": "equirectangular_360",
            "extra_notes": "全屋无主灯，柔和下午窗光",
            "publish_to_customer": True,
        },
    )
    assert gen.status_code == 201, gen.text
    gen_body = gen.json()
    assert gen_body["projection_mode"] == "equirectangular_360"
    assert "360-degree equirectangular" in gen_body["prompt_en"]
    assert "等距柱状投影" in gen_body["prompt_zh"]
    assert gen_body["spec_json"]["projection_mode"] == "equirectangular_360"

    # 2. Upload 360 panorama with server-side 2:1 normalization & seam blending
    raw = _make_split_image(320, 180)
    up = client.post(
        f"{P}/projects/{proj_id}/renders/upload",
        headers=staff_h,
        files={"file": ("living-pano.png", raw, "image/png")},
        data={
            "room_id": "living-dining",
            "style": "现代原木奶油风",
            "projection_mode": "equirectangular_360",
            "publish_to_customer": "true",
        },
    )
    assert up.status_code == 201, up.text
    up_body = up.json()
    assert up_body["projection_mode"] == "equirectangular_360"
    assert up_body["has_image"] is True
    assert up_body["spec_json"]["panorama_meta"]["aspect_ratio"] == 2.0
    assert up_body["spec_json"]["panorama_meta"]["seam_blended_px"] > 0

    # 3. Customer can list published 360 renders and download the blended image
    cust_list = client.get(f"{P}/projects/{proj_id}/renders", headers=cust_h)
    assert cust_list.status_code == 200
    items = cust_list.json()
    assert len(items) == 2
    assert all(r["projection_mode"] == "equirectangular_360" for r in items)

    img_res = client.get(up_body["image_url"], headers=cust_h)
    assert img_res.status_code == 200
    with Image.open(BytesIO(img_res.content)) as dl:
        assert dl.width == 320 and dl.height == 160
