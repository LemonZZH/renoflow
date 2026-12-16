# RenoFlow 3D-to-Render Studio、产品库 BOM、隐蔽工程 X-Ray 与每日 AI 视觉巡检架构说明书

本文档阐述 RenoFlow 从「3D 空间方案拍板」向「高清效果图确认」「隐蔽工程 X-Ray 留档」以及「每日工地巡检 + 多模态 AI 视觉主动质检」延伸的完整业务与工程架构。所有数据表、服务模块、路由契约与前端组件均与当前仓库代码（后端 **9 领域路由 / 68 条注册路由 / 19 张 ORM 表 / 100 项自动化测试**，PC 端与微信小程序三端协同）100% 对齐。

---

## 1. 为什么 3D 拍板后必须衔接效果图与工地巡检

纯 3D 户型沙盘解决了「空间尺度、动线关系与工序状态透明化」的问题，但在真实家装交付链路中，若 3D 沙盘止步于低模展示，仍会在签约后与施工期集中爆发三大行业痛点：

| 行业痛点 | 传统交付的断裂点 | RenoFlow 全链路解法 |
| --- | --- | --- |
| **1. 低模 3D 观感不足，难以支撑最终审美决策** | WebGL 实时 3D 偏重结构尺度与交互流畅度，无法替代真实窗光、材质漫反射、木纹与石材肌理的视觉呈现，业主在看低模时往往犹豫不敢签字锁版。 | **3D 锁定 → Render Studio 效果图管线**：将 3D 房间已拍板的硬装套装、家具/家电 SKU、定制柜体与 3D 画布构图底图（`snapshot_b64`）确定性编译为建筑摄影级双语提示词，直连 OpenAI 兼容生图模型（或无密钥时诚实输出 `prompt_ready` / 上传设计师精修图），并完成业主线上确认闭环。 |
| **2. 效果图与落地脱节（“买家秀 vs 卖家秀”）** | 传统效果图常用市场上买不到或尺寸不符的装饰品，落地时发现双开门冰箱塞不进柜体、三人沙发进不了电梯、实际预算超支 30%+。 | **单一真实源产品库（Catalog → 3D → BOM → 效果图）**：同一份结构化 SKU 数据同时驱动 Three.js `.glb` 实景摆放、按房间实时核算参考预算，以及效果图提示词编译，确保“画里有的就是 3D 里摆的、预算里算的、现场要装的”。 |
| **3. 隐蔽工程黑盒与施工期高发纠纷** | 封槽贴砖之后，水管走向、强弱电间距、淋浴区防水高度与燃气明装状态全部不可见；一旦后期渗漏或打孔打穿管线，双方各执一词；工长每日在微信群发零散照片，既无质检标准也无法沉淀档案。 | **隐蔽工程 X-Ray 透视 + 每日 AI 视觉主动质检**：在 3D 空间叠加 6 大隐蔽工程 X-Ray 透视图层，并让 AI 不止做被动知识问答智库，而是通过 `vision_inspector.py` 对工长每日实拍照片执行结构化 VLM 质检，自动识别隐患并回写 3D 风险锚点与隐蔽档案，同时沉淀为业主 5–10 年维保的数字竣工资产。 |

---

## 2. 标准化家具 / 家电 / 定制柜 / 硬装产品库（Catalog → 3D → BOM → 效果图）

RenoFlow 在 `server/app/services/catalog.py` 内置 **31 个精选家装 SKU**，划分为四大标准品类：
- **`appliance`（家电卫浴 · 7 SKU）**：双开门零嵌冰箱（`fridge-double`）、单开门精致冰箱（`fridge-single`）、滚筒洗烘一体塔（`washer-tower`）、燃气灶烟机套装（`gas-stove-set`）、嵌入式洗碗机（`dishwasher-builtin`）、智能一体马桶（`smart-toilet`）、恒温花洒浴缸套组（`bathtub-set`）。
- **`furniture`（活动家具与软装 · 15 SKU）**：三人布艺沙发（`sofa-3seat`）、单人休闲沙发（`sofa-single`）、实木布艺摇椅（`rocking-chair`）、岩板玻璃茶几（`coffee-table-slate`）、实木电视柜（`tv-cabinet-oak`）、4K 智能电视（`tv-65inch`）、实木餐桌（`dining-table-oak`）、实木餐椅（`dining-chair-oak`）、1.8m 双人主床（`bed-180`）、悬浮床头柜（`nightstand-oak`）、极简落地灯（`floor-lamp-arc`）、实木书桌（`study-desk`）、人体工学椅（`ergo-chair`）、琴叶榕大型绿植（`plant-fiddle`）、桌面龟背竹盆栽（`plant-desk`）。
- **`fixed_cabinetry`（固定定制柜体 · 5 SKU）**：L 型厨房地柜+吊柜（`cab-kitchen-l`）、厨房石英石水槽柜（`cab-kitchen-sink`）、主卧通顶定制衣柜（`cab-wardrobe-full`）、书房通顶书柜（`cab-bookcase-full`）、浴室悬浮镜柜台盆（`cab-vanity`）。
- **`hard_finish`（硬装材质套装 · 4 预设）**：现代原木奶油套装（`finish-warm-wood-cream`，`1380 元/㎡`）、意式极简柔光砖套装（`finish-italian-minimal`，`1680 元/㎡`）、北欧橡木温暖套装（`finish-nordic-oak`，`1180 元/㎡`）、厨卫微水泥防水套装（`finish-wet-microcement`，`1850 元/㎡`）。

### 2.1 单一真实源（Single Source of Truth）数据流转图

```mermaid
flowchart LR
    CAT["标准化产品库\n(server/app/services/catalog.py · 31 SKUs)\nsku_id · variant · 尺寸(m) · glb_model\nunit_price_yuan · render_prompt_en · clearance_note"]

    API["GET /api/v1/catalog/items\n按 category / room_type / q 检索"]
    PICK["PC 员工端选配抽屉\n(CatalogPickerDrawer.tsx + RoomInspector.tsx)\n双开门 ⇄ 单开门冰箱 · 沙发/摇椅/绿植 · 硬装套装"]

    SPATIAL["空间孪生持久化\n(PUT /projects/{id}/spatial-plan)\nproject.spatial_plan_json\nrooms[].hard_finish + catalog_items"]

    THREE["1. Three.js 3D 实景摆放\n(spatial/glbLoader.ts · 23 离线 .glb)\n按 x/z/rotation_y 与实寸映射渲染"]
    BOM["2. 房间 BOM 预算实时核算\n(services/spatial.py · save_project_spatial_plan)\n硬装面积基数 + SKU 单价 × 数量\n汇总 summary.estimated_budget_yuan"]
    PROMPT["3. 效果图精准提示词编译\n(services/render_studio.py · compile_room_render_spec)\n拼接硬装材质 + SKU 英文摄影描述\n+ 尺寸/光影约束 -> prompt_zh / prompt_en / spec_json"]
    CLIENTS["4. 三端一致展示\nPC 员工控制台 · PC 业主门户\n微信小程序 3 子标签(硬软装清单)"]

    CAT --> API --> PICK --> SPATIAL
    SPATIAL --> THREE
    SPATIAL --> BOM
    SPATIAL --> PROMPT
    THREE --> CLIENTS
    BOM --> CLIENTS
    PROMPT --> CLIENTS
```

### 2.2 核心字段如何消除“选品—预算—出图”断层

1. **型号级精准区分**：例如厨房或客餐厅在产品库中明确区分 `fridge-double`（宽 `0.91m`、底部前置散热零嵌、奶油白岩板面板、`¥7,800`）与 `fridge-single`（宽 `0.60m`、两侧预留 `50mm` 散热缝、哑光银灰、`¥3,600`）。设计师在 `CatalogPickerDrawer.tsx` 替换 SKU 后，**3D 场景尺寸比例、房间参考预算 `budget_estimate_yuan`、以及效果图英文描述（`built-in flush double-door French refrigerator` vs `slim single-door brushed silver refrigerator`）同步原子更新**。
2. **向后兼容的预算回算**：`save_project_spatial_plan()` 在房间配置了 `catalog_items` 时，自动按 `硬装单价 × 房间面积 + Σ(SKU 单价 × 数量)` 重算房间预算并汇总至 `summary.estimated_budget_yuan` 与 `summary.catalog_item_count`；历史不含 `catalog_items` 的空间数据仍平滑沿用按 `room_type` 估算的基线单价，确保旧项目零破坏升级。

---

## 3. 3D 空间锁定 → 高清效果图生成管线（Render Studio）

当设计师与业主在 3D 沙盘上拍板空间布局、硬装基调与核心家具家电后，点击 3D 工具栏的 **「锁定 3D 视角生成效果图」**，即可将当前房间状态无缝交接至 `RenderStudioPanel.tsx` 与 `server/app/services/render_studio.py`。

### 3.1 端到端出图与确认闭环架构

```mermaid
flowchart TB
    LOCK["1. 3D 视角锁定与截图\nSpatialTwin3D.tsx (preserveDrawingBuffer: true)\ncaptureSnapshot() -> Base64 PNG 构图底图"]
    COMPILE["2. 结构化提示词编译\ncompile_room_render_spec(project, room, style, extra_notes)\n融合硬装材质 + 家具/家电/定制柜 SKU + 24mm 移轴窗光摄影规范"]
    SAVE_SNAP["3. 底图安全校验落盘\nsave_validated_image_bytes() (Pillow 校验 PNG/JPEG/WEBP, <=25MP)\n持久化至 UPLOAD_DIR/renders/snap_*.png"]
    CHECK{"4. 是否配置生图引擎?\nAI_IMAGE_BASE_URL & AI_IMAGE_MODEL"}

    API_GEN["5A. 调用 OpenAI 兼容生图协议\nPOST {AI_IMAGE_BASE_URL}/images/generations\n支持 b64_json 或 URL 下载 -> source='ai_generated'"]
    PROMPT_READY["5B. 诚实降级模式 (Zero-Fake)\nsource='prompt_ready' · 零伪造假图\n完整保留中英文建筑摄影 Prompt + spec_json + 3D 底图"]
    UPLOAD["5C. 设计师精修上传通道\nPOST /projects/{id}/renders/upload\n酷家乐 / 3ds Max / ComfyUI 成图直传 -> source='uploaded_render'"]

    DRAFT["6. 落库 room_renders (status='draft')\n仅企业团队可见 · 业主不可见"]
    PUB["7. 企业发布给业主\nPATCH /renders/{id} -> status='published'"]
    REVIEW{"8. 业主线上审阅确认\nPC 业主门户 / 微信小程序 (POST 别名)\nBearer 鉴权拉取 GET /renders/{id}/image"}
    OK["status='approved'\n方案锁定归档"]
    REV["status='revision_requested'\n携带 customer_feedback 退回设计师调整"]

    LOCK --> COMPILE --> SAVE_SNAP --> CHECK
    CHECK -->|"已配置且调用成功"| API_GEN --> DRAFT
    CHECK -->|"未配置或上游异常"| PROMPT_READY --> DRAFT
    UPLOAD --> DRAFT
    DRAFT --> PUB --> REVIEW
    REVIEW -->|"满意确认"| OK
    REVIEW -->|"提出修改建议"| REV
```

### 3.2 关键工程设计决策

1. **OpenAI 兼容图像生成协议（`AI_IMAGE_*`）**：
   - 在 `server/app/config.py` 新增 `AI_IMAGE_BASE_URL`、`AI_IMAGE_API_KEY`（留空回退 `AI_API_KEY`）、`AI_IMAGE_MODEL` 与 `AI_IMAGE_SIZE`（默认 `1536x1024`）。
   - 支持无缝对接 OpenAI Images API（`gpt-image-1`）、国内兼容中转或自建 OpenAI-compatible 推理网关（如本地 FLUX / SDXL 适配层），响应兼容 `b64_json` 与 `url` 两种载荷并经 Pillow 实测校验后落盘。
2. **诚实降级策略（Zero-Mock / `prompt_ready`）**：
   - 当环境未配置生图密钥或上游图像接口超时失败时，系统**绝不返回假图或占位图冒充 AI 效果图**，而是诚实落库 `source="prompt_ready"`，完整保存 3D 构图底图（`snapshot_path`）、中英文专业建筑摄影 Prompt 与结构化 `spec_json`（记录 `image_generation_mode` 与 `generation_notice`）。设计师可一键复制 Prompt 到专业渲染工具出图后，通过 `POST /api/v1/projects/{project_id}/renders/upload` 回传 `source="uploaded_render"`，保持完整闭环。
3. **跨端兼容与安全媒体流**：
   - 所有效果图与 3D 底图不以裸静态目录暴露，必须经 `GET /api/v1/renders/{render_id}/image?kind=render|snapshot` 做租户归属与状态校验（业主请求 `draft` 直接返回 `404`）。PC 端通过 `AuthImage.tsx` 携带 Bearer JWT 转为 `ObjectURL` 展示；微信小程序通过 `wx.downloadFile` 携带认证头安全拉取并支持 `wx.previewImage` 高清预览。
   - 考虑到微信 `wx.request` 历史上对 `PATCH` 支持受限，后端在 `/api/v1/renders/{render_id}` 同时注册 `PATCH` 与 `POST` 别名，保障双端业主确认体验一致。

### 3.3 进阶工程演进：多房间全屋风格一致性（Roadmap）

单次文生图（Text-to-Image）在多房间依次生成时，容易出现“客厅是温润原木奶油风、切到卧室后突然跑偏成雕花欧式”的跨房间漂移问题。在当前 `snapshot_path` + `spec_json` 底座之上，面向生产级家装公司的下一阶段图像管线演进方案如下：

| 演进维度 | 技术机制 | 解决的核心问题 |
| --- | --- | --- |
| **空间构图强约束** | 将 `render.snapshot_path`（3D 锁定截图）及离线导出的深度图/边缘图送入 **ControlNet（Depth + Canny / MLSD 建筑直线）** | 严格锁死门洞位置、吊顶高度、橱柜 L 型转角与家具摆放透视，防止扩散模型随意增删门窗或改变房间比例。 |
| **全屋风格锚定** | 选定客厅首张经业主 `approved` 的成图作为 **IP-Adapter Style Reference**，结合项目级共享 `style_seed`（Seed 锁定）与全局 `hard_finish.style_palette` | 确保客厅、餐厅、主卧、书房的木饰面色温、墙漆饱和度与灯光色温（3500K）全屋统一，杜绝跨房风格割裂。 |
| **局部精修重绘（Inpainting）** | 基于 `room.catalog_items` 投影的 2D 包围盒生成 Mask，仅对替换的单个 SKU（如单人沙发换摇椅）执行局部重绘 | 响应业主 `revision_requested` 反馈时无需整图重抽，保留已认可的硬装光影与其余家具。 |

---

## 4. 明面展示 × 隐蔽工程 X-Ray 数字孪生档案

家装 70% 的后期维权发生在**贴砖封墙后不可见的隐蔽工程**。RenoFlow 在 `SpatialRoom.concealed_systems` 中为每个房间建立结构化隐蔽工程模型，并在 `admin/src/components/spatial/sceneBuilder.ts` 中提供 **三态图层切换（`明面实景` / `隐蔽工程透视` / `全图层`）**：切换至隐蔽透视模式时，3D 墙体自动转为磨砂半透明 X-Ray 玻璃态，内部 6 大隐蔽工程以高辨识度语义几何实时显现：

| 隐蔽系统枚举 (`system_type`) | 3D X-Ray 视觉编码 (`sceneBuilder.ts`) | 核心工程规范与验收红线 | 典型覆盖空间 |
| --- | --- | --- | --- |
| **`water_supply`（给水管道）** | 湿区墙面双色冷/热水立体管路（冷蓝 + 热红） | 遵循 **左热右冷**、间距 ≥150mm；PPR 管热熔连接后须完成 **0.8MPa 打压试验**（保压 30 分钟压降 ≤0.05MPa） | 厨房、主卫、生活阳台 |
| **`drainage`（排水与地漏）** | 深青色地面排水支管与防臭存水弯/地漏节点 | 主卫沉箱落实 **二次排水** 与坡度找平；阳台洗衣机配置防溢双地漏并严格雨污分流 | 主卫、厨房、生活阳台 |
| **`electrical`（强弱电管线）** | 琥珀/暖红墙面穿线管路由与暗盒立方体 | 强弱电管间距 **≥300mm**，交叉处包裹锡箔纸抗干扰屏蔽；厨房/卫浴大功率电器拉 **4mm² 独立专线**；全屋等电位联结不封死 | 全屋 6 空间 |
| **`waterproofing`（防水涂膜）** | 半透明青色发光防水涂膜包裹湿区墙地面 | 地面柔韧型 + 墙面刚性双组分涂刷；淋浴区墙面高度 **≥1800mm**；管根与门槛石止水墩加强；**48 小时闭水试验**联合楼下签字 | 主卫、生活阳台 |
| **`gas`（天然气管道）** | 安全警示黄明装立管 + 燃气表与报警阀体 | **严禁暗埋入墙或封死在不可检修吊顶内**，必须全段明装波纹管、配独立切断阀并预留燃气报警器电源位 | 厨房 |
| **`fixed_cabinetry`（固定定制柜）** | 半透明紫罗兰线框体块（标注净空与收口预留） | 贴砖后执行二次复尺锁位，核对零嵌冰箱/洗碗机洞口净尺寸、通顶衣柜顶面平整度与防变形拉直器 | 厨房、主卧、书房、主卫 |

### 从“施工验收工具”升级为“5–10 年维保竣工数字档案”

- **施工期实时协同**：员工可在 `RoomInspector.tsx` 的「隐蔽工程」子标签直接切换每条隐蔽项状态（`planned → in_progress → verified / issue`，异常项在 3D 场景中以红色警示环高亮），也可由 AI 视觉巡检自动更新状态；顶层 `summary` 实时统计 `concealed_verified_count / concealed_total_count / concealed_issue_count`。
- **竣工后长期资产沉淀**：项目完工交付后，业主在 PC 业主门户（「隐蔽工程数字档案」视图）与微信小程序（房间「隐蔽工程」胶囊页）可长期随身查阅家里每一面墙的水管路由、强弱电走向、防水闭水记录与燃气阀门位置。入住 5–10 年后需要挂装壁挂炉、打孔安装洞洞板、排查渗漏或二手房交易展示品质时，不必盲目凿墙，直接按空间坐标调阅图文证据。

---

## 5. 每日工地巡检 + AI 视觉识图主动质检（不止做智库！）

传统的家装 AI 应用往往停留在“知识库问答（RAG）”，只能等人工来问才被动回答。RenoFlow 通过 `server/app/services/vision_inspector.py` 与 Router #9 `studio.py` 将多模态大模型前置到工地每日生产链路中，构建 **「拍照打卡 → AI 主动识图质检 → 3D 数字孪生自动联动 → 业主透明播报」** 的主动工程闭环：

```mermaid
sequenceDiagram
    autonumber
    actor Foreman as 工长 / 监理 · PC 控制台
    participant API as FastAPI Router #9 · studio.py
    participant Asset as 附件安全层 · /api/v1/assets
    participant Vision as 视觉质检引擎 · vision_inspector.py
    participant VLM as 多模态 VLM · OpenAI 兼容
    participant Spatial as 3D 空间孪生 · spatial.py
    actor Owner as 业主 · PC 门户 / 微信小程序

    Foreman->>Asset: 上传当日工地实拍照片（MIME 校验 + 20MB 限额）
    Asset-->>Foreman: 返回 asset_id
    Foreman->>API: POST /projects/{id}/inspections（含 run_ai_vision / sync_spatial_plan / publish_to_customer）
    API->>Vision: inspect_site_photo(provider, asset.path, room.name, phase, notes)

    alt AI_VISION=true 且图片有效
        Vision->>Vision: prepare_image_for_vision 压缩缩放 + sanitize_untrusted_context 防间接注入
        Vision->>VLM: 发送结构化巡检 Prompt + 紧凑 JSON Schema + image_url
        VLM-->>Vision: 返回 JSON（工序/进度/合格态/检查项/隐患/隐蔽发现）
        Vision->>Vision: Pydantic 强校验 SiteInspectionAIResult（ai_mode=vision_vlm）
    else AI_VISION=false 或无图/上游异常
        Vision->>Vision: _build_checklist_fallback 生成工序专属人工清单（ai_mode=checklist_fallback）
    end

    Vision-->>API: 返回 SiteInspectionAIResult
    API->>API: 持久化 site_inspections + 写入 create_site_inspection 审计

    opt sync_spatial_plan=true
        API->>Spatial: sync_inspection_to_spatial_plan(project, room_id, ai_result)
        Spatial->>Spatial: 推进房间阶段与进度 · 危/警隐患自动落 3D risk 锚点 · 更新 concealed_systems 状态
    end

    API-->>Foreman: 返回 SiteInspectionOut（含质检卡片与 3D 同步结果）

    opt published_to_customer=true
        Owner->>API: GET /projects/{id}/inspections & /spatial-plan
        API-->>Owner: 推送每日实拍时间线 · AI 质检徽章 · 更新后的 3D 进度与风险点
        Owner->>Asset: GET /assets/{asset_id}/download（owning customer 鉴权放行）
        Asset-->>Owner: 返回已发布巡检原图
    end
```

### 主动质检核心机制说明

1. **严禁幻觉的结构化视觉约束（`SiteInspectionAIResult`）**：
   - 系统提示词明确要求 VLM 仅基于实拍画面客观判定 `detected_phase`、`estimated_progress_pct`、`pass_status`（`pending | pass | warning | fail`）、`checklist_items`、`detected_defects` 与 `concealed_findings`；**照片未拍到或看不清的项目必须标为 `not_visible`，严禁编造现场不存在的施工细节**。
   - 工长输入的 `notes` 在进入 VLM 前强制经过 `guardrails.sanitize_untrusted_context()` 清洗，防止现场备注夹带提示词注入干扰质检结论。
2. **闭环联动 3D 空间孪生（`sync_inspection_to_spatial_plan`）**：
   - 当检测出 `warning` 或 `critical` 施工隐患（如管根渗漏、强弱电同槽、燃气疑似暗埋）时，后端自动在对应房间坐标系内生成确定性防重叠 3D `risk` 锚点（`pin-insp-<id>-<idx>`），并同步更新该房间匹配的 `concealed_systems` 状态（如标记为 `issue` 或 `verified`），实现“巡检发现即 3D 可见”。
3. **诚实降级（`checklist_fallback`）**：
   - 当部署环境关闭 `AI_VISION=false`、未附现场照片或 VLM 异常时，自动回退到按房间（主卫/厨房/阳台增强规则）与六大工序定制的标准人工核验清单，并在 `ai_mode="checklist_fallback"` 与 `notice` 中显式告知前端展示“标准人工清单”徽章，绝不冒充 AI 已看图。

---

## 6. 必须同步考虑的商业化与工程边界（“其他方面”）

一套能真正落地的家装 SaaS / 交付平台，不能只看技术炫酷，必须同步解决**商业变现、物理空间合规、工地隐私法务、以及多模态推理成本**四大边界问题：

### 6.1 增值服务商业分层：`standard` vs `vip_patrol`

家装企业若免费为所有低客单价项目投入每日监理拍照与高频 VLM/生图算力，极易导致人力与推理成本失控。RenoFlow 在 `Project.service_tier` 及 `GET / PATCH /api/v1/projects/{project_id}/service-package` 中内建清晰的商业分层体系：

| 服务档位 (`service_tier`) | 定位与适用客群 | 巡检频次 (`inspection_cadence`) | 核心交付权益 | 商业价值 |
| --- | --- | --- | --- | --- |
| **`standard`（标准节点交付）** | 常规整装/半包业主，追求透明不扯皮 | 关键验收节点播报（水电/防水/木瓦/油漆/竣工，约每周 1–2 次） | 3D 空间沙盘与硬软装清单 · 关键节点隐蔽归档 · 效果图线上确认 · 变更留痕 | 降低常规交付沟通成本，建立高于同行的信任基线 |
| **`vip_patrol`（VIP 每日云监理）** | 异地业主、高忙职场人群、改善型大平层/高客单项目（可作为 ¥2,980–¥6,800 独立增值包或高签单赠送权益） | **每日工地实拍打卡 + AI 视觉实时质检** | 含标准版全部权益 + 每日直播打卡推送 + VLM 主动隐患拦截落点 3D + 全套 10 年隐蔽工程 X-Ray 维保档案 + 多版本效果图精修 | 将“每日云监理 + AI 质检”从成本中心转化为高毛利增值 SKU 与签单杀手锏 |

三端视觉联动：员工可在 `SiteInspectionPanel.tsx` 一键切换项目套餐（写入 `update_service_package` 审计），PC 业主门户与微信小程序顶栏均实时呈现对应的暖居权益标识条。

### 6.2 空间尺寸与动线校核（从“画得好看”到“装得进去”）

当前 `catalog.py` 已为全部 31 个 SKU 录入精确三维物理尺寸（`width_m`、`depth_m`、`height_m`）与工程净空规范 `clearance_note`（例如：`fridge-double` 预留 `920mm×660mm` 柜体净宽深、`fridge-single` 两侧各留 `50mm` 散热缝且开门 90° 不碰拉手、`sofa-3seat` 核对电梯轿厢斜长 `≥2.45m`、`smart-toilet` 核对 `305/400mm` 坑距）。面向工程化深水区，建议按以下规则持续加固空间校验器：

1. **大件搬运通道校核**：在 `SpatialPlan` 录入入户门净宽、电梯轿厢深/高与门洞转角半径后，自动对长度 `> 2.1m` 的大件（如三人沙发、岩板大板、通顶门板）发出搬运预警。
2. **家电散热与检修净空**：自动比对定制柜体洞口尺寸与嵌入式家电（零嵌冰箱、洗碗机、洗烘塔）的散热缝、背板插座避让与角阀检修空间。
3. **柜门/房门开启干涉检测**：基于 `catalog_items` 的 `(x, z, width_m, depth_m, rotation_y)` 投影扇形开门弧线，在保存 `PUT /spatial-plan` 时静态告警抽屉拉不开、冰箱门顶橱柜拉手、马桶侧距不足（`< 750mm`）等典型返工雷区。

### 6.3 工地隐私、数据主权与合规脱敏

工地实拍照片与业主户型图属于高敏感个人与居住隐私数据，系统采取多层硬隔离与合规治理措施：

- **租户与可见性双闸门**：`room_renders` 与 `site_inspections` 均携带 `organization_id` 索引并通过 `owned()` 强校验（跨组织/跨客户越权统一返回 `404` 防止枚举）。未发布的 `RoomRender`（`status="draft"`）与未勾选 `published_to_customer` 的 `SiteInspection` 对业主完全不可见；同时扩展 `workflow.py` 中 `GET /api/v1/assets/{asset_id}/download` 权限，仅放行已挂接在 `published_to_customer=True` 巡检记录上的实拍图片给对应业主本人。
- **数据主体自管理（右删除闭环）**：`DELETE /api/v1/me/data` 已覆盖级联清理业主关联的 `RoomRender`、`SiteInspection` 及对应物理图片文件，满足小程序隐私保护指引与个人信息撤回权。
- **现场图片隐私脱敏规范（当前落盘 + 生产演进）**：
  - 当前 `prepare_image_for_vision()` 在 Pillow 重编码送入 VLM 时自动重绘像素流（天然剔除原始 JPEG EXIF 元数据），避免将 GPS 经纬度与拍摄设备信息泄露给外部模型上游。
  - **生产环境建议增强**：在 `files.py` 与 `render_studio.py` 持久化原图阶段统一剥离 EXIF GPS/拍摄坐标标签；在工长端上传界面增加“请勿拍摄业主完整门牌号、身份证件或无关工人正脸特写”的合规提示，并可在高敏企业版本中接入轻量端侧/GPU 节点人脸与门牌区域高斯模糊预处理。

### 6.4 多模态视觉与图像生成成本控制

高分辨率图片送入 VLM 以及高频调用高清生图 API 均可能带来显著成本波动，系统在工程层设置四道成本闸门：

1. **确定性视觉图片压缩预算**：`vision_inspector.py` 复用 `parsers.prepare_image_for_vision()`，严格受 `AI_VISION_MAX_EDGE`（默认 `1280`）、`AI_VISION_MAX_BYTES`（`450 KB`）与 `AI_VISION_JPEG_QUALITY`（`82`）约束，既保证看清水电线管与防水涂膜细节，又将单张视觉 Token 消耗锁死在可控区间（实测见 [docs/AGENT_ARCHITECTURE.md](AGENT_ARCHITECTURE.md#3-多模态-vlm-视觉管道主动工地巡检与-3d-to-render-跨模态管线)）。
2. **按需触发而非盲目全量推理**：`POST /api/v1/projects/{project_id}/inspections` 提供显式开关 `run_ai_vision`（普通进度打卡可关闭视觉推理仅记录图文，关键隐蔽验收或 `vip_patrol` 每日质检再开启 VLM）；`render_studio.py` 通过 `compile_room_render_spec()` 先完成 0 Token 确定性提示词编译，仅在人工点击生成且已配置 `AI_IMAGE_*` 时发起生图计费。
3. **归口组织级日 Token 预算与观测体系**：所有通过 `provider._request_message(..., operation="site_inspection_vision")` 发起的视觉质检均共享主备自动降级（`AI_FALLBACK_*`）与重试退避策略；生产规模化运营时建议将 `site_inspection_vision` Token 与按次计费的 `room_renders` 调用量统一纳入 `DAILY_TOKEN_BUDGET_PER_ORG` 及按 `service_tier`（`vip_patrol` 高配额 vs `standard` 基础配额）的差异化月度额度治理，并在 `/audit` 可观测面板按项目核算单户 AI 交付毛利。

---

## 7. 接口、数据表与多端模块速查表

### 7.1 Router #9（`server/app/routers/studio.py`，共 13 条注册路由）

| 方法与路径 | 访问权限 | 核心职责 |
| --- | --- | --- |
| `GET /api/v1/catalog/items` | 已认证用户 | 按 `category` / `room_type` / `q` 检索 31 个标准产品库 SKU |
| `GET /api/v1/projects/{project_id}/service-package` | 员工 + 所属业主 | 查询项目 `service_tier`（`standard` / `vip_patrol`）与已发布效果图/巡检统计 |
| `PATCH /api/v1/projects/{project_id}/service-package` | 仅员工 | 切换项目增值服务档位并写入 `update_service_package` 审计 |
| `GET /api/v1/projects/{project_id}/renders` | 员工（全量）/ 业主（非草稿） | 列出项目或指定房间的效果图方案记录 |
| `POST /api/v1/projects/{project_id}/renders/generate` | 仅员工 | 编译硬软装 Prompt + 可选 `reference_render_id` 跨房间风格锁；有 3D 底图时优先调 `/images/edits` 图生图并自动回退 `/images/generations` |
| `POST /api/v1/projects/{project_id}/renders/upload` | 仅员工 | Multipart 上传设计师精修效果图（`source="uploaded_render"`） |
| `PATCH / POST /api/v1/renders/{render_id}` | 员工编辑发布 / 业主确认反馈 | 员工发布或编辑 Prompt；业主执行 `approved` / `revision_requested`（含 `POST` 微信别名） |
| `GET /api/v1/renders/{render_id}/image` | 员工 + 所属业主（禁草稿） | 受 RBAC 保护的 `FileResponse`（`?kind=render\|snapshot`） |
| `GET /api/v1/projects/{project_id}/inspections` | 员工（全量）/ 业主（仅已发布） | 按时间倒序查询项目或指定房间的工地巡检记录 |
| `POST /api/v1/projects/{project_id}/inspections` | 仅员工 | 创建巡检打卡、按需触发 `vision_inspector.py` VLM 质检并可选同步 3D 空间沙盘 |
| `PATCH /api/v1/inspections/{inspection_id}` | 仅员工 | 切换 `published_to_customer` 发布态、补充备注或人工复核 `pass_status` |
| `POST /api/v1/audio/transcriptions` | 员工 + 业主 | OpenAI 兼容 Whisper ASR 语音转文字（`AI_ASR_BASE_URL` / `large-v3-turbo`），支持工地巡检速记、PC 与小程序语音提需求 |

### 7.2 数据模型与三端实现索引

- **数据层**：`server/app/models.py` 新增 `RoomRender`（`room_renders`）、`SiteInspection`（`site_inspections`）与 `Project.service_tier`；Alembic 迁移链升级至 `20261217_0004_studio_renders_inspections.py`（SQLite/PostgreSQL 双兼容）。
- **PC Web（`admin/src/`）**：
  - 3D 与选品：`components/SpatialTwin3D.tsx` + `components/spatial/{types.ts, textures.ts, glbLoader.ts, sceneBuilder.ts, Floorplan2D.tsx, RoomInspector.tsx, CatalogPickerDrawer.tsx}`
  - Studio 与语音面板：`components/studio/{RenderStudioPanel.tsx, SiteInspectionPanel.tsx, AuthImage.tsx, VoiceInputButton.tsx}`（`React.lazy` 按需拆包接入 `pages/ProjectWorkspace.tsx` 8 分区与 `pages/Customer.tsx` 业主门户；语音录入同步嵌入巡检表单、需求弹窗与 RAG 问答框）
- **微信小程序（`miniprogram/`）**：`utils/api.ts`、`utils/project.ts`、`pages/intake/`（`wx.getRecorderManager()` 语音说需求）与 `pages/project/` 完整接入 VIP 云监理标识条、3 子标签房间检查器（施工与锚点 / 硬软装清单 / 隐蔽工程）、空间效果图画廊（Bearer 安全拉图与一键确认）以及每日工地巡检直播时间线。

### 7.3 多模态能力实测记录（Whisper ASR + 4 空间样板效果图）

- **Whisper ASR 真机实测**：直连局域网 RTX 4070 Ti Super `GPU Hub`（`POST http://192.168.1.253:18081/v1/audio/transcriptions`，`model=large-v3-turbo`）通过 `POST /api/v1/audio/transcriptions` 上传 8.73s 中文家装口述音频，返回 HTTP `200`，完整零误差转写为「`主卫淋浴区防水涂刷完毕 / 明早开始48小时闭水试验 / 厨房台面确认换成岩板`」（冷启动首次载入含推理耗时 `20.7s`）。
- **同套「现代原木奶油风」4 空间样板效果图**（匹配 31-SKU 产品库双开门零嵌冰箱、三人沙发、实木摇椅、琴叶榕、洗烘一体塔）：
  - [客餐厅效果图样板](assets/renders/living-room-render.jpg) · [厨房效果图样板](assets/renders/kitchen-render.jpg) · [主卧效果图样板](assets/renders/bedroom-render.jpg) · [生活阳台效果图样板](assets/renders/balcony-render.jpg)
