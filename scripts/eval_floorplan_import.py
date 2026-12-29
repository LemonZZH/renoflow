#!/usr/bin/env python3
"""Reproducible evaluation suite for Floorplan Image-to-3D & Spatial Copilot dual-track planner."""
from __future__ import annotations

from io import BytesIO
from pathlib import Path
import sys
import time

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from app.services.floorplan_importer import import_floorplan_image  # noqa: E402
from app.services.spatial_copilot import execute_spatial_ai_command  # noqa: E402

CASES = [
    ("compact_45_studio", (720, 640), 45.0, "现代极简", 4),
    ("compact_60_1br", (840, 720), 60.0, "原木奶油风", 4),
    ("classic_88_2br", (960, 800), 88.0, "北欧原木", 6),
    ("flagship_108_3br", (1024, 840), 108.0, "现代原木奶油风", 6),
    ("wide_135_suite", (1440, 800), 135.0, "意式极简", 6),
]


def _make_sketch(size: tuple[int, int]) -> bytes:
    img = Image.new("RGB", size, (246, 246, 247))
    draw = ImageDraw.Draw(img)
    w, h = size
    draw.rectangle([24, 24, w - 24, h - 24], outline=(20, 20, 22), width=6)
    draw.line([(w // 2, 24), (w // 2, h - 24)], fill=(20, 20, 22), width=4)
    draw.line([(24, h // 2), (w - 24, h // 2)], fill=(20, 20, 22), width=4)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> int:
    print("| 样本 | 图幅 | 目标面积 | 提取房间 | 输出面积 | 面积误差 | 6规则得分 | 耗时(ms) |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    passed = 0
    for name, size, target_area, style, expected_rooms in CASES:
        t0 = time.perf_counter()
        res = import_floorplan_image(_make_sketch(size), f"{name}.png", target_area_sqm=target_area, style=style)
        ms = (time.perf_counter() - t0) * 1000
        err_pct = abs(res["total_area_sqm"] - target_area) / target_area * 100
        score = res["validation"]["score"]
        ok = (
            len(res["rooms"]) == expected_rooms
            and res["validation"]["error_count"] == 0
            and err_pct <= 12.0
        )
        if ok:
            passed += 1
        print(
            f"| `{name}` | {size[0]}×{size[1]} | {target_area:.0f}㎡ | {len(res['rooms'])} | "
            f"{res['total_area_sqm']:.1f}㎡ | {err_pct:.1f}% | {score} | {ms:.1f} |"
        )

    # Also verify Copilot fastpath latency across 4 compound intents
    sample_rooms = import_floorplan_image(_make_sketch((1024, 840)), "base.png", target_area_sqm=108.0)["rooms"]
    t0 = time.perf_counter()
    c_res = execute_spatial_ai_command(
        "打通客厅和厨房，主卧换爵士白大理石地板，客厅加一台双开门冰箱，次卧调整为 3800x3600mm",
        sample_rooms,
        [],
    )
    c_ms = (time.perf_counter() - t0) * 1000
    print(f"\nFloorplan import pass: {passed}/{len(CASES)}")
    print(
        f"Spatial Copilot compound fastpath: understood={c_res['understood']}, "
        f"mode={c_res['planner_mode']}, actions={len(c_res['actions'])}, "
        f"budget_delta={c_res['budget_delta_yuan']}, latency={c_ms:.2f}ms"
    )
    return 0 if passed == len(CASES) and c_res["understood"] and len(c_res["actions"]) == 4 else 1


if __name__ == "__main__":
    raise SystemExit(main())
