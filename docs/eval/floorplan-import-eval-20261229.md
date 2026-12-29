# 户型图识图建 3D 与 Spatial Copilot 双轨规划评测报告（2026-12-29）

## 1. 评测范围与复现命令

- **评测脚本**：`scripts/eval_floorplan_import.py`
- **复现命令**：`server/.venv/bin/python scripts/eval_floorplan_import.py`
- **被测模块**：
  - `server/app/services/floorplan_importer.py`（图像校验 + VLM 1-shot JSON 修复 + 图幅比例/目标面积降级缩放 + 防碰撞 SKU 装配）
  - `server/app/services/spatial_copilot.py`（确定性快路径 + LLM 结构化规划兜底 + 1-shot 修复 + 6 规则合规闸门）

## 2. 问题发现与迭代对比（Eval-Driven Fix）

首次评测在 `45㎡ / 60㎡ / 88㎡` 紧凑户型上暴露了真实问题：默认按固定比例摆放全套家具时，小房间内床与衣柜 / 沙发与茶几触发 `ITEM_OVERLAP`，导致 6 规则评分跌至 `70–85` 分（首轮仅 `2/5` 通过）。

在 `floorplan_importer.py` 中引入 **`_place_non_overlapping_skus`**（按房间净宽/净深减去墙体安全边距钳位，并实时检测已摆放构件包围盒冲突、自动跳过超出净深的次要家具）后，全量 5 类户型实测结果如下：

| 样本 | 图幅 (px) | 目标面积 | 提取房间数 | 输出面积 | 面积误差 | 6 规则合规分 | 耗时 (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `compact_45_studio` | 720×640 | 45㎡ | 4 | 45.1㎡ | 0.2% | **100** | 11.4 |
| `compact_60_1br` | 840×720 | 60㎡ | 4 | 59.9㎡ | 0.2% | **100** | 3.9 |
| `classic_88_2br` | 960×800 | 88㎡ | 6 | 88.0㎡ | 0.0% | **100** | 5.2 |
| `flagship_108_3br` | 1024×840 | 108㎡ | 6 | 107.9㎡ | 0.1% | **100** | 5.6 |
| `wide_135_suite` | 1440×800 | 135㎡ | 6 | 134.9㎡ | 0.1% | **100** | 6.2 |

- **通过率**：`2/5 (40%) → 5/5 (100%)`
- **面积缩放误差**：全部控制在 **`0.0%–0.2%`**
- **6 规则冲突数**：`0 error / 0 warning`

## 3. Spatial Copilot 双轨规划实测

- **4 复合指令确定性快路径**（`"打通客厅和厨房，主卧换爵士白大理石地板，客厅加一台双开门冰箱，次卧调整为 3800x3600mm"`）：
  - `planner_mode`: `deterministic_fastpath`
  - 命中操作：`4/4`（`demolish_wall` + `set_floor_material` + `add_item` + `resize_room`）
  - 预算变化实时重算：`+¥1,900`
  - 端到端耗时：**`2.37 ms`**（零 LLM Token 消耗）
- **复杂口语 LLM 兜底 + 1-shot 修复 + 安全闸门**（单测 `test_showcase_seeds_ab_schemes_and_3d_snapshots_and_copilot_llm_fallback`）：
  - 当自然语言未命中快路径规则时自动调用配置模型生成结构化原子操作 JSON；首轮格式异常自动触发 1-shot 修复；所有 LLM 产出的操作一律经过确定性邻接/承重墙安全闸门过滤（非法跨阳台/承重墙指令被拦截，合法微水泥防滑改造生效）。

## 4. 已知边界（诚实声明）

- 未配置 `AI_VISION=true` 与在线视觉大模型时，户型图导入采用诚实的 `aspect_template_fallback`（按原图宽高比与目标面积匹配建筑模板），不会虚构“像素级精准 CAD 识别”，并在响应 `notice` 与 UI 标签中明确提示用户结合量房数据微调毫米尺寸。
