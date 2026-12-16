# AI_VISION 家装多模态实测报告（2026-12-16）

- **视觉模型**：`qwen/qwen3.8-27b`（Windows 4070 Ti Super LM Studio `http://192.168.1.253:12345/v1`，`/api/v0/models` 报告 `type=vlm`、`quantization=Q4_K_M`、`loaded_context_length=2048`，设置 `reasoning_effort=none`）
- **协议探测验证**：`POST /v1/chat/completions` 发送 OpenAI 多模态 `image_url`（Base64 Data URL）协议探测通过（HTTP 200，耗时 `1461–1566 ms`，准确读出首张测试图标题「`家装半包工程预算报价单（初稿）`」）
- **测试素材**：**6** 张真实家装场景合成图文样本（`examples/vision/01-*.png` ~ `06-*.png`，960×600px，单张 `88.1–103.7 KB`，ground-truth 定义于 `examples/vision/vision_cases.jsonl`），覆盖报价单漏项与异常单价、水电隐蔽隐患标注图、闭水验收记录表、老房户型与承重墙改造草图、模糊条款增项确认单、竣工五维验收与 CMA 空气检测单
- **复现命令**：
  ```bash
  server/.venv/bin/python scripts/eval_vision.py --max-edge 640 --ai-max-tokens 900 --output-md docs/eval/vision-eval-20261216.md
  ```

---

## 1. 两轮真实 VLM 实测对照（`max_edge=640` 全量完成 vs `max_edge=768` 高清细节消融）

| 运行配置 | 结构化解析成功率 (`AnalysisResult`) | 用例综合通过率 | 关键视觉要点召回率 | 线索画像字段提取率 | 自动修复次数 | 平均耗时 (ms) | 图均 Token |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **基线诊断（优化前：`max_edge=960` / `max_tokens=5000` / 未压缩 `repair`）** | `0/6`（首图即截断/溢出） | `0.0%` | — | — | — | — | `2048`（溢出） |
| **实测 A（稳态全量：`max_edge=640` / `max_tokens=900`）** | **`100.0%` (`6/6`)** | **`66.7%` (`4/6`)** | **`76.9%` (`20/26`)** | **`100.0%` (`11/11`)** | `1`（成功） | `41876` | `1408` |
| **实测 B（高清细节：`max_edge=768` / `max_tokens=850` + 数值保留提示）** | **`83.3%` (`5/6`)*** | **`83.3%` (`5/6`)*** | **`80.8%` (`21/26`)**（已完成 5 图 **`21/21 = 100.0%`**） | **`81.8%` (`9/11`)**（已完成 5 图 **`9/9 = 100.0%`**） | `0` | `41802` | `1490`（已完成 5 图均值） |

> \* **诚实边界说明**：实测 B 前 5 张样本（`vis-01` ~ `vis-05`）连续取得 **5/5 通过、21/21（100.0%）关键视觉要点全命中、0 次修复**；但在第 6 张（`vis-06`）执行到 `30.6s` 时，远端 Windows LM Studio 将 `qwen/qwen3.8-27b` 卸载（状态变为 `not-loaded`）并返回 `HTTP 400 {"error":"terminated"}`。本报告如实计为 `5/6`，同时完整保留实测 A（`6/6` 全量跑完）作为稳态对照。

---

## 2. 逐张样本提取对比（实测 A：`max_edge=640` 全量 6/6 vs 实测 B：`max_edge=768`）

| 样本 ID | 家装场景 | 原图大小 | 实测 A (`640px`) 状态 / 要点 / Token | 实测 B (`768px`) 状态 / 要点 / Token |
| --- | --- | ---: | :---: | :---: |
| `vis-01-quotation-anomalies` | 报价单漏项与异常单价审核 | 93.5 KB | FAIL · `3/5`（缺 `280`/`60%`）· `1243 tok` | **PASS · `5/5`（全命中）· `1404 tok`** |
| `vis-02-mep-hidden-defects` | 水电隐蔽工程隐患标注图 | 103.7 KB | **PASS · `3/4`（缺 `左热右冷`）· `1358 tok`** | **PASS · `4/4`（全命中）· `1628 tok`** |
| `vis-03-waterproof-test-record` | 卫生间闭水验收记录表 | 88.1 KB | **PASS · `4/4`（全命中）· `1200 tok`** | **PASS · `4/4`（全命中）· `1453 tok`** |
| `vis-04-floorplan-loadbearing` | 老房户型尺寸与承重墙改造草图 | 96.7 KB | **PASS · `3/4`（缺 `拉直器`）· `1233 tok`** | **PASS · `4/4`（全命中）· `1485 tok`** |
| `vis-05-change-order-ambiguous` | 施工中期增项确认单（含模糊条款） | 89.7 KB | **PASS · `4/4`（全命中）· `1280 tok`** | **PASS · `4/4`（全命中）· `1478 tok`** |
| `vis-06-handover-air-inspection` | 竣工五维验收与 CMA 空气检测单 | 94.1 KB | FAIL · `3/5`（缺 `0.11`/`0.08`，触发 `repair` 成功）· `2135 tok` | ERROR · `HTTP 400 terminated`（LM Studio 卸载模型） |

---

## 3. 关键样本提取摘要（实测 B 前 5 张 + 实测 A 第 6 张）

- **`vis-01-quotation-anomalies`**（`768px` PASS `5/5`）：命中 `['按实结算', '280', '垃圾', '成品保护', '60%']`，准确提取 `108平米 / 20万 / 现代原木风` 与 `51,200元` 分项小计、地砖单价偏高、垃圾清运与成品保护漏项及首付 `60%` 风险，耗时 `36.8s`。
- **`vis-02-mep-hidden-defects`**（`768px` PASS `4/4`）：命中 `['80mm', '锡箔纸', '左热右冷', '0.8MPa']`，识别全部 3 类水电隐蔽隐患并产出 3 条封槽前整改任务，耗时 `54.1s`。
- **`vis-03-waterproof-test-record`**（`768px` PASS `4/4`）：命中 `['12', '48', '502', '物业']`，准确判定仅蓄水 12 小时且楼下 502 与物业未签字、严禁提前放水贴砖，耗时 `42.7s`。
- **`vis-04-floorplan-loadbearing`**（`768px` PASS `4/4`）：命中 `['承重', '开放式厨房', '岩板', '拉直器']`，识别 `92平 / 18-22万 / 北欧简约风` 与承重剪力墙拆改高危红线，耗时 `42.9s`。
- **`vis-05-change-order-ambiguous`**（`768px` PASS `4/4`）：命中 `['岩板', '吊顶', '展开面积', '未签字']`，提取全部 3 项中期变更及价格/工期模糊、业主未签字风险，耗时 `43.7s`。
- **`vis-06-handover-air-inspection`**（`640px` 完成 `3/5`，经 `repair` 一次校验通过）：命中 `['零火', '空鼓', '9500']` 及 `88平米 / 奶油风`，识别甲醛超标、厨房零火线反接、主卫 2 块墙砖空鼓与暂缓结清 9500 元尾款，耗时 `51.7s`。

---

## 4. 实测暴露的真实工程问题与通用修复

1. **视觉 Token + Prompt Schema 叠加导致 2048 窗口溢出与 `llama.cpp` Speculative Decoding 崩溃**
   - 优化前以 `max_edge=960` + `max_tokens=5000` 请求本地 2048 窗口的 `qwen/qwen3.8-27b` 时，分别触发 `finish_reason=length`（`tok=2048`）与 LM Studio 引擎错误 `speculative batch index 4 is not inside the current sub-batch [0, 4)`；触发 `repair()` 时因传入未压缩 `AnalysisResult.model_json_schema()` 与带文档 URL 的冗长校验报错，进一步导致 `HTTP 400 Context size has been exceeded`。
   - **通用修复**：
     - 在 `server/app/services/parsers.py` 实现 `prepare_image_for_vision()`（EXIF 方向校正 + RGBA 白底扁平化 + 按 `AI_VISION_MAX_EDGE` / `AI_VISION_MAX_BYTES` 自适应缩放压缩）；
     - 在 `server/app/services/agent.py` 实现 `_prompt_schema_json()` 紧凑 Schema 序列化并同步应用于 `analyze` 与 `repair`，同时对 `repair` 错误摘要去 URL 截断，并将多模态提示词优化为单行紧凑 JSON + 保留关键数值/单价/比例（实测 Prompt Token 由 `1160 → 864`，减少 **25.5%**；Completion Token 由 `659 → 270–361`）；
     - 在 `server/app/schemas.py` 为 `AnalysisResult.lead_profile` 增加前置清洗校验器，自动剔除模型遵循「未知值使用 null」指令输出的 `null`/空值字段，避免无谓触发 `repair()`；
     - 在 `server/app/tracing.py` 补充 `vision_disabled`、`invalid_image`、`payload_too_large`、`vision_unsupported` 细粒度错误分类，并在 `CallMetrics.vision` 记录每张图片的压缩前后尺寸、截断与损坏明细。
2. **分辨率与小字 OCR 召回权衡**：`640px` 下 14px 表格小字缩至 ~9px，导致 `vis-01`（`280`/`60%`）与 `vis-06`（`0.11`/`0.08`）偶发漏读数字；提升至 `768px` 并明确保留数值后，已完成 5 图的关键要点召回率由 `17/21 (81.0%)` 提升至 **`21/21 (100.0%)`**，同时生产环境默认 `AI_VISION_MAX_EDGE=1280`（配合 4096+ 上下文云端或本地 VLM 可兼顾高分辨率与充裕输出空间）。
