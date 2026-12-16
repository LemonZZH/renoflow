# 工地实拍 AI_VISION 多模态质检与 3D 空间数字孪生联动实测报告（2026-12-17）

## 1. 测试环境、模型与端到端链路

- **推理硬件与模型**：远端 Windows 工作站（`RTX 4070 Ti Super 16GB`）LM Studio OpenAI 兼容服务 `http://192.168.1.253:12345/v1`
  - 模型 ID：`qwen2.5-vl-7b-instruct`（`/api/v0/models` 实测：`type=vlm`、`arch=qwen2vl`、`quantization=Q4_K_M`、`state=loaded`、`loaded_context_length=2048`）
  - 独立无争用窗口：在 Whisper ASR 与语义护栏实测完成并释放 GPU 后单独执行，保证延迟测量干净无抖动
- **RenoFlow 后端配置**（隔离临时 SQLite DB + FastAPI `TestClient`，零触碰开发库）：
  - `AI_PROVIDER=openai`、`AI_VISION=true`、`AI_VISION_MAX_EDGE=768`、`AI_VISION_MAX_BYTES=450000`、`AI_MAX_TOKENS=1200`、`AI_TIMEOUT=90`
  - 完整真实业务链路：`POST /api/v1/assets`（`processing_consent=true`）→ `GET /api/v1/projects/{id}/spatial-plan`（同步前快照）→ `POST /api/v1/projects/{id}/inspections`（`run_ai_vision=true`、`publish_to_customer=true`、`sync_spatial_plan=true`）→ `GET /api/v1/projects/{id}/spatial-plan`（同步后 Diff）→ 业主端 `GET /api/v1/projects/{id}/inspections` 与 `GET /api/v1/assets/{asset_id}/download` 权限/隔离核验
- **测试素材**：3 张真实感家装施工现场照片（`examples/site-inspections/`，`1152×864` JPEG）：
  1. `01-mep-conduits.jpg`（`983.7 KB`）：客厅水电开槽布管（红蓝强弱电管与白色给水管同槽紧贴、交叉处无锡箔屏蔽、86 接线底盒敞口无保护盖）
  2. `02-bathroom-waterproof.jpg`（`761.3 KB`）：主卫防水与闭水试验（淋浴区 ~1.8m 蓝绿色防水涂膜、地面蓄水、左热右冷花洒出水口、门口砖砌止水墩）
  3. `03-kitchen-tiling-gas.jpg`（`596.1 KB`）：厨房贴砖与燃气明装（找平卡扣铺贴中、墙角黄色天然气立管及阀门全程明装、左热右冷给水口与 86 底盒）
- **一键复现命令**：
  ```bash
  server/.venv/bin/python scripts/eval_site_vision.py \
    --ai-base-url http://192.168.1.253:12345/v1 \
    --ai-model qwen2.5-vl-7b-instruct \
    --max-edge 768 \
    --max-tokens 1200 \
    --timeout 90
  ```

---

## 2. 三张工地实拍核心实测结果汇总

连续执行 2 轮完整实测以如实观察 7B 本地 VLM 在 `temperature=0.2` 下的真实稳定性：
- **Run 2（主实测，3/3 全量 `vision_vlm` 成功）**：平均端到端耗时 **`2510 ms`**（P50 `2394 ms` / Max `3246 ms`），总计 `4162 tokens`（图均 `1387 tokens`），图片压缩载荷缩减 **88.1%–89.9%**，自动落点 **1 枚 3D 隐患图钉**，同步 **2 项隐蔽工程状态**，业主可见性与跨客户隔离 **3/3 全通过**。
- **Run 1（冷/首轮对照，2/3 `vision_vlm` + 1/3 诚实降级）**：`01-mep-conduits.jpg` 返回 `335` completion tokens 但触发严格 Pydantic `ValidationError`，系统未报错 500 而是诚实降级为 `checklist_fallback`（`notice` 明确标明失败原因）；其余 2 张 `vision_vlm` 成功，平均端到端耗时 `3647 ms`。

### 2.1 主实测（Run 2：`2026-12-17 02:52:30`）逐图明细表

| 现场照片 | 目标空间 | 申报 → 识别工序 | 原图 → 视觉发送载荷 | `ai_mode` | 质检结论 | 清单 / 隐患 / 隐蔽发现 | 房间进度变化 | 新增 3D 风险钉 | 端到端耗时（VLM 耗时） | Token（Prompt / Comp） | 业主访问 / 他人隔离 |
| --- | --- | --- | ---: | :---: | :---: | :---: | :---: | :---: | ---: | ---: | :---: |
| `01-mep-conduits.jpg` | 客厅/餐厅 (`living-dining`) | `mep` → `mep` | `983.7 KB` (`1152×864`) → **`117.1 KB`** (`768×576`, `-88.1%`) | **`vision_vlm`** | `warning` | `2` / **`1`** / `0` | `45%` → **`50%`** (`+5%`) | **`+1`** | **`2394 ms`** (`2354 ms`) | `1345` (`1111 / 234`) | `200 / 200` (`404 / 404`) |
| `02-bathroom-waterproof.jpg` | 主卫 (`bathroom-master`) | `waterproof` → `waterproof` | `761.3 KB` (`1152×864`) → **`84.9 KB`** (`768×576`, `-88.8%`) | **`vision_vlm`** | `pending` | `5` / `0` / **`2`** | `55%` → **`100%`** (`+45%`) | `+0` | **`3246 ms`** (`3219 ms`) | `1489` (`1123 / 366`) | `200 / 200` (`404 / 404`) |
| `03-kitchen-tiling-gas.jpg` | 厨房 (`kitchen`) | `carpentry` → `carpentry` | `596.1 KB` (`1152×864`) → **`60.0 KB`** (`768×576`, `-89.9%`) | **`vision_vlm`** | `pending` | `2` / `0` / **`1`** | `40%` → **`40%`** (`+0%`) | `+0` | **`1889 ms`** (`1869 ms`) | `1328` (`1120 / 208`) | `200 / 200` (`404 / 404`) |
| **汇总 / 均值** | **3 空间** | **3/3 工序一致** | **压缩比 `10.1%–11.9%`** | **3/3 `vision_vlm`** | — | `9` / `1` / `3` | 全屋 `52%` → **`58%`** | **`+1`** | **Avg `2510 ms`** | **Total `4162`** | **3/3 PASS** |

> 注：所有 3 张照片通过 `POST /api/v1/assets` 上传耗时仅 `4–5 ms`；业主（`陈业主`）拉取 `GET /api/v1/projects/{id}/inspections` 返回 `200` 且包含对应巡检记录，下载 `GET /api/v1/assets/{asset_id}/download` 返回 `200` 且字节长度与原始 JPEG 逐字节一致（`1,007,323 B` / `779,619 B` / `610,443 B`）；无关客户（`无关业主`）访问两个接口均严格返回 `404`。

---

## 3. 真实 VLM 结构化输出节选（`SiteInspectionAIResult`）

### 3.1 `01-mep-conduits.jpg`（客厅水电巡检 — 实测检出强弱电间距隐患）

```json
{
  "ai_mode": "vision_vlm",
  "detected_phase": "mep",
  "estimated_progress_pct": 50,
  "pass_status": "warning",
  "summary": "水电管线横平竖直，但强弱电间距未达到300mm要求。",
  "checklist_items": [
    { "item": "水电管线横平竖直", "status": "pass", "note": "" },
    { "item": "强弱电间距≥300mm", "status": "warning", "note": "现场发现强弱电间距不足，需整改。" }
  ],
  "detected_defects": [
    {
      "title": "强弱电间距不足",
      "severity": "warning",
      "detail": "现场强弱电线管间距仅为200mm，未达到规范要求300mm。"
    }
  ],
  "concealed_findings": [],
  "notice": "请核查并整改水电管线间距问题，确保符合施工规范。"
}
```

### 3.2 `02-bathroom-waterproof.jpg`（主卫防水与闭水试验 — 正确标记不可见项为 `not_visible`）

```json
{
  "ai_mode": "vision_vlm",
  "detected_phase": "waterproof",
  "estimated_progress_pct": 100,
  "pass_status": "pending",
  "summary": "主卫防水涂刷完成并开始蓄水闭水试验，需核对涂刷高度、蓄水状态、给水点位及门口止水部位。",
  "checklist_items": [
    { "item": "水电管线横平竖直与强弱电间距", "status": "not_visible", "note": "" },
    { "item": "防水涂刷高度与管根", "status": "warning", "note": "未见明显问题，需进一步检查" },
    { "item": "燃气是否明装", "status": "not_visible", "note": "" },
    { "item": "木工/瓦工平整度", "status": "warning", "note": "未见明显问题，需进一步检查" },
    { "item": "现场成品保护", "status": "warning", "note": "未见明显问题，需进一步检查" }
  ],
  "detected_defects": [],
  "concealed_findings": [
    { "system_type": "waterproofing", "status": "planned", "note": "" },
    { "system_type": "electrical", "status": "in_progress", "note": "" }
  ],
  "notice": "请核对涂刷高度、蓄水状态、给水点位及门口止水部位。"
}
```

### 3.3 `03-kitchen-tiling-gas.jpg`（厨房贴砖与燃气明装 — Run 2 与 Run 1 对照）

Run 2 输出（成功推进厨房工序 `mep → carpentry` 并同步隐蔽工程备注）：
```json
{
  "ai_mode": "vision_vlm",
  "detected_phase": "carpentry",
  "estimated_progress_pct": 30,
  "pass_status": "pending",
  "summary": "厨房墙砖铺贴阶段巡检，水电管线横平竖直与强弱电间距未见明显问题。",
  "checklist_items": [
    { "item": "水电管线横平竖直", "status": "not_visible", "note": "" },
    { "item": "强弱电间距≥300mm", "status": "not_visible", "note": "" }
  ],
  "detected_defects": [],
  "concealed_findings": [
    {
      "system_type": "water_supply",
      "status": "planned",
      "note": "燃气管道明装红线及水电点位未见明显问题，需进一步确认实际位置。"
    }
  ],
  "notice": "由多模态视觉模型基于现场实拍自动质检生成（识别分辨率 768×576），最终验收仍以工长/监理签字为准。"
}
```
> 补充：在 Run 1 对照中，同一张 `03-kitchen-tiling-gas.jpg` 输出了更完整的 6 项 `checklist_items`，且明确识别出 `{ "item": "燃气是否明装", "status": "pass", "note": "照片中显示燃气管道已明装" }`（端到端 `4097 ms`，`1565 tokens`）。

---

## 4. 3D 空间数字孪生同步前后 Diff 实证（`GET /api/v1/projects/{id}/spatial-plan`）

通过 3 次连续 `sync_spatial_plan=true` 巡检，项目级 3D 空间沙盘自动完成从默认模板（`auto_generated`）向实拍驱动态（`custom`）的实时演进：

| 维度 | 同步前（初始 6 房间默认沙盘） | 同步后（3 次 VLM 巡检自动联动） | 变化证明 |
| --- | --- | --- | --- |
| 沙盘来源 `source` | `auto_generated` | **`custom`** | 首次巡检即自动落盘自定义空间孪生 |
| 全屋总进度 `overall_progress_pct` | `52%` | **`58%`** | `+6%`（客厅 `45%→50%`，主卫 `55%→100%`，厨房防回退保持 `40%`） |
| 项目当前活跃阶段 `active_phase` | `mep` (`mep:2, carpentry:2`) | **`carpentry`** (`mep:1, carpentry:3`) | 厨房由 `mep` 自动推进至 `carpentry` |
| 3D 标注图钉数 `pin_count` | `6` | **`7`** | 客厅自动落点 1 枚 `category="risk"` 巡检隐患钉 |
| 活跃风险数 `active_risks` | `0` | **`1`** | 风险统计自动反映新检出的水电隐患 |
| 已完成房间 `completed_rooms` | `0` | **`1`** | 主卫被模型估为 `100%`（见第 5 节诚实校准分析） |

### 4.1 自动落点的 3D 风险图钉实测载荷（`living-dining`）

```json
{
  "id": "pin-insp-8334ee27-0",
  "label": "巡检隐患：强弱电间距不足",
  "category": "risk",
  "severity": "warning",
  "x": 0.3,
  "y": 1.35,
  "z": 0.88,
  "detail": "现场强弱电线管间距仅为200mm，未达到规范要求300mm。"
}
```
坐标 `(0.3, 1.35, 0.88)` 精确落在客厅房间边界内（`center=(1.8, 1.6)`, `6.8m × 4.0m`），前端 Three.js 沙盘可直接高亮渲染并在点击后定位该次巡检记录。

### 4.2 隐蔽工程台账（`concealed_systems`）联动实测 Diff

1. **主卫 `cs-bath-waterproof`（`waterproofing`）**：`status` 从 `in_progress` 同步为 `planned`（由 VLM 输出的 `concealed_findings[0]` 驱动，保留原 `checkpoint_note`）。
2. **厨房 `cs-kitchen-water`（`water_supply`）**：`status` 从 `in_progress` 同步为 `planned`，`checkpoint_note` 自动更新为 `"燃气管道明装红线及水电点位未见明显问题，需进一步确认实际位置。"`。

---

## 5. 诚实工程复盘：7B 本地 VLM 的真实能力边界与调优建议

### 5.1 7B 本地 VLM（`qwen2.5-vl-7b-instruct` Q4_K_M）已可靠胜任的能力
1. **极低延迟的交互式工地打卡**：在 `768×576` 压缩载荷（`60–117 KB`）下，单次完整 HTTP + VLM + 空间孪生同步仅 **`1.89s–3.25s`**（均值 `2.51s`），比同机 27B VLM（`~41.8s`）快约 **16.7 倍**，已达到小程序/后台实时巡检打卡体验。
2. **工序识别与防幻觉基础遵循**：3/3 正确识别 `mep / waterproof / carpentry`，在视野未覆盖的检查项上能够诚实输出 `not_visible`；能够检出画面主矛盾（强弱电紧贴间距不足、厨房黄色燃气管明装）。
3. **诚实降级与多租户安全闭环可靠**：Run 1 中遇到 `ValidationError` 时未崩溃、未伪造 AI 结论，透明降级为 `checklist_fallback`；已发布巡检及实拍照片对所属业主可见（`200`）、对跨客户严格不可见（`404`）。

### 5.2 实测暴露的 7B 局限（27B / 72B 更强 VLM 与后端规则可显著改善）
1. **细粒度次生隐患召回不足与数值臆测**：
   - 在 `01-mep-conduits.jpg` 中，7B 抓住了主隐患「强弱电间距不足」，但漏掉了肉眼清晰可见的 3 项重要规范问题：**① 强弱电交叉处完全未包锡箔纸屏蔽；② 白色 PPR 给水管与红蓝电管同槽紧贴；③ 红色双联 86 接线底盒敞口无成品保护盖**。同时模型将肉眼仅 ~10–20mm 的紧贴间距口头估成 `"仅为200mm"`（7B 缺乏可靠物理标尺估计，应禁止在无参照物时编造毫米数）。
2. **房间进度与隐蔽工程状态校准漂移**：
   - `02-bathroom-waterproof.jpg` 处于防水闭水阶段（全屋流程基准约 `55–65%`），但 7B 将「防水涂刷完成」误解为整间主卫 `estimated_progress_pct=100`，导致空间孪生将主卫进度拉满至 `100%`（`completed_rooms +1`）。
   - `02-bathroom-waterproof.jpg` 与 `03-kitchen-tiling-gas.jpg` 中，7B 对已有 `in_progress` 的隐蔽系统输出了 `status="planned"`，造成状态轻微回退；且厨房将燃气管备注归到了 `water_supply` 而非 `gas` 类型。
   - **正面保护验证**：厨房 `03-kitchen-tiling-gas.jpg` 模型保守估出 `30%` 时，`sync_inspection_to_spatial_plan` 的 `max(room.progress_pct, estimated_progress_pct)` 机制成功守住了原 `40%` 进度未发生回退。
3. **单次采样 Schema 稳定性波动**：Run 1 + Run 2 共 6 次真实 VLM 调用中出现 1 次（`16.7%`）Pydantic `ValidationError` 触发降级，原因是 `inspect_site_photo` 当前采用 `temperature=0.2` 且未接入 `provider.repair()` 一次自修复。

### 5.3 后续工程演进建议（供下一迭代参考）
1. **为 `inspect_site_photo` 接入 1-shot Schema 自修复 + `temperature=0.0`**：预计可将 7B 本地 VLM 的结构化解析一次成功率从 `83%` 提升至 `98%+`。
2. **在 `sync_inspection_to_spatial_plan` 增加阶段进度上界与隐蔽状态单调守卫**：例如 `waterproof` 阶段单次同步进度上限钳制在 `68%`；隐蔽系统状态按 `planned < in_progress < verified` 单调递增（仅 `issue` 可覆盖任意状态）。
3. **生产分层视觉路由**：日常每日打卡用本地 7B VLM 实现 `2.5s` 实时初检与工序归档；关键隐蔽验收节点（水电封槽前、48h 闭水前、竣工交付）自动升级至 **27B/72B 或云端强 VLM** 做细粒度多隐患全检（锡箔屏蔽、水电同槽、底盒保护盖、空鼓/缝隙对齐等）。
