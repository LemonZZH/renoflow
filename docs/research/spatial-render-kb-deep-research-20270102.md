# RenoFlow 空间引擎、几何一致效果图与企业知识库绑定架构深度调研与演进设计报告

- **文档版本**：v1.0
- **编写日期**：2027-01-02
- **适用范围**：RenoFlow 工程演进排期（P0 / P1 / P2）、核心数据模型与 API 设计、高薪 AI 全栈架构答辩
- **事实边界声明**：
  - `[已核实代码现状]`：严格基于本地仓库 `/Users/zzh/Code/GitHub/renoflow` 源码静态审计结果（含文件路径、符号名与已暴露的真实缺陷）；
  - `[行业成熟实践]`：基于国内头部家装 SaaS（酷家乐/群核科技、三维家）、海外空间 AI 产品（Planner 5D、Maket.ai、Collov）及开源空间计算/扩散模型生态的成熟工程路线；
  - `[推荐落地设计]`：结合个人全栈开发者 + Mac mini M4 Pro / Windows RTX 4070 Ti Super (16GB VRAM) 本地算力 + 现有 `FastAPI + PostgreSQL/pgvector + Three.js + 小程序` 技术栈的高 ROI 演进方案。

---

## 核心架构定调（Executive Summary）

RenoFlow **不应该也不需要**与酷家乐/三维家正面拼“百万级 3D 模型库 + 云端路径追踪渲染农场”（算力与生态护城河不可逾越）。RenoFlow 真正的差异化护城河，在于打造**「家装公司能力与知识库约束的 AI 空间决策与可落地交付工作台（KB-Grounded Spatial Design & Feasibility Workbench）」**：

1. **解决“照骗”问题**：用 Three.js 视口实时捕获的 Clay/Depth/Wireframe 结构底图 + ControlNet/多图参考 + Style DNA 锚点 + VLM Render-to-BOM 反向核验，确保效果图与 3D 户型、家具布局、真实造价对齐；
2. **解决“画得出、装不了、报不准”问题**：将 RenoFlow 已经打磨成熟的 **RBAC + BM25/pgvector RRF 混合检索 + 确定性引用核验底座**（`server/app/services/rag/`）深度接入「方案生成 → 3D 空间编辑 → 效果图编译 → 报价审批」全链路，叠加**结构化工艺能力红线矩阵 + 分级供应链 SKU 库**，实现“超能力工艺自动拦截/降级、每条建议带 `[文档 p.x]` 可溯源引用、报价与 BOM 实时联动”。

---

## 一、行业对标与现状差距诊断

### 1.1 行业标杆五阶段工程实践对标 `[行业成熟实践]`

| 对标对象 | 户型图识别与导入 | 2D/3D 空间建模内核 | 约束求解与智能方案 | 几何一致效果图渲染 | 报价 / 施工图 / 生产闭环 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **酷家乐 / 群核科技**（AI 智能设计平台 + SpatialVerse） | 覆盖全国约 90% 主流楼盘真实户型库 + CAD/图片自动识别，3–5 分钟出全屋意向方案 | 参数化 BIM/半边拓扑墙体内核（支持任意多边形、梁柱、门窗洞口、定制柜参数化拆单） | 基于海量真实设计数据训练的空间大模型，支持单空间/多布局切换与企业库素材一键替换 | 云端物理渲染（光线追踪）+ AI 增强渲染混合管线；3D 相机机位与渲染画面像素级对齐 | 一键输出漫游全景、PPT、报价单，前后端打通直连定制工厂生产拆单 |
| **三维家** | CAD 图纸精准解析 + 区域户型库 | 工业级参数化柜体与硬装建模（偏向全屋定制与整装施工图） | 规则驱动 + 模板化整装套餐自动套用（强绑定企业主材包与定制工艺） | 云端 PBR 渲染 + 实时预览 | 强项在「设计即报价、设计即生产」，BOM 清单与施工图自动联动 |
| **Planner 5D** | 支持图片/PDF 上传转 3D 项目（付费档），但复杂户型仍需手动修墙 | 消费级 2D/3D 多边形房间编辑器 + 8,000–10,000+ 家具库 | Smart Wizard 自动排布 + AI Copilot 房间建议 | **行业典型反面教材**：同时塞入了“可测量的 3D 渲染”和“纯生成式 AI Studio 出图”，两者割裂，AI 出图常与 3D 户型脱节 | 仅 Pro 档支持 CAD 导出，无本土施工规范与真实报价/供应链闭环 |
| **Maket.ai** | 上传平面图/照片生成可编辑尺寸空间，或文本描述生成多套平面布局 | 面向室内设计师的轻量项目制画布，核心亮点是 **Lock What Stays**（锁定承重墙/保留家具，仅重设计其余区域） | 支持自然语言改图与多布局对比，支持 **BYOF**（上传客户实拍家具）与 **BYOM**（绑定材质库） | 基于实际空间尺寸与材质贴图生成照片级概念图，同一布局可快速切换多套 Palette 对比 | 侧重早期概念提案与客户分享链接，缺少中国家装水电隐蔽工程与工艺红线校验 |
| **Collov AI** | 侧重实拍毛坯/旧房照片直接重绘（Image-to-Image） | 弱 3D 几何建模，强 2D 语义分割与局部替换（Inpainting） | 基于风格标签与电商 SKU 视觉匹配 | ControlNet / 深度与边缘引导保留原房门窗透视，实现局部家具替换 | 偏向“效果图 → 电商买单”，缺少全屋结构拆改与工程量清单（BOQ） |
| **开源生态**（CubiCasa5K + Three.js + ComfyUI） | `CubiCasa5K` + `ResNet-UNet` 分割墙/门/窗 + `cv2.findContours` + Douglas-Peucker 矢量化；`ezdxf` 解析 CAD | Three.js 拉伸多边形墙体 + 门窗挖洞（CSG/ExtrudeGeometry）+ `.glb`/KTX2 轻量化模型 | LLM Function Calling + 确定性几何/规范约束求解器（OR-Tools / 规则引擎） | ComfyUI 编排 **Flux / SDXL + ControlNet (Depth/Canny/MLSD) + IP-Adapter** | 需自建 BOM/BOQ 计价引擎与 RAG 知识库核验闭环 |

### 1.2 RenoFlow 已核实代码现状与 6 大关键断层 `[已核实代码现状]`

通过对本地仓库核心服务文件的逐行审计，RenoFlow 已具备完整的工程骨架（FastAPI + PostgreSQL/pgvector + 6 规则空间校验器 + RRF 混合检索与引用核验），但距离「可交付家装设计工作台」存在 **6 个明确断层**（含 2 处已核实的真实代码漂移缺陷）：

#### 断层 1：空间几何停留在「轴对齐矩形（AABB）」，缺失门窗洞口与建筑结构要素
- **代码证据**：`server/app/services/floorplan_importer.py` 中 `_TEMPLATES` 仅包含 4 套硬编码矩形拓扑（55㎡ / 88㎡ / 108㎡ / 132㎡），且 `_try_vlm_extract_rooms()` 要求 VLM 输出的 JSON 仅包含 `{id, name, room_type, x, z, width, depth}`。
- **工程影响**：
  - 无法表达真实住宅中占比极高的 **L 型客厅、异形玄关、斜切阳台、飘窗**；
  - 缺少 **门洞（开启方向与半径）、窗洞（采光面与窗台高度）、承重墙/剪力墙、烟道、排污立管、燃气立管** 的空间坐标；
  - `spatial_validator.py` 的 6 条规则（`OUT_OF_BOUNDS`、`ITEM_OVERLAP`、`WALKWAY_CLEARANCE`、`APPLIANCE_CLEARANCE`、`GAS_SAFETY_REDLINE`、`WALL_DEMOLITION_SAFETY`）虽然扎实，但因为缺少承重墙与门窗数据，只能靠房间类型（如 `balcony`/`kitchen`/`bathroom`）做粗粒度推断，无法真正判断“衣柜是否挡住窗户”或“拆墙是否碰到承重剪力墙”。

#### 断层 2：Catalog SKU 与导入/改图模块的硬编码 ID 漂移（已核实真实 Bug）
- **代码证据**：对比 `catalog.py`（共 31 个静态 SKU：7 家电 + 15 家具 + 5 定制柜 + 4 硬装预设）与 `floorplan_importer.py`、`spatial_copilot.py`，发现多处硬编码 ID 不一致：
  - `floorplan_importer.py` 的 `_HARD_FINISH_PRESET_BY_TYPE` 引用 `"hf-cream-wood"`、`"hf-wet-microcement"`，而 `catalog.py` 实际注册的是 `"finish-warm-wood-cream"`、`"finish-wet-microcement"` → 导致 `get_catalog_item()` 返回 `None`，静默回退到 `_build_hard_finish_dict` 默认值；
  - `floorplan_importer.py` 的 `_DEFAULT_SKUS_BY_TYPE` 引用 `"bed-queen-180"`、`"desk-study"`、`"bookcase-tall"`、`"cab-bath-vanity"`，而 `catalog.py` 实际是 `"bed-180"`、`"study-desk"`、`"cab-bookcase-full"`、`"cab-vanity"` → 导致户型导入后**主卧没有床、书房没有书桌和书柜、卫生间没有浴室柜**（被 `if not sku: continue` 静默跳过）；
  - `spatial_copilot.py` 的 `_SKU_SYNONYMS` 同样引用了不存在的 `"bathtub-soaking"`（实际 `"bathtub-set"`）、`"floor-lamp-warm"`（实际 `"floor-lamp-arc"`）以及上述 4 个旧 ID → 用户说“主卧加一张大床”或“卫生间加浴缸”时快路径完全失效。
- **根因**：SKU 元数据硬编码在 Python 内存元组且缺少启动期/单测级外键一致性校验（Single Source of Truth 缺失）。

#### 断层 3：效果图生成几何约束脆弱、跨房间一致性仅靠文本复述、缺少渲染后自检
- **代码证据**：`server/app/services/render_studio.py`
  - 虽已实现 `snapshot_b64` 传入 `_call_openai_image_edits_api()`（`/images/edits`），但当 `ai_image_edit_mode == "auto"` 且上游返回 `{400, 404, 405, 422, 501}`（`_EDITS_FALLBACK_STATUSES`）时，会自动降级为纯文生图 `_call_openai_image_api()`（`text_to_image_fallback`），且没有任何 Depth/Canny/Wireframe 结构控制信号，极易出现“3D 窗户在右、效果图画在左”；
  - `_STYLE_EN_HINTS` 仅 6 条硬编码英文短语，无负向提示词（Negative Prompt），无造价档次约束，极易出现“18 万预算画出 80 万微水泥弧形大宅”；
  - 跨房间一致性（`style_reference`）仅把参照房间的 `floor_material / wall_finish / style_palette` 文本拼接进 Prompt，没有视觉参考图（IP-Adapter / Multi-Image Reference）锚定；
  - 生成图片后直接落盘返回，**零 VLM 反向质检**，无法拦截画错材质、漏画选定家电或幻觉出违规工艺。

#### 断层 4：效果图/空间方案与现有高成熟度 RAG 底座完全割裂
- **代码证据**：`server/app/services/rag/` 已经具备生产级 RAG 底座：
  - `retrieval.py`：租户+角色 RBAC 权限过滤（`permitted_documents`）、BM25 + pgvector/SQLite 向量双路召回、RRF 融合（`rrf_k=60.0`）、外置 Cross-Encoder Rerank + 内置 min-max 校准 Rerank（`_builtin_rerank`）；
  - `citations.py`：生成前确定性相关性门控（`assess_retrieval_grounding`）、拒答检测（`detect_refusal`）、生成后确定性引用核验（`verify_citations` 精确核对 `[文档标题 p.页码]`）；
  - `examples/kb/`：已有 18 篇施工工艺/水电/防水/报价审核/质保 Markdown 规范。
- **核心断层**：
  1. `render_studio.py`、`spatial_copilot.py`、`floorplan_importer.py` **完全没有调用** RAG 底座；
  2. 现有 18 篇 KB 全部是“通用施工验收与避坑规范”，**缺少家装公司最核心的 4 类业务知识**：公司设计风格库（Stylebook）、施工工艺能力红线矩阵（Craft Capability Matrix）、分级主材供应链 SKU 库、历史完工案例库。

#### 断层 5：NL 空间改图仅支持单步命令，缺少“业主画像 → 多方案约束求解”能力
- **代码证据**：`spatial_copilot.py` 的 `execute_spatial_ai_command()` 仅支持 6 种原子指令（`demolish_wall`、`restore_wall`、`set_floor_material`、`add_item`、`remove_item`、`resize_room`），且 `add_item` 直接把新家具坐标硬放在房间中心 `(target["x"], target["z"])`，很容易与已有家具碰撞触发 `ITEM_OVERLAP`。
- **业务断层**：真实谈单场景中，业主往往提供的是模糊画像（“98㎡ 老房、预算 18 万、两大一小加一只猫、想要原木风、收纳多”），需要系统一次输出 **2–3 套有明确取舍与公司能力背书的差异化方案**，而不是让客户一句句口头摆家具。

#### 断层 6：预算引擎缺少档次分层、工艺加价、主材损耗与供应链约束
- **代码证据**：`spatial_budget.py` 的 `compute_room_budget_yuan()` 采用 `area_sqm * hard_unit * scale + sum(catalog_items)` 线性叠加，且 `spatial_copilot.py` 修改地材时仅改了 `hf["floor_material"]` 文本，**并未更新 `hf["unit_price_per_sqm"]`**（导致把普通地砖换成大理石后，房间预算几乎不变！）。
- **业务断层**：缺少拆改费、工艺加价（如微水泥基层防裂、大板薄贴、无主灯满吊顶）、主材损耗率（瓷砖 5–8%、木地板 5%）、管理费/税金以及与公司合作品牌供货周期的联动。

---

## 二、户型图识别 & 2D/3D 空间引擎演进路线

> 目标：从“轴对齐矩形积木”渐进演进到“可施工级空间孪生（Construction-Ready Spatial Twin）”，同时保证前端 Three.js 轻量流畅。

### 2.1 户型图识别三层流水线：从“纯 VLM 猜坐标”到“CV 几何 + VLM 语义 + 标尺标定” `[推荐落地设计]`

纯 VLM 直接输出房间 `(x, z, w, d)` 的致命伤在于**空间量纲幻觉**（墙体不对齐、长宽比漂移、漏掉烟道与门窗）。推荐采用 **3 阶段混合解析流水线**：

```mermaid
flowchart LR
    A["上传户型图 / CAD(DXF) / SVG"] --> B{"格式分流"}
    B -->|DXF / SVG| C["ezdxf / SVG 矢量解析<br/>直接提取闭合多边形+图层"]
    B -->|JPG / PNG / WebP| D["双通道解析"]
    subgraph D["双通道解析（本地 4070 Ti Super / 云端）"]
        D1["CV 分割通道<br/>CubiCasa5K ResNet-UNet<br/>墙体/门/窗像素掩码"]
        D2["VLM 语义通道<br/>房间名/功能/粗黑承重墙<br/>烟道/排污立管/尺寸标注 OCR"]
    end
    D1 --> E["几何后处理<br/>形态学闭运算 → findContours<br/>Douglas-Peucker → 曼哈顿正交对齐"]
    D2 --> F["三优先级比例尺标定<br/>1. 图面毫米标注 OCR<br/>2. 已知套内总面积反推<br/>3. 标准门洞宽度先验(900mm)"]
    C --> G["拓扑图融合与校验<br/>共用墙归并(240/120mm) + 门窗挂墙"]
    E --> G
    F --> G
    G --> H["SpatialPlan v2 JSON<br/>Polygon + Walls + Openings + Structural"]
```

#### 关键工程细节
1. **三优先级比例尺标定（Scale Calibration）**：
   - **P1（最高精度）**：VLM/OCR 提取图面明确标注的开间/进深毫米数（如客厅标注 `4200`、`3800`），与对应墙段像素长度求中位数比例尺 `px_per_meter`；
   - **P2（面积反推）**：若图面无尺寸标注但用户填写了 `target_area_sqm`（套内面积，若为建筑面积需按 `0.78–0.82` 得房率提示换算），按多边形总像素面积反推 `px_per_meter = sqrt(total_px_area / target_area_sqm)`；
   - **P3（门洞先验兜底）**：检测到的入户门洞宽按 `0.95m`、卧室门洞按 `0.85m`、厨卫门洞按 `0.75m` 做加权最小二乘标定，并在 UI 标注“估算尺寸，请量房复尺”。
2. **关键工程要素识别（可施工级必备）**：
   - **承重墙 / 剪力墙**：户型图中通常表现为实心粗黑线条（像素厚度 ≥ 1.8× 普通隔墙）；在 `walls[]` 中强制标记 `is_load_bearing: true`，进入 `spatial_validator.py` 拆改硬拦截；
   - **烟道 / 排污立管 / 燃气立管**：VLM 定位厨卫角落的带叉方框（烟道）、圆点（立管）或文字标注（“烟”、“燃”、“管井”），写入 `structural_elements[]`，用于限制橱柜/浴缸摆放与燃气明装红线校验；
   - **门窗洞口**：记录所在墙体 ID、沿墙偏移 `offset_m`、洞口宽度 `width_m`、离地窗台高 `sill_height_m`（窗台 < 0.6m 为飘窗/落地窗，禁止摆放高柜/电视柜）、门扇开启方向 `swing_dir`（校验门后碰撞）。
3. **渐进式几何内核升级（向后兼容现有 AABB）**：
   - **阶段 1（兼容扩展）**：保留现有 `SpatialRoom` 的 `x, z, width, depth` 作为外接包围盒（Bounding Box），新增可选字段 `polygon: list[tuple[float, float]] | None`（逆时针世界坐标顶点）、`walls[]`、`openings[]`、`structural_elements[]`、`ceiling_height_m`（默认 2.8m，支持老房 2.55m 实测值）；
   - **阶段 2（多边形与 DXF 导入）**：后端引入纯 Python 库 `ezdxf` + `shapely`，支持设计师直接上传毛坯房 CAD（`.dxf`）提取闭合房间多边形与门窗块（Block），用 `shapely` 替换现有 `spatial_validator.py` 中的手写矩形碰撞算法，天然支持 L 型/凹多边形房间与家具 OBBox（旋转包围盒）碰撞。

### 2.2 Three.js 3D 展示引擎：轻量与真实感的混合架构 `[推荐落地设计]`

在 Web 端与微信小程序 WebView/原生环境下，3D 场景必须兼顾 **首屏加载 < 3 秒** 与 **接近酷家乐的材质光影可信度**：

1. **硬装程序化 PBR（Procedural PBR）**：
   - 墙体、地面、顶面不使用重型外部模型，全部由 `ExtrudeGeometry`（支持多边形与门窗挖洞）动态生成；
   - 为公司主推地材/墙材准备 15–20 套 **512×512 无缝平铺（Tileable）PBR 贴图集**（`albedo + normal + roughness`，WebP 格式，单套 < 120KB），切换地材时实时替换材质并联动重算单价。
2. **精选低模 `.glb` + Draco + KTX2 软装资产库**：
   - 针对 `catalog.py` 中的 27 个高频家具/家电/定制柜 SKU，制作或精选统一真实比例（1 unit = 1m）、原点归底中心（Pivot at Bottom-Center）的低模 `.glb`（单模型面数控制在 3k–12k Tris）；
   - 使用 `gltf-transform` 管线做 **Draco 几何压缩 + KTX2/Basis Universal 纹理压缩**，单模型体积压至 **150KB–400KB**；
   - 餐椅、射灯、筒灯、拉手等重复构件使用 `THREE.InstancedMesh` 合批渲染，Draw Call 控制在 60 以内。
3. **空间照明与相机机位锁定（Camera Rig for Rendering）**：
   - 使用轻量化室内 HDR/EXR 烘焙 `PMREMGenerator` 环境光，叠加按窗洞朝向生成的 `DirectionalLight`（柔和自然窗光）与室内 3500K `RectAreaLight` / `PointLight` 氛围光；
   - **为效果图服务的机位锁定**：每个房间自动生成 2–3 个标准建筑摄影机位（`fov = 42°–48°` 对应 24–28mm 广角、相机高 `1.45m`、水平平视防止竖线畸变），并将相机矩阵 `(position, target, fov)` 持久化到 `RoomRender.spec_json.camera_rig`；
   - **多通道离屏抓图（Multi-Pass Snapshot）**：点击“生成效果图”时，前端离屏渲染并上传 2 张轻量图（1024×683 WebP/PNG）：
     - `clay_snapshot`：白模素模 + 清晰门窗/墙体/家具边缘线（去除干扰色，突出空间结构）；
     - `depth_snapshot`：通过 `THREE.MeshDepthMaterial` 渲染的 16-bit/8-bit 归一化深度图（直接喂给 ControlNet Depth，比再用 MiDaS/DepthAnything 估深更精准 10 倍，因为是真 3D 几何深度！）。

---

## 三、效果图生成：几何一致 + 全屋风格统一 + 所见即所得

> 核心目标：彻底消灭“3D 窗户在右、效果图画在左”和“预算 18 万画出 80 万微水泥弧形大宅”的“照骗”顽疾。

### 3.1 分阶段几何一致渲染架构 `[推荐落地设计]`

```mermaid
flowchart TB
    subgraph FE["前端 Three.js 视口"]
        S1["锁定建筑机位 Camera Rig<br/>24mm 移轴平视 / 360° 中心点"]
        S2["离屏导出多通道底图<br/>Clay 结构图 + True Depth 深度图 + Semantic Color Mask"]
    end

    subgraph KB["公司知识库 & 方案编译器"]
        K1["Company Stylebook<br/>风格色板/禁用元素/实景锚图/负向词"]
        K2["Approved Catalog & Tier<br/>锁定 SKU 材质 + 造价档次约束"]
        K3["Style DNA Anchor<br/>主空间已过审参考图 + 色温/木纹锁"]
    end

    subgraph GEN["双路由渲染引擎"]
        G1["路线 A（云端高可用 / P0）<br/>支持多图参考的图像编辑模型<br/>Clay底图 + Style锚图 + 强结构Prompt"]
        G2["路线 B（本机 4070 Ti Super / P1）<br/>ComfyUI Headless Worker<br/>Flux.1-dev(FP8)/SDXL + ControlNet Depth(0.75)<br/>+ Canny/MLSD(0.4) + IP-Adapter(Style DNA)"]
    end

    subgraph GUARD["VLM Render-to-BOM 质检门控"]
        V1["对比：Clay底图 vs 生成效果图 vs Room BOM + 工艺红线"]
        V2{"评分 ≥ 75 且 0 红线违例?"}
        V3["通过 → 标为 verified_draft<br/>待设计师审批发布"]
        V4["未通过 → 记录偏差原因<br/>自动调高 ControlNet 权重重试(≤1次) 或 标为 needs_review"]
    end

    S1 --> S2 --> G1
    S2 --> G2
    K1 --> G1 & G2
    K2 --> G1 & G2
    K3 --> G1 & G2
    G1 & G2 --> V1 --> V2
    V2 -->|是| V3
    V2 -->|否| V4
```

### 3.2 关键技术设计拆解

#### 1. 3D 视口抓图引导（Clay + True Depth → ControlNet / 多图参考）
- **P0 阶段（云端 API 快速止血）**：
  - 保留 `render_studio.py` 的云端接口，但**取消静默降级**：当 `/images/edits` 失败回退为文生图时，必须在 `spec_json.geometry_lock_status` 标记为 `"unverified_t2i_fallback"`，前端显式提示“当前模型不支持底图结构锁定，仅供参考风格意向”；
  - 引入 **造价档次视觉约束词（Budget-Tier Visual Guardrails）** 与 **负向提示词（Negative Prompt）**：例如 `tier == "lite"`（≤ 1,200 元/㎡）时，Prompt 明确约束“标准平顶/极简双眼皮边吊、常规 800×800 瓷砖或强化复合地板、普通成品木门”，负向词明确排除 `curved microcement walls, double-height luxury villa, seamless invisible doors, cantilevered marble staircase, chandelier`。
- **P1 阶段（本机 RTX 4070 Ti Super 16GB VRAM 黄金管线）**：
  - 16GB 显存完全足以本地高速运行 **SDXL + ControlNet Union (Depth + MLSD) + IP-Adapter Plus**（单张 1344×896 约 5–8 秒）或 **Flux.1-dev (FP8/NF4) + Flux ControlNet Depth + Flux Redux**（单张约 12–18 秒）；
  - **为什么 Three.js True Depth 吊打普通图生图**：普通 I2I 依赖扩散模型自己猜透视，经常把门画成柜子；而 Three.js 直接渲染的精确 `DepthMap` 配合 ControlNet Depth（`strength = 0.72–0.82`）+ 线条图 ControlNet MLSD/Canny（`strength = 0.35–0.45`），可以把**每一扇窗、每一面墙转角、沙发与电视柜的相对位置与比例**死死钉在像素坐标系里；
  - 后端通过异步队列（FastAPI BackgroundTask / PostgreSQL `render_jobs` 表 + 本机 Worker 轮询）调用 ComfyUI HTTP API，避免阻塞主业务线程。

#### 2. 全屋多空间一致性（Style DNA Anchor）
当前 `render_studio.py` 的 `style_reference` 仅把文字字段拼进 Prompt，跨房间色温与木色仍会漂移。升级为 **视觉 + 参数双锚定 `StyleDNA`**：
- **主空间定调**：先渲染并审批项目的主视觉空间（通常是 `living-dining` 客餐厅）；
- **生成 `StyleDNA` 锚点**：提取该过审效果图的：
  1. 视觉参考图路径（喂给 IP-Adapter Style-Only 模式，`weight = 0.55–0.65`，只迁移材质/色调/光感，不迁移客餐厅的家具布局！）；
  2. 锁定结构化参数：`wood_tone_hex`（如浅白橡 `#D4B595`）、`wall_paint_code`（如立邦杏子灰 `#EFE5D8`）、`lighting_kelvin`（`3500K`）、`trim_language`（极窄无框/6cm 同色踢脚线）；
- **跨空间继承**：渲染主卧、次卧、厨房、阳台时强制挂载同一个 `StyleDNA`，实现“客餐厅和卧室一看就是同一套房”。

#### 3. 渲染后自检（VLM Render-to-BOM Consistency Guard）
效果图生成后，不能直接推给业主。新增 `audit_room_render(render, clay_snapshot, room_bom, craft_redlines)` 服务，调用 VLM（如 Qwen2.5-VL / GPT-4o / Gemini Vision）输出严格 JSON 质检报告：

| 核验维度 | 权重 | 检查逻辑 | 典型拦截案例 |
| :--- | :--- | :--- | :--- |
| **几何结构一致度** | 40% | 对比 `clay_snapshot` 与效果图：门窗数量/左右方位、墙体拐角、主家具相对方位是否一致 | 3D 窗户在右侧，效果图画到了正面背景墙 |
| **主材与 SKU 覆盖度** | 30% | 核对 `room.hard_finish`（地材/墙面/吊顶）及核心 `catalog_items` 是否忠实呈现 | BOM 选的是人字拼木地板+双开门奶油冰箱，效果图画成了冷灰大理石+黑色单门冰箱 |
| **工艺与预算红线核查** | 30% | 对照公司 `Craft Capability Matrix` 与 `budget_tier`，检测是否出现禁做工艺或严重超预算元素 | 公司不承接全屋微水泥，但效果图墙地一体全是微水泥；或 15 万预算画出了复杂弧形石膏挑空与隐形门 |

- **门控策略**：综合分 `>= 75` 且 `redline_violations == 0` 标记为 `audit_status = "passed"`；否则自动触发最多 1 次“收紧 ControlNet 权重 + 追加纠偏负向词”重试，若仍不通过则标为 `needs_review` 并高亮具体偏差点交由设计师处理。

---

## 四、核心护城河：公司设计基因与施工能力知识库（KB-Grounded Design & Feasibility）

> 直接回应核心业务诉求：**“效果图、装修方案建议要有知识库支持，要符合家装公司的设计风格和装修能力”**。

### 4.1 架构原则：为什么必须采用「结构化约束表 + RAG 混合检索」双引擎？ `[推荐落地设计]`

很多团队把所有风格、价格、工艺红线全部扔进 Markdown 靠纯向量 RAG 检索，在工程上必然翻车：
- **纯 RAG 的死穴**：无法做精确数值比较（如 `ceiling_height_m 2.52 < 2.65`、`budget 180000 < 215000`），也无法保证“严禁承接微水泥”这条红线 100% 被 Top-5 召回；
- **纯规则表的死穴**：无法承载丰富的设计语境、施工避坑细节、历史完工复盘与可溯源文档引用。

因此，RenoFlow 的最佳实践是 **双引擎协同**：
- **硬红线、单价、尺寸、档次、审批状态** → 存 **PostgreSQL 结构化业务表**（100% 确定性过滤与计算）；
- **设计理念、施工工艺规范、收口细则、历史案例复盘** → 复用现有 `KnowledgeDocument` / `KnowledgeChunk` + **BM25 + pgvector RRF 混合检索 + `verify_citations()` 确定性引用核验**。

### 4.2 四层「公司设计基因与施工能力知识库」数据建模

#### Layer 1：公司设计风格库（Company Stylebook）
取代 `render_studio.py` 中 6 条硬编码 `_STYLE_EN_HINTS`，按租户（`organization_id`）维护公司主推的 4–6 套标准风格包：
- **结构化字段**：`style_code`、`name`（如“暖系原木奶油风”）、`applicable_tiers`（适用预算档次）、`color_ratio_json`（60% 主色 / 30% 辅色 / 10% 点缀色 HEX）、`default_hard_finish_ids`、`banned_visual_elements`（禁用元素清单）、`prompt_template_en`、`negative_prompt_en`、`reference_image_asset_ids`（公司真实完工样板间图，作为 IP-Adapter 锚点）；
- **同步入库 RAG**：每套风格包同步生成一份标准 Markdown 风格手册入 `knowledge_documents`（`source_type="stylebook"`），让 AI 输出方案建议时可直接引用 `[公司风格库-原木奶油风 p.1]`。

#### Layer 2：施工工艺能力边界（Craft Capability Matrix）
定义家装公司真实班组的施工能力红线，采用 **三态能力分级**：
- `supported`：标准班组常规承接，无额外门槛；
- `conditional_surcharge`：满足前置条件可承接，需明确加价与工期增量；
- `unsupported_blocked`：公司不具备资质或售后风险过高，**严禁承接**，必须配置 `fallback_craft_code`（自动降级替代方案）。

**典型公司工艺能力红线示例表**：

| 工艺项 (`craft_code`) | 能力级别 | 硬前置条件 / 红线表达式 | 造价/工期影响 | 自动降级替代方案 (`fallback`) | 知识库依据 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `microcement_seamless`（全屋无缝微水泥） | `unsupported_blocked`（多数中小装企） | 无防开裂特种基层资质；售后开裂率高 | — | 自动降级为「600×1200 / 750×1500 微水泥质感哑光柔光砖 + 同色环氧彩砂美缝」 | `[公司工艺能力矩阵 p.2]` |
| `flat_ceiling_no_main_light`（无主灯满吊大平顶） | `conditional_surcharge` | `ceiling_height_m >= 2.65`（扣完 12–15cm 吊顶后净高 ≥ 2.50m） | +¥260/㎡，+4 天 | 当层高 `< 2.65m` 时，自动降级为「极简双眼皮边吊 + 明装极窄磁吸轨道/防眩吸顶主灯」 | `[07-木工吊顶龙骨与抗裂防变形规范 p.1]` |
| `open_kitchen_gas`（开放式厨房通燃气） | `conditional_surcharge` | 需当地燃气公司审批或加装联动封闭移门 | 移门 +¥6,800 | 若客户不愿装移门且不改电陶炉，阻断拆改客厅-厨房隔墙 | `[04-水电点位规划与强弱电布管规范 p.2]` |
| `old_house_load_bearing_cut`（老房承重墙/烟道/燃气立管拆改） | `unsupported_blocked` | 绝对红线，禁止任何拆改或暗埋封死 | — | 保留原位，改为定制柜包覆检修口或装饰化处理 | `[12-老房拆除结构加固与隐患排查 p.1]` |
| `wet_zone_wood_floor`（厨卫湿区铺实木地板） | `unsupported_blocked` | `room_type in ('bathroom', 'kitchen')` | — | 自动降级为 R11 防滑木纹砖/防滑哑光砖 + 1800mm 淋浴区防水 | `[05-厨卫阳台防水细节与防渗漏治理 p.1]` |
| `large_tile_900x1800`（900×1800 大板薄贴） | `conditional_surcharge` | 须使用 C2 级瓷砖胶薄贴 + 基层找平误差 ≤3mm | 人工辅料 +¥140/㎡ | 当预算档次为 `lite` 时，建议降级为 750×1500 常规柔光砖 | `[06-瓷砖铺贴工艺与美缝收口标准 p.2]` |

#### Layer 3：主材与供应链 SKU 库（Approved Catalog & Tiering）
将 `catalog.py` 升级为租户级 DB 表 `catalog_skus`（保留内存 seed 作为默认初始化数据），彻底解决 SKU ID 漂移问题：
- 新增维度：`tier`（`lite` 轻享 / `standard` 标准 / `bespoke` 高定）、`brand`（公司真实合作品牌）、`cost_price_yuan`（内部成本价，RBAC 仅 `staff_internal` 可见）、`retail_price_yuan`（面客价）、`waste_rate_pct`（损耗率，如瓷砖 6%、地板 5%）、`lead_time_days`（供货周期，定制柜 35–45 天，联动工期排布）、`craft_dependencies`（关联的工艺能力码）、`is_active`（下架停售自动不可选）。

#### Layer 4：历史完工案例库（Completed Case Memory）
建立公司真实完工项目案例库（初期可用 10–15 份脱敏标准样板案例做 Seed），同时存结构化检索标签（`area_sqm`, `layout_type`, `budget_yuan`, `style_code`, `persona_tags: ["有娃", "养宠", "老房", "在家办公", "适老"]`）和 Markdown 复盘全文（含平面改造亮点、最终结算价 vs 初始预算、施工避坑复盘），入现有 RAG 索引（`source_type="completed_case"`），在生成方案时作为 **Few-Shot 真实参考** 召回。

### 4.3 KB-Grounded 智能方案生成流水线（RAG + Constraint Solver + Human Approval） `[推荐落地设计]`

```mermaid
sequenceDiagram
    autonumber
    participant U as 设计师 / 业主画像
    participant API as Proposal Orchestrator
    participant DB as 结构化约束引擎<br/>(Stylebook/Craft/SKU)
    participant RAG as 现有 RRF 混合检索<br/>(retrieval + citations)
    participant LLM as 方案生成 LLM
    participant VAL as 确定性校验器<br/>(Solver + SpatialValidator)
    participant APP as 人工审批流<br/>(设计师确认)

    U->>API: 提交画像(面积/预算/层高/人口/习惯/户型)
    par 双路知识召回
        API->>DB: 筛选匹配档次的 Stylebook + Craft红线 + 合法 SKU
        API->>RAG: retrieve_chunks(工艺规范 + 同画像历史完工案例)
    end
    RAG-->>API: Top-K 原文片段 + assess_retrieval_grounding() 门控
    API->>LLM: 注入约束上下文 + Few-Shot 案例，生成 2-3 套差异化方案 JSON
    LLM-->>API: 方案草案(设计建议+引用标注+SpatialPatch+选品)
    API->>VAL: 1. verify_citations() 核验所有 [文档 p.x] 出处<br/>2. 工艺红线扫描 → 越界项自动拦截/降级并附原因<br/>3. 应用 SpatialPatch → validate_spatial_plan() 几何合规校验<br/>4. 计算精确分项 BOQ(硬装+定制+软装+工艺加价+损耗)
    VAL-->>API: 可落地多方案对比包(含合规分/拦截日志/报价偏差)
    API->>APP: 写入 DesignProposal(status=pending_review)
    APP-->>U: 设计师审阅/微调/批准 → 同步更新 3D 方案并解锁效果图渲染
```

#### 差异化方案输出示例（以“98㎡ 老房三居、预算 18 万、层高 2.52m、两大一小+养猫、偏好原木风”为例）
1. **方案 A：实用收纳优先（预算贴底线，约 ¥16.8 万）**
   - 核心取舍：主卧+次卧通顶免拉手衣柜最大化收纳，采用 `lite/standard` 混搭主材（猫抓布沙发 + 耐磨柔光砖通铺），保留原厨房隔墙避免燃气审批与移门增项；
   - **自动能力边界拦截记录**：业主提及“想要无主灯大平顶和卫生间微水泥”，系统自动触发 2 条拦截：
     - `flat_ceiling_no_main_light`：实测净层高 `2.52m < 2.65m` `[07-木工吊顶龙骨与抗裂防变形规范 p.1]` → 自动降级为极简双眼皮边吊 + 3500K 明装防眩射灯（省 ¥4,200）；
     - `microcement_seamless`：公司暂不承接全屋无缝微水泥 `[公司工艺能力矩阵 p.2]` → 自动降级为 600×1200 防滑微水泥柔光砖 + 1800mm 淋浴区双层防水 `[05-厨卫阳台防水细节与防渗漏治理 p.1]`。
2. **方案 B：社交公区优先（客餐厨一体化，约 ¥18.4 万）**
   - 核心取舍：打通客厅与次卧/厨房非承重隔墙（附带联动透明极窄移门以满足燃气通气要求 `[04-水电点位规划与强弱电布管规范 p.2]`），放大公区活动面与采光，配置岛台餐桌一体。
3. **方案 C：亲子与养宠安全优先（约 ¥17.9 万）**
   - 核心取舍：全屋 ENF 级板材 + 零 VOC 环保漆 `[16-室内环保空气治理与竣工验收标准 p.1]`，圆角实木餐桌 + 防抓耐磨科技布沙发 + 卫生间 R11 级防滑砖 + 阳台洗烘与猫砂盆专属排风通风位，参考历史完工案例 `[完工案例-95平两娃养宠原木三居 p.1]`。

每套方案点击「采纳草案」后，直接下发确定性 `SpatialPlan` 变更集、重新跑通 `validate_spatial_plan()` 并生成分项 BOQ，进入设计师审批流。

---

## 五、分阶段落地路线图（P0 / P1 / P2）、关键 Schema/API 草案与面试叙事价值

### 5.1 投入产出比最高的三阶段排期 `[推荐落地设计]`

结合**单人全栈 + Mac mini M4 Pro（开发/联调）+ Windows RTX 4070 Ti Super 16GB（本地推理/生图 Worker）**的真实资源条件：

#### P0：1 周内可闭环上线（止血修复 + KB-Grounded 方案与渲染 MVP）
- **Day 1（止血修复 & 单一事实源）**：
  - 修复 `floorplan_importer.py` 与 `spatial_copilot.py` 中 6+ 处与 `catalog.py` 漂移的 SKU/HardFinish ID，并新增单元测试 `test_catalog_referential_integrity()` 永久杜绝漂移；
  - 修复 `spatial_copilot.py` 切换地材时未联动更新 `unit_price_per_sqm` 与新加家具坐标盲目放房间中心的问题（改为复用 `_place_non_overlapping_skus` 碰撞避让放置）。
- **Day 2–3（四层公司知识库 MVP）**：
  - 在 `examples/kb/` 新增 4 份公司级标准文档：`19-公司设计风格库Stylebook.md`、`20-公司施工工艺能力边界矩阵.md`、`21-主材分级供应链选型手册.md`、`22-历史完工案例与避坑复盘.md`，自动被 `seed_builtin_kb()` 纳入现有 RRF 混合检索；
  - 新增轻量化结构化配置表/JSON（`company_stylebooks`、`craft_capabilities`、扩展 `catalog_skus` 档次与损耗率）。
- **Day 4–5（KB-Grounded 多方案生成 + 审批流闭环）**：
  - 实现 `POST /api/v1/projects/{project_id}/proposals/generate`：结合业主画像 + 现有 `retrieve_chunks()` + 工艺能力红线拦截器 + `verify_citations()`，输出 2–3 套带引用与降级说明的方案 + 分项 BOQ + 可一键应用的 `SpatialPatch`；
  - 复用 `AnalysisRun` / 审批状态流，完成“AI 生成 → 设计师审阅 → 一键落图”。
- **Day 6–7（渲染编译升级 + VLM 渲染后自检）**：
  - `render_studio.py` 接入 `company_stylebooks`（替代 6 条硬编码风格）+ 造价档次负向提示词 + 显式标记 `geometry_lock_status`（禁止静默回退 T2I）；
  - 上线 `audit_room_render()` VLM Render-to-BOM 自检接口，输出结构化质检卡并在前端展示。

#### P1：2 周深化（4070 Ti Super 几何一致出图 + 门窗结构要素 + DXF 导入）
- **Week 2（本机 4070 Ti Super ComfyUI 几何一致渲染管线）**：
  - 在 Windows 4070 Ti Super 部署 ComfyUI Headless 服务，封装标准 Workflow JSON（SDXL/Flux-FP8 + ControlNet Depth + ControlNet MLSD/Canny + IP-Adapter Style DNA）；
  - 前端 Three.js 新增离屏 `Clay + True Depth` 双通道导出与标准 24mm 相机机位锁定；
  - 后端新增异步渲染任务表 `render_jobs`（支持云端 API / 本机 ComfyUI 双引擎路由与超时熔断）。
- **Week 3（空间内核升级 + 规则引擎扩容）**：
  - 扩展 `SpatialPlan` Schema 支持 `ceiling_height_m`、`openings[]`（门窗）、`structural_elements[]`（承重墙/烟道/燃气立管）；
  - 接入 `ezdxf` 实现 CAD `.dxf` 户型导入与三优先级比例尺标定；
  - `spatial_validator.py` 从 6 条规则升级至 **10 条规则**（新增：`CEILING_HEIGHT_CRAFT`、`CRAFT_CAPABILITY_REDLINE`、`WINDOW_DOOR_OBSTRUCTION`、`BUDGET_OVERRUN_GUARD`）。

#### P2：长期演进（可施工级空间孪生与资产管线）
- 多边形/L型房间几何内核（`shapely` 全面替代 AABB）+ 本地 `CubiCasa5K` 分割微调模型；
- 精选低模 `.glb` + Draco + KTX2 软装资产管线与 `InstancedMesh` 批处理优化；
- 效果图局部重绘（Inpainting 单品替换）、方案版本 Diff 对比、以及面向工长的简易施工交底清单（PDF/Excel）导出。

---

### 5.2 关键数据表（PostgreSQL）与 API 接口草案 `[推荐落地设计]`

#### 核心新增数据表（与现有 `Organization` / `Project` / `RoomRender` 对齐）

```sql
-- 1. 公司设计风格库（替代 _STYLE_EN_HINTS 硬编码）
CREATE TABLE company_stylebooks (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
    style_code VARCHAR(64) NOT NULL,               -- e.g. 'warm_cream_wood'
    name VARCHAR(120) NOT NULL,                    -- e.g. '现代原木奶油风'
    applicable_tiers JSONB NOT NULL DEFAULT '["lite","standard","bespoke"]',
    color_palette_json JSONB NOT NULL,             -- {"primary":"#F5EFE6","secondary":"#D4B595","accent":"#6E826E"}
    default_hard_finish_map JSONB NOT NULL,        -- {"living":"finish-warm-wood-cream","bathroom":"finish-wet-microcement"}
    banned_elements JSONB NOT NULL DEFAULT '[]',   -- ["繁复欧式罗马柱","全屋无缝微水泥"]
    prompt_template_en TEXT NOT NULL,
    negative_prompt_en TEXT NOT NULL,
    reference_asset_ids JSONB NOT NULL DEFAULT '[]',
    kb_document_id VARCHAR(36) NULL REFERENCES knowledge_documents(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL,
    UNIQUE (organization_id, style_code)
);

-- 2. 公司施工工艺能力边界矩阵
CREATE TABLE craft_capabilities (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
    craft_code VARCHAR(64) NOT NULL,               -- e.g. 'flat_ceiling_no_main_light'
    name VARCHAR(120) NOT NULL,
    capability_level VARCHAR(32) NOT NULL,         -- 'supported' | 'conditional_surcharge' | 'unsupported_blocked'
    rule_expr_json JSONB NOT NULL DEFAULT '{}',    -- {"min_ceiling_height_m":2.65,"disallowed_room_types":["bathroom"]}
    surcharge_per_sqm_yuan INTEGER NOT NULL DEFAULT 0,
    extra_days INTEGER NOT NULL DEFAULT 0,
    fallback_craft_code VARCHAR(64) NULL,
    fallback_explanation TEXT NOT NULL DEFAULT '',
    kb_citation_hint VARCHAR(240) NULL,            -- e.g. '[07-木工吊顶龙骨与抗裂防变形规范 p.1]'
    UNIQUE (organization_id, craft_code)
);

-- 3. 租户级分级主材/软装 SKU 库（替代静态 catalog.py）
CREATE TABLE catalog_skus (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
    sku_id VARCHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(32) NOT NULL,                 -- appliance | furniture | fixed_cabinetry | hard_finish
    tier VARCHAR(24) NOT NULL DEFAULT 'standard',  -- lite | standard | bespoke
    brand VARCHAR(80) NULL,
    room_types JSONB NOT NULL DEFAULT '[]',
    dimensions_json JSONB NOT NULL DEFAULT '{}',   -- width_m, depth_m, height_m
    cost_price_yuan INTEGER NOT NULL DEFAULT 0,    -- 仅 staff_internal 可见
    retail_price_yuan INTEGER NOT NULL DEFAULT 0,
    waste_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    lead_time_days INTEGER NOT NULL DEFAULT 7,
    craft_dependencies JSONB NOT NULL DEFAULT '[]',
    render_prompt_en TEXT NOT NULL DEFAULT '',
    glb_asset_url VARCHAR(500) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (organization_id, sku_id)
);

-- 4. KB-Grounded 智能装修方案（含差异化对比、拦截记录、BOQ 与审批态）
CREATE TABLE design_proposals (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
    project_id VARCHAR(36) NOT NULL REFERENCES projects(id),
    variant_key VARCHAR(48) NOT NULL,              -- storage_first | social_open | family_safe
    title VARCHAR(160) NOT NULL,
    style_code VARCHAR(64) NOT NULL,
    budget_tier VARCHAR(24) NOT NULL,
    estimated_total_yuan INTEGER NOT NULL,
    boq_json JSONB NOT NULL,                       -- 分项清单：硬装/定制/软装/工艺加价/损耗
    spatial_patch_json JSONB NOT NULL,             -- 可确定性回放的 SpatialPlan 变更集
    craft_interceptions_json JSONB NOT NULL DEFAULT '[]', -- 被拦截/降级的工艺及原因+引用
    citations_json JSONB NOT NULL DEFAULT '[]',    -- verify_citations() 核验通过的出处列表
    citation_status VARCHAR(32) NOT NULL DEFAULT 'verified',
    compliance_score INTEGER NOT NULL DEFAULT 100,
    status VARCHAR(32) NOT NULL DEFAULT 'pending_review', -- pending_review | approved | rejected | applied
    reviewed_by VARCHAR(36) NULL REFERENCES users(id),
    created_at TIMESTAMP NOT NULL
);

-- 5. 效果图渲染后 VLM 质检记录
CREATE TABLE render_audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    render_id VARCHAR(36) NOT NULL REFERENCES room_renders(id),
    geometry_score INTEGER NOT NULL,               -- 0-100
    bom_coverage_score INTEGER NOT NULL,           -- 0-100
    craft_compliance_score INTEGER NOT NULL,       -- 0-100
    overall_score INTEGER NOT NULL,
    redline_violations JSONB NOT NULL DEFAULT '[]',
    missing_skus JSONB NOT NULL DEFAULT '[]',
    audit_status VARCHAR(24) NOT NULL,             -- passed | needs_review | retried
    model VARCHAR(80) NOT NULL,
    created_at TIMESTAMP NOT NULL
);
```

#### 核心 REST API 草案
- `POST /api/v1/projects/{project_id}/proposals/generate`
  - 入参：`{ "budget_yuan": 180000, "ceiling_height_m": 2.52, "is_old_house": true, "household_tags": ["有娃", "养宠"], "preferred_style_code": "warm_cream_wood", "requested_crafts": ["flat_ceiling_no_main_light", "microcement_seamless"], "variant_count": 3 }`
  - 出参：3 套 `DesignProposal`（含 `craft_interceptions`、`citations`、`citation_check`、`boq_summary`、`compliance_report`）。
- `POST /api/v1/projects/{project_id}/proposals/{proposal_id}/approve-and-apply`
  - 设计师审批通过后，原子应用 `spatial_patch_json` 更新 `Project.spatial_plan_json`，并记录审计日志。
- `POST /api/v1/projects/{project_id}/renders`（扩展现有接口）
  - 新增入参：`style_code`、`budget_tier`、`depth_snapshot_b64`、`camera_rig`、`style_dna_render_id`、`render_backend`（`auto | cloud | local_comfyui`）、`auto_audit: true`。
- `POST /api/v1/renders/{render_id}/audit`
  - 触发 VLM Render-to-BOM 自检，返回 `render_audit_logs` 结构化评分与偏差明细。

---

### 5.3 可量化离线评测指标体系（Evaluation Metrics） `[推荐落地设计]`

构建 30–50 组覆盖“小户型/大横厅/老房/低层高/高预算/低预算/诱导超能力工艺”的本地基准评测集（存入 `docs/eval/` 自动化脚本跑回归），用 5 项硬指标度量每次迭代收益：

| 评测指标 | 定义与计算公式 | 建议目标阈值 | 自动化评测方式 |
| :--- | :--- | :--- | :--- |
| **1. 方案几何与规范合规率** | 生成方案应用 `spatial_patch` 后通过 `validate_spatial_plan()` 且 `error_count == 0` 的比例 | **≥ 98%** | 确定性规则引擎批量回归 |
| **2. 工艺能力越界拦截率** | 在构造的“超公司能力/低层高/违规拆改”对抗样本中，被准确拦截并给出合法降级方案的比例 | **100%**（硬红线零漏网） | 对抗测试集（20+ 边界用例） |
| **3. 预算偏差率（BOQ Drift）** | `|方案最终核算 BOQ - 业主目标预算| / 业主目标预算`（排除明确标注超预算的升级方案） | **≤ ±8%** | 确定性计价公式核对 |
| **4. 效果图几何一致率** | VLM Judge + 人工抽检（门窗位置/数量、墙体朝向、核心大件家具方位一致）的达标比例 | 云端 I2I ≥ 75%；本地 ControlNet Depth **≥ 92%** | VLM 自动打分 + 20 张黄金样本人工盲测 |
| **5. RAG 引用精确率与覆盖率** | 复用 `verify_citations()` 统计：关键工艺/风格建议附带引用的比例（覆盖率）及命中本轮检索原文的比例（精确率） | 覆盖率 ≥ 90%；精确率 **≥ 98%** | 现有 `citations.py` 确定性核验器 |

---

### 5.4 高薪（20K+ AI 全栈工程师）面试架构答辩指南

> **叙事底线**：如实定位于“独立主导架构设计与工程落地的垂直领域 AI 全栈项目，基于本地离线评测集与真实源码闭环验证”，绝不虚构线上商业客户或假营收数据；真正打动 20K+ 面试官的是**对行业真痛点的洞察、系统边界的取舍、多层防幻觉架构与可量化工程严谨度**。

#### 高频深挖题 1：市面上已有酷家乐、Collov，你的架构差异化在哪？为什么不直接调文生图 API？
- **答辩要点**：
  - 酷家乐赢在 3D 建模与渲染农场，但它不直接替代装企内部的“方案决策与施工能力约束”；而纯文生图 API 在家装 B 端是“灾难”（门窗画反、画出公司做不了的工艺、18 万预算画出 80 万效果，导致谈单现场翻车与后期扯皮）。
  - 我的架构把 AI 从“抽卡玩具”收敛为**受双重约束的工程系统**：**几何维度**用 Three.js 离屏 True Depth/Clay 底图 + ControlNet/多图参考锁死空间拓扑；**业务维度**用“公司四层知识库（风格/工艺能力/分级供应链/完工案例）+ 确定性规则引擎”锁死可施工性与预算红线。

#### 高频深挖题 2：在你的方案生成里，RAG 和结构化规则引擎是怎么分工的？为什么不全用 RAG？
- **答辩要点**：
  - **确定性边界归规则引擎，非结构化语义与溯源归 RAG**。
  - 像“层高 < 2.65m 禁止无主灯满吊顶”、“微水泥不支持”、“预算总额与损耗率核算”、“SKU 是否在售”属于强约束与数值计算，必须由 PostgreSQL 结构化表 + Python 确定性求解器保证 100% 拦截；
  - 像“施工收口细节、老房避坑经验、同画像历史完工案例复盘、风格设计话术”则走我自研的 **RBAC + BM25/pgvector RRF 混合检索 + Calibrated/Cross-Encoder Rerank + 生成前相关性门控 + 生成后确定性 `[文档 p.x]` 引用核验**，既防幻觉又能让设计师一键点开原文依据。

#### 高频深挖题 3：你怎么量化和控制大模型幻觉（比如编造报价、推荐停产材料、画错家具）？
- **答辩要点（Defense in Depth 四层纵深防御）**：
  1. **输入约束层**：只给 LLM 注入当前租户/档次过滤后的合法 SKU 集合与工艺红线，并过 `assess_retrieval_grounding()` 相关性门控（无依据直接触发拒答）；
  2. **结构化校验层**：LLM 只输出结构化变更指令（`SpatialPatch`）而非自由改写全图，落库前强制经过 `validate_spatial_plan()` 几何/安全校验与 `verify_citations()` 确定性引用核验；
  3. **多模态渲染质检层**：效果图生成后不直接给客户，先过 VLM Render-to-BOM 自检（核对几何一致度、BOM 覆盖度与工艺红线），不达标自动收紧 ControlNet 权重重试或进人工复核；
  4. **人机协同审批层（HITL）**：所有 AI 方案与报价先进入设计师审批流，批准后才向业主发布，做到“AI 提效 80%，人类兜底 100% 责任”。

#### 高频深挖题 4：单人全栈如何在有限成本和算力下落地这套多模态系统？
- **答辩要点**：
  - **架构解耦 + 混合算力路由**：将渲染引擎抽象为 `cloud_api` 与 `local_comfyui` 双 Provider；日常开发与高频出图走本机 RTX 4070 Ti Super (16GB) 的 ComfyUI 异步 Worker（Flux-FP8/SDXL + ControlNet Depth + IP-Adapter，边际成本趋近于 0），云端 API 作为弹性兜底；
  - **渐进式排期**：P0 阶段 1 周内先用现有 FastAPI + pgvector + RAG 底座完成“SKU 单一事实源修复 + 四层知识库 + KB-Grounded 方案生成 + VLM 渲染自检”核心护城河闭环，再用 P1 两周叠加 4070 Ti Super 几何一致出图与 DXF 导入，每一步都有可复现的离线评测指标背书。
