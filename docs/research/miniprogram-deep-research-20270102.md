# RenoFlow 微信小程序（业主端）深度竞品调研与功能演进方案

> **文档日期**：2027-01-02  
> **适用仓库**：`renoflow`（`miniprogram/` + `server/app/` + `DESIGN.md`）  
> **视角定位**：家装数字化产品架构师 × 微信小程序体验专家 × AI 全栈面试官顾问  
> **核心目标**：在不破坏现有 95/5 Swiss Graphite 设计规范与 RBAC 客户隔离底线的前提下，消除“后端能力已就绪但小程序未暴露”的断层，补齐家装业主全周期最高频的 4 个 P0 闭环模块，打造**真实可用 + 20K+ AI 全栈面试高辨识度**的开源业主交付端。

---

## 一、RenoFlow 本地工程现状盘点（基于源码实核）

### 1.1 小程序现有 7 页结构（`miniprogram/app.json`）

当前底部采用 **3 Tab** 结构（`#71717A` 未选中 / `#C83E2B` 选中 / `#FFFFFF` 底）：

| 路由路径 | 页面定位 | 核心已有能力 | 结构性问题 / 痛点 |
|---|---|---|---|
| `pages/index/index`（Tab 1） | 我的家 | 品牌头、项目进度 Hero + 4 阶段 Stepper + 3 列 KPI 带、待确认变更朱砂红警示条、3 行快捷入口、即将推进任务、需求存档列表 | 缺乏“一键问 AI 避坑顾问”高频入口、缺乏资金台账摘要（总预算/已付/偏差）与待整改项直达 |
| `pages/projects/projects`（Tab 2） | 装修项目 | 业主项目列表切换 | 信息密度偏低，未聚合展示预算进度、隐蔽建档率、待整改数 |
| `pages/privacy/privacy`（Tab 3） | 资料与隐私 | 授权边界、营销授权开关、资料删除 | 偏静态合规说明页，占据宝贵底部 1/3 Tab 位但用户月均打开极低 |
| `pages/intake/intake` | 需求表单 | 文字描述、Whisper ASR 语音转写、附件上传（图片/聊天文件 + 隐私授权） | 仅用于新建/补充需求，无法直接做“报价单/增项合理性初筛” |
| `pages/result/result` | 存档回执 | AI 结构化需求摘要、风险、待确认问题、独立营销授权 | 单向存档展示，无法一键追问 AI 背后的工艺标准或 SOP 出处 |
| `pages/project/project` | 项目详情 | **590 行单体长页**：总览 + VIP 云监理条、6 房间户型进度网格、多方案 A/B 对比、3-Tab 空间检查器（施工与锚点 / 硬软装清单 / 隐蔽工程）、效果图画廊（含 360° 全景环视 + 确认/修改反馈）、52 天甘特图、每日工地巡检直播 + AI 视觉质检报告、进度汇报、任务清单、变更与确认、营销授权 | **信息过载严重**（12 个区块垂直堆叠），手机端滑到底需要 8–10 屏；巡检只读、无整改销项闭环；无预算资金台账；未接入竣工维保手册 |
| `pages/change/change` | 工程变更 | 发起变更想法、核对并确认/拒绝待确认变更 | 仅纯文本 `impact`，缺乏“变更对总预算占比/工期影响的结构化账本”与 AI 合理性对照 |

> **附带源码级发现**：`miniprogram/utils/api.ts` 中 `request()` 对 `PATCH` 请求自动改写为 `POST`（`method === "PATCH" ? "POST" : method`）。后续新增任何修改类后端接口时，必须沿用 `server/app/routers/projects.py` 与 `studio.py` 的做法——同时挂载 `@router.post` 与 `@router.patch` 路由别名，避免小程序真机请求 405。

### 1.2 后端已就绪但小程序**尚未暴露**的高价值能力

通过核查 `server/app/routers/` 与 `server/app/services/`，以下 5 项能力**后端已对 `customer` 角色开放且通过 JWT + 租户/客户隔离校验**，但小程序端调用数为 **0**：

| 后端路由 / 服务 | 鉴权边界 | 现有能力 | 小程序现状 | 暴露杠杆 |
|---|---|---|---|---|
| `GET /api/v1/knowledge/documents`、`POST /api/v1/knowledge/query`、`/query/stream`、`/sessions*`（`knowledge.py`） | `get_current_user`（自动按 RBAC 过滤 `org_shared` / `project_scoped`） | **混合 RAG 知识库问答**（`pgvector` + `bge-m3` RRF + Rerank，Recall@1 **97.2%**、引用准确率 **100%**、双层拒答、多轮历史持久化、Trace ID） | **完全未接入** | **极高（P0）** |
| `GET /api/v1/projects/{project_id}/handover-dossier`（`projects.py` + `services/handover.py`） | `get_current_user` + `owned()` | **《新家竣工交付与 10 年隐蔽工程维保手册》**结构化输出 | **完全未接入** | **极高（P0）** |
| `POST /api/v1/projects/{project_id}/spatial-plan/validate`（`projects.py` + `services/spatial_validator.py`） | `get_current_user` + `owned()` | **6 规则确定性空间安全合规校核**（承重墙、消防/燃气间距、面积等） | **完全未接入** | **高（P1）** |
| `GET /api/v1/catalog/items`（`studio.py` + `services/catalog.py`） | `get_current_user` | **31 SKU 标准硬软装产品库检索**（分类/房间类型/关键词） | **完全未接入** | **中（P1）** |
| `GET /api/v1/projects/details`（`projects.py`） | `get_current_user` | 常量 SQL 查询批量拉取项目详情，消除客户端 N+1 请求风暴 | **未使用** | **中（P1 性能优化）** |

---

## 二、头部竞品能力矩阵与业主真实痛点拆解

### 2.1 全周期竞品能力矩阵（国内头部小程序 × 海外标杆业主门户）

| 产品 / 标杆 | 前期避坑与预算 | 设计选材与比选 | 施工交付与分阶段验收 | 增项风控与资金台账 | 竣工质保与隐蔽维保 | 核心壁垒 / 启发 |
|---|---|---|---|---|---|---|
| **贝壳被窝家装 / 圣都整装** | 透明套餐报价、标准化施工合同 | 展厅 SKU 选品联动 | 关键节点验收、**10 年售后**承诺、部分工地直播 | **银行资金存管“先装修后付款”**，业主握有节点放款裁判权 | 售后保修入口、水电基础隐蔽存档 | 把“钱先付人跑路”的信任危机转化为节点确认后的资金释放机制 |
| **土巴兔** | 10 秒大数据估价、海量避坑攻略库 | 在线设计比选、主材商城 | **平台第三方质检上门验收**、合格才付款 | 分阶段托管、增项报价对比参考 | 基础质保记录 | 第三方中立视角 + “验收合格”作为推进前置条件 |
| **住小帮** | 避坑清单、按预算/户型筛案例 | 风格标签与同户型灵感参考 | 装修日记时间线、阶段提醒 | 社区踩坑账单拆解 | 较少深度交付闭环 | 结构化内容降低小白认知门槛，但缺施工现场真实数据 |
| **好好住** | 真实业主经验沉淀、屋主问答 | 高质量实景图与好物清单 | 装修时间轴与节点打卡分享 | 自装/半包记账清单 | 经验复盘贴 | 强社区分享欲，但无工程级交付约束 |
| **爱空间 / 酷家乐业主端** | 标准工期承诺（类似 52 天） | **3D 方案/效果图在线预览**、材质替换确认 | 施工进度条与节点播报 | 套餐内外项清单清晰 | 竣工档案基础查看 | 视觉化（3D/全景）显著提升业主对设计的确定感 |
| **Buildertrend**（海外标杆） | 估算→合同基价基线 | Selections 在线确认并同步工期 | **Daily Logs**（含现场图/天气/分包日志） | **Change Orders** 在线签字 + **Budget**（估算 vs 实际）+ AI 票据识别 | 文档库与保修提交入口 | 将变更单、账单与预算总账强绑定；但 UI 重、高阶功能按年单量锁档 |
| **Houzz Pro**（海外标杆） | AI Prompt 生成分项报价估算 | 3D 平面 + **Selections 实时联动预算余额** | AI 将 Daily Logs 视频/照片自动汇总为**每周业主进度简报** | Change Orders 线上审批并自动滚入项目总价 | 客户门户全生命周期留存 | **AI 真正嵌入业务流**（报价、日志摘要、选品联动预算、票据解析），而非悬浮聊天框 |

### 2.2 业主最焦虑、打开频次最高的 7 个真实场景

按焦虑度与打开频次综合排序：

1. **“我一共要花多少钱？现在已经超支多少？下一笔什么时候付？”**（资金总账与分期节点）
2. **“施工方今天干了啥？水电/防水有没有偷工减料？”**（每日实拍 + 验收质检）
3. **“巡检发现的问题到底改没改好？谁负责、什么时候复验？”**（Snag List 整改闭环）
4. **“这个增项合不合理？不改会怎样？合同里到底包不包含？”**（增项风控 + AI 避坑/标准查证）
5. **“选好的瓷砖、沙发、电器什么时候进场？型号尺寸对不对？”**（选品与进场核对）
6. **“这个工艺做法符合国标吗？工长说的‘行业惯例’是不是在忽悠我？”**（AI 工艺/避坑顾问，带规范出处）
7. **“装完 3 年墙里水管漏了、打孔怕打到电线怎么办？”**（隐蔽工程数字护照 + 10 年维保手册）

### 2.3 RenoFlow 能力盲区对照清单

| 维度 | RenoFlow 当前状态 | 明确盲区 |
|---|---|---|
| **前期避坑与预算** | 仅 `spatial_budget.py` 空间估算总价 + A/B 方案对比 | 无**合同基价 / 已付 / 待付 / 增项累计 / 偏差率**独立资金台账 |
| **AI 装修顾问** | 后端 `knowledge` RAG 已达成 97.2% Recall@1、100% 引用准确率 | **小程序端 0 入口**；业主遇到工艺、报价、避坑问题只能干等人工回复 |
| **验收与整改闭环** | 后端有 `SiteInspection` + AI 视觉质检报告；小程序只读展示 | **缺少 Snag List 整改销项状态机**（待整改 → 整改中 → 待复验 → 业主确认通过），业主也无法自拍隐患上报 |
| **竣工与隐蔽维保** | 后端 `handover-dossier` 已实现；小程序仅在检查器 Tab 3 显示单项列表 | **小程序未接入完整《10 年隐蔽工程维保手册》**，缺一键查看/复制/导出维保档案入口 |
| **选材与进场核对** | 有 `catalog_items` 和 `RoomCatalogItem` 静态清单 | 缺进场状态流转（待选→锁价→下单→到货核对→已安装）与业主签收确认 |
| **传播与分享** | 有效果图与 52 天甘特图 | 缺符合小红书/朋友圈传播的“新家进度节点分享海报卡片”（可结合脱敏授权） |

---

## 三、高杠杆新功能规划（P0 / P1 / P2 优先级）

### 规划原则
1. **真刚需优先**：解决业主“怕超支、怕增项、怕扯皮、怕隐蔽失联”的硬痛点。
2. **真 AI + HITL 闭环**：拒绝“套壳聊天机器人”。每个 AI 能力必须做到：**复用后端已有基建 + 绑定当前项目上下文 + 强制输出原文引用/置信边界 + 关键写操作经人工/业主确认**。
3. **克制页面数量**：重构过重的 `project` 单页，不盲目堆砌 15 个二级页。

| 优先级 | 模块名称 | 解决痛点 | 面试演示亮点（20K+ AI 全栈视角） | 实现成本 |
|---|---|---|---|---|
| **P0** | **1. AI 装修避坑顾问（RAG + 项目上下文）** | 业主随时查工艺、核对合同/标准、判断是否被忽悠 | 直接打通 `pgvector` + `bge-m3` 混合 RAG、引用 `[文档标题 p.页码]` 精准溯源、双层拒答零幻觉、关联当前项目隐蔽/阶段上下文 | **低**（后端 API 已就绪，主要是小程序端新页 + 轻微上下文透传） |
| **P0** | **2. 资金与预算台账（Budget Ledger & Milestones）** | 业主最怕“黑盒报价、越装越贵” | 将“合同基价 + 已确认变更自动滚入（Change Order Roll-up）+ 空间估算对照 + 分期付款节点”做成单层 `1px` 瑞士制图账本，体现严谨领域建模 | **中**（新增 2 张表 + 2 组路由 + 1 个新页面/入口） |
| **P0** | **3. 验收整改闭环（Snag List / Punch List）** | 巡检拍出 `fail/warning` 后无下文、扯皮 | 接通 VLM 质检缺陷 → **结构化整改单** → 状态机闭环（`open`→`rectified`→`verified`）+ **业主端“复验确认 / 退回重改 / 自拍上报隐患”**，形成真正多模态 AI→业务闭环 | **中**（新增 1 张表 + 2 组路由 + 升级巡检视图与详情抽屉） |
| **P0** | **4. 竣工维保数字护照（Handover Dossier）** | 入住后查不到水电管线、质保无凭证 | **零新后端重构**，直接把已有的 `GET /handover-dossier` + `spatial-plan/validate` 封装成高颜值“新家数字护照”页面，一键查看隐蔽工程质保卡与 6 规则安全校核结果 | **低**（后端已有接口，纯前端高杠杆呈现） |
| **P1** | **5. AI 增项/报价透明审校卡片** | 变更单 `impact` 看不懂、不知是否虚高 | 在 `change` 页点击“AI 辅助核对”，结合 `knowledge` RAG 标准工艺单价区间与合同边界，输出风险提示（不替代人工审批） | 中 |
| **P1** | **6. `project` 单页瘦身与 31 SKU 进场核对** | 原 `project.wxml` 590 行过重、选材无到货状态 | 将 52 天甘特图、巡检、维保手册分流到对应子页/分段，为 `RoomCatalogItem` 增加进场签收状态 | 中 |
| **P2** | **7. 节点进度分享海报卡片（Canvas 2D）** | 业主想发朋友圈/小红书晒装修进度 | 在获得脱敏授权后生成瑞士建筑风进度卡片（纯前端 Canvas 2D），带项目名/进度%/户型网格 | 中 |
| **P2** | **8. 微信订阅消息推送与真机语音直达** | 待确认变更、质检不合格需要及时触达 | 接入微信订阅消息模板（上线前需真实 AppID 与模板审核） | 高（受限于微信审核） |

---

## 四、P0 核心模块完整落地方案

### 4.1 信息架构（IA）与导航规划：升级为 **4 Tab**

**结论：将底部 Tab 从 3 个升级为 4 个**，将低频的「资料与隐私」收敛为「我的」或保留在首页右上角/个人中心，释放高价值黄金位给业主最高频的 **「AI 顾问」** 与 **「预算与变更」**（或将预算作为「项目」下的高频子页，Tab 4 设为「我的」承载隐私与维保手册）。

**推荐最优 4 Tab 方案（最克制、最符合微信原生习惯）：**

| Tab 位置 | 名称 | 页面路径 | 定位与职责 | 图标建议（81×81px 线稿/实心） |
|---|---|---|---|---|
| **Tab 1** | **我的家** | `pages/index/index` | 项目总览 Hero、资金/进度/待整改/待变更 4 格账本、快捷入口、需求记录、AI 顾问浮动/直达入口 | 极简房屋线框 |
| **Tab 2** | **装修项目** | `pages/projects/projects` | 项目列表（切入 `project` 精简详情页，内含：户型网格、效果图画廊、52 天甘特图、分阶段验收与整改入口） | 建筑平面格线 |
| **Tab 3** | **AI 顾问** | `pages/advisor/advisor` | **新增核心页**：RAG 装修避坑与工艺问答（关联当前项目上下文、引用溯源、快捷提问芯片、历史会话） | 极简对话方框 |
| **Tab 4** | **我的**（原隐私页升级） | `pages/privacy/privacy` | 整合：**《竣工维保数字护照》入口**、**预算台账入口**、资料与隐私边界、营销授权、删除资料、身份状态 | 极简档案人像 |

**新增子页面（共 3 个新页，控制总页面数在 10 页以内）：**
1. `pages/advisor/advisor`（Tab 3：AI 装修避坑顾问）
2. `pages/budget/budget`（二级页：预算与资金台账，从首页/项目详情/我的进入）
3. `pages/handover/handover`（二级页：新家数字护照与 10 年隐蔽维保手册，从项目详情/我的进入）
4. `pages/snags/snags`（二级页：验收与整改闭环 Snag List，也可先以「项目详情 → 巡检与整改」独立页承载，避免 `project.wxml` 继续膨胀）

> **为什么不把「预算」放 TabBar？** 资金台账虽然重要，但业主在装修中后期并非每天改动；而「AI 顾问」是贯穿前期避坑、中期核对工艺、后期维保的高频入口，且是面试演示第一眼的核心亮点，放在 Tab 3 转化与演示效率最高。

---

### 4.2 每个 P0 新增/升级页面的详细交互规格

#### A. `pages/advisor/advisor` — AI 装修避坑与工艺顾问（Tab 3）

- **核心价值**：把后端已评测 **Recall@1 97.2% / 引用准确率 100%** 的混合 RAG 工作台搬进业主掌心，回答“防水刷多高”、“水电打压多少公斤”、“腻子干透要几天”、“我家主卫防水做到哪一步了”等问题。
- **数据绑定**：
  - 默认自动绑定业主当前活跃项目的 `project_id`（顶栏轻量切换器支持切换或“通用工艺知识”）。
  - 请求走 `POST /api/v1/knowledge/query`（注：微信小程序端对 SSE `chunked` 流式解析支持需依赖 `enableChunked: true` + `onChunkReceived` 手动解码 UTF-8，首期 P0 建议先稳健接入同步接口 `/knowledge/query` 保证 100% 兼容性，P1 再增强打字机流式体验）。
- **核心交互与状态**：
  - **空态（零对话）**：展示当前项目上下文条（例如：`当前绑定：108㎡现代原木 · 水电隐蔽阶段`）+ 4 个高价值快捷提问芯片（`闭水试验标准`、`水电打压验收规范`、`增项避坑注意点`、`乳胶漆开裂预防`）+ 极简免责提示（`AI 仅基于已收录工艺规范作答，不替代合同条款与现场监理判定`）。
  - **回答卡片（单层细线账本风）**：正文支持基础段落换行与重点加粗；回答下方紧跟**原文引用脚标列表**（例如 `[1] 水电隐蔽验收标准 p.3`），点击可展开切片原文预览弹窗；若触发后端双层拒答（`refused: true`），以中性浅灰/琥珀细线提示“当前知识库未收录该条款，建议咨询项目经理”。
  - **历史会话**：右上角图标打开底部抽屉（`GET /knowledge/sessions`），支持继续追问或删除会话（`DELETE /knowledge/sessions/{id}`）。
  - **异常处理**：组织 Token 预算耗尽（HTTP `429`）提示“今日 AI 咨询额度已满，请明日再试或直接联系项目经理”；网络超时保留用户输入框文本并允许一键重试。

#### B. `pages/budget/budget` — 预算与资金台账

- **核心价值**：解决业主最大焦虑“到底花多少钱、有没有偷偷超支、下期该付多少”。
- **区块结构**：
  1. **总账 KPI 带**（3 列 `1px` 细线分割，开启 `tabular-nums`）：`合同基价`、`已确认变更`（`+` 朱砂红 / `-` 森绿）、`当前预估总价`。
  2. **资金水位进度条**：石墨黑进度条展示 `已支付金额 / 当前预估总价` 百分比，右侧显示 `待支付金额`。
  3. **分期付款里程碑账本（Milestones）**：单张白卡 + `1px` 横线分隔每期节点（如：`开工首付款 30%`、`水电验收合格 35%`、`泥木验收合格 30%`、`竣工交付质保 5%`）。每行展示：节点名、关联验收前置条件、金额、到期日/支付状态徽章（`已付` / `待验收放款` / `待支付` / `未到期`）。
  4. **空间预算 vs 变更明细**：切换分段 Tab `空间估算对照`（复用 `SpatialPlan.rooms[].budget_estimate_yuan`）与 `变更增减明细`（仅显示非 `draft` 变更，突出 `confirmed` 已滚入总价的项，点击跳 `pages/change/change`）。
- **空态与权限**：
  - 未录入合同预算的早期项目，自动降级显示“方案估算视图”（复用 `SpatialPlan` 预算合计与 A/B 方案对比），并提示“正式签订合同后，分期付款节点将同步至此”。
  - **客户仅只读查看**，无权篡改金额；金额确认通过“工程变更确认”联动滚入（严格守住“变更最终由客户确认”的业务铁律）。

#### C. `pages/snags/snags` — 验收与整改闭环（Snag List）

- **核心价值**：把 RenoFlow 原本“只读”的每日工地巡检，升级为可闭环的**发现缺陷 → 指派整改 → 提交复验 → 业主确认销项**工作流。
- **状态机**：
  - `open`（待整改，朱砂红 `#C83E2B`）→ 员工处理完成 → `rectified`（待业主复验，琥珀 `#9A5B13`）→ 业主操作：
    - 点击「确认整改通过」→ `verified`（已销项，森绿 `#1F6F4A`）
    - 点击「仍有问题，退回重改」→ 回到 `open` 并附带退回备注
- **核心交互**：
  - 顶部分段筛选：`全部` / `待整改` / `待我复验` / `已销项`。
  - **一键从巡检 AI 缺陷生成**：员工在后台进行 VLM 工地巡检识别出 `defects` 时，支持一键转成 Snag 整改单并同步业主端。
  - **业主自拍上报隐患**：右下角或底部单按钮「上报现场问题」，选择空间房间 + 上传实拍图（复用 `authorizeMedia()` 隐私弹窗与 `/api/v1/assets` 上传）+ 简要描述，提交后生成 `status="open"`、`source="customer_report"` 的整改单，项目组在 PC 后台立即可见。

#### D. `pages/handover/handover` — 新家数字护照与 10 年隐蔽维保手册

- **核心价值**：直接消费后端已就绪的 `GET /api/v1/projects/{project_id}/handover-dossier` 与 `POST /api/v1/projects/{project_id}/spatial-plan/validate`，形成“从施工到入住后 10 年”的交付闭环。
- **核心区块**：
  1. **护照扉页**：项目名称、建筑面积、竣工/当前状态、隐蔽工程建档完成度（`verified / total`）、6 规则安全合规校验结果徽章（如 `6/6 规则通过`）。
  2. **隐蔽工程维保清单**：按空间/系统类型（给水、排水、强弱电、防水、燃气、固定定制柜）分组细线账本，标注质保年限（如水电/防水 5–10 年）、规格型号、打压/闭水验收备忘。
  3. **6 规则安全校核摘要**：展示 `validate_spatial_plan` 返回的确定性校验项（承重墙保护、湿区防水、燃气红线等），增强工程专业可信度。
  4. **一键复制维保档案摘要**：调用 `wx.setClipboardData` 复制脱敏结构化文本（不含私钥/内部 ID），方便业主存备忘录或发给家人/物业。

#### E. `pages/project/project` — 现有 590 行单体页瘦身改造

- **保留**：顶部 Hero + 4 阶段 Stepper + 3 列 KPI 带 + VIP 云监理条、6 房间户型进度网格 + 3-Tab 空间检查器、效果图画廊（含 360° 全景环视）、变更与确认入口、任务精简预览。
- **拆出 / 引流**：增加一个单层 `1px` 细线“交付档案快捷栏”（直达 `预算台账`、`验收整改(N)`、`维保数字护照`、`问 AI 顾问`）；52 天甘特图与冗长巡检列表可默认折叠（保留最近 2 条 + “查看全部巡检与整改 ›”）。

---

### 4.3 后端数据模型与 REST API 契约（对齐现有 FastAPI + SQLAlchemy + JWT）

严格遵循现有 `server/app/models.py` 风格（UUID 字符串主键、强制 `organization_id` 租户隔离、`owned()` 客户归属校验、`audit()` 审计留痕、SQLite/PostgreSQL 双兼容）：

#### 1. 新增 SQLAlchemy 模型（建议加在 `server/app/models.py`）

```python
class BudgetMilestone(Base):
    """分期付款里程碑与资金节点台账（按项目维度）。"""
    __tablename__ = "budget_milestones"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(String(36), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(120))          # 如：水电验收合格款
    stage_key: Mapped[str] = mapped_column(String(32))       # deposit | mep | carpentry | handover
    ratio_pct: Mapped[float] = mapped_column(Float, default=0.0)
    amount_yuan: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(24), default="planned")
    # planned | awaiting_acceptance | due | paid
    due_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
```

同时在 `Project` 表**增量补充可选字段**（通过安全默认值或 Alembic 迁移保持零破坏兼容）：
- `contract_budget_yuan: Mapped[int | None]`（合同基价，空则前端自动回退展示空间估算总价）
- `change_requests` 表可选补充 `cost_delta_yuan: Mapped[int | None]`（结构化费用增减，空则默认 0，不影响既有纯文本 `impact`）

```python
class SnagItem(Base):
    """验收缺陷与整改闭环单（Punch List / Snag List）。"""
    __tablename__ = "snag_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(String(36), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    inspection_id: Mapped[str | None] = mapped_column(ForeignKey("site_inspections.id"), nullable=True, index=True)
    room_id: Mapped[str] = mapped_column(String(64), index=True)
    room_name: Mapped[str] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    severity: Mapped[str] = mapped_column(String(20), default="warning")   # info | warning | critical
    source: Mapped[str] = mapped_column(String(24), default="ai_vision")   # ai_vision | staff | customer_report
    status: Mapped[str] = mapped_column(String(24), default="open")        # open | rectified | verified
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"), nullable=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    customer_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
```

#### 2. 新增 REST API 路由契约

| 方法与路径 | 角色权限 | 核心逻辑与返回值 |
|---|---|---|
| `GET /api/v1/projects/{project_id}/budget` | `get_current_user` + `owned()` | 聚合返回：`contract_budget_yuan`、`spatial_estimate_yuan`、`confirmed_changes_delta_yuan`、`current_total_yuan`、`paid_yuan`、`pending_yuan`、`milestones[]`、`confirmed_changes[]`（客户不可见 `draft` 变更） |
| `POST /api/v1/projects/{project_id}/budget/milestones` | `require_staff` + `owned()` | 新增/更新分期付款节点（写入审计日志） |
| `POST/PATCH /api/v1/budget/milestones/{milestone_id}` | `require_staff` + `owned()` | 更新节点状态（`due`/`paid`）及 `paid_at` |
| `GET /api/v1/projects/{project_id}/snags` | `get_current_user` + `owned()` | 支持按 `status` / `room_id` 筛选，返回整改闭环列表 + 各状态计数 |
| `POST /api/v1/projects/{project_id}/snags` | `get_current_user` + `owned()` | 员工可建任意 `source`；**客户仅限 `source="customer_report"`**，初始强制 `status="open"` |
| `POST/PATCH /api/v1/snags/{snag_id}` | `get_current_user` + `owned()` | **严格状态机校验**：客户**只能**将 `rectified` → `verified` 或 `rectified` → `open`（退回）；员工可将 `open` → `rectified`，不可越权直接把 `open` 改为 `verified`（除非系统特例留痕） |

> **关键兼容约束**：所有修改类接口必须同时挂 `@router.post` 与 `@router.patch`，完全兼容 `miniprogram/utils/api.ts` 现有请求封装。

#### 3. 演示 Seed 数据建议（扩展 `server/app/services/showcase.py`）

在 `seed_flagship_showcase()` 108㎡ 样板项目中幂等补充：
- `contract_budget_yuan = 198000`（19.8 万整装基价）
- **4 条分期付款节点**：开工首付款 30%（59,400，`paid`）、水电验收款 35%（69,300，`paid`）、泥木验收款 30%（59,400，`awaiting_acceptance`）、竣工质保尾款 5%（9,900，`planned`）
- **1 条已确认变更**（`cost_delta_yuan = +6800`，厨房零嵌冰箱位定制柜深化）+ **1 条待客户确认变更**（`cost_delta_yuan = +3200`，阳台增设隐形晾衣架）
- **3 条整改闭环单（SnagItem）**：1 条 `open`（主卫墙面防水返工，来源 `ai_vision`）、1 条 `rectified`（厨房弱电箱标签补齐，待业主点「确认复验」）、1 条 `verified`（客厅地砖空鼓已重铺复验通过）

这样面试官一打开小程序，无需手动造数据即可完整演示“AI 问答引用溯源 → 资金台账 → 变更滚入 → 验收复验销项 → 10 年维保手册”的全闭环！

---

### 4.4 AI 深度结合点与安全护栏

1. **AI 避坑与工艺顾问（真 RAG + 项目上下文）**：
   - 在 `knowledge/query` 调用时传 `project_id`，后端 `permitted_documents()` 自动同时检索组织公开 SOP（`org_shared`）与该业主可见项目附件（`project_scoped`），**严格杜绝跨客户/跨租户知识泄露**。
   - **可信度设计**：每条回答强制渲染后端 `citations[]` 与 `citation_check` 状态（verified / ungrounded）；触发双层拒答时不编造工艺标准。
2. **多模态 VLM 巡检 → 结构化 Snag 整改闭环**：
   - 沿用现有 `inspect_site_photo()` 输出的 `detected_defects`，通过确定性映射或一键按钮落库为 `SnagItem`，让“AI 看到的问题”真正进入可追踪、可签字、可复验的工程状态机。
3. **业主侧隐私与合规边界**：
   - 上传现场问题实拍图前必须走 `authorizeMedia()`（`wx.requirePrivacyAuthorize`）。
   - AI 顾问页明确声明：“内容基于项目已归档规范与 AI 检索生成，仅供装修参考，涉及结构安全、合同计价与验收结论以双方书面确认及监理现场判定为准。”

---

## 五、Stitch 视觉设计简报（严格对齐 `DESIGN.md`）

### 全局视觉铁律（所有 Stitch Prompt 必带）
- **Color Palette**：`#F6F6F7` 画布底色 / `#FFFFFF` 单层白卡 / `#141416` 瑞士石墨黑（主标题、核心数字、主按钮） / `#52525B` 次级正文 / `#71717A` 辅助元信息 / `#E4E4E7` 1px 建筑细线 / `#C83E2B` 建筑朱砂红（**严格 ≤ 5% 面积**，仅用于激活态 Tab、待确认/待整改数字与提示条）。
- **Semantic Badges**（极低饱和浅底细线标签，无圆点）：成功 `#ECF7F1`/`#1F6F4A`、警示 `#FEF6EC`/`#9A5B13`、待确认/待整改 `#FDF2F0`/`#C83E2B`。
- **Elevation & Layout**：`box-shadow: none`，**绝对禁止 Card-in-Card（白卡内再套圆角边框小卡）**，内部条目一律用 `1px solid #E4E4E7` 横线或竖线账本分割。
- **Typography**：无衬线主字体（Plus Jakarta Sans / PingFang SC），数字强制 `tabular-nums`，编号/面积/单价可用等宽字体。
- **Iconography**：**零 Emoji 图标**，仅使用极细单色线条几何图标（1.5px 描边）。
- **Viewport**：微信小程序 `375×812px` 移动竖屏，顶部导航栏 `#F6F6F7`，底部 4 Tab 白底栏（`我的家 / 装修项目 / AI 顾问 / 我的`）。

### 页面 1：`pages/advisor/advisor`（AI 装修避坑顾问）

- **区块顺序（从上至下）**：
  1. **简洁顶栏**：标题 `AI 装修顾问`，右侧纯文字按钮 `历史`。
  2. **项目上下文细线条**（`#F4F4F5` 凹陷底，`1px solid #E4E4E7`）：`当前关联：静安府 108㎡ · 水电隐蔽阶段` + 右侧 `切换 ›`。
  3. **对话消息流**：
     - 用户气泡：右对齐，石墨黑 `#141416` 实心底，白字，`8px` 圆角，无多余头像装饰。
     - AI 回答块：左对齐，纯白 `#FFFFFF` 单层细线卡，正文清晰分段；底部用 `1px` 细横线隔出 **来源引用栏**（如 `[1] 水电隐蔽验收规范 p.3`、`[2] 防水闭水试验 SOP p.2`，可点击查看原文切片）。
     - **核心样例数据**：
       - 用户提问：`主卫闭水试验要做多久？楼下漏水怎么判断？`
       - AI 回答：`按照已归档工艺标准，卫生间防水涂刷高度淋浴区不低于 1800mm，闭水试验蓄水深度 20–30mm，持续不少于 48 小时。需在 24 小时及 48 小时分别到楼下对应顶面及管根四周巡检无渗水、无水渍方可签署验收。`
       - 引用条：`[1] 卫生间防水与闭水试验 SOP p.2` · `已核验引用`
  4. **快捷提问芯片行**（空态或输入框上方横滑）：`闭水试验标准`、`水电打压规范`、`增项避坑`、`腻子验收`。
  5. **底部固定输入栏**：白底顶部 `1px` 细线，浅灰圆角输入框（`问工艺标准、避坑或合同疑问…`）+ 左侧单色麦克风图标（预留语音）+ 右侧石墨黑方圆角发送按钮。

### 页面 2：`pages/budget/budget`（预算与资金台账）

- **区块顺序（从上至下）**：
  1. **简洁顶栏**：返回箭头 + 标题 `预算与资金台账`。
  2. **总账 Hero 白卡**：
     - 顶部标题行：`静安府 108㎡ 整装总账` + 右侧等宽状态标签 `施工中`。
     - 大号主数字：`¥204,800`（`tabular-nums`，`28px` 粗体），副标题 `当前预估总价（含已确认变更）`。
     - 底部无缝 3 列 `1px` 细线 KPI 带：`合同基价 ¥198,000` | `已确认变更 +¥6,800`（朱砂红微字） | `待支付 ¥76,100`。
     - 细石墨黑支付进度条：`已支付 ¥128,700（62.8%）`。
  3. **分期付款节点账本**（单张白卡，内部 `1px` 横线分隔 4 行）：
     - `开工首付款 30%` · `¥59,400` · 标签 `已支付`（森绿）
     - `水电验收款 35%` · `¥69,300` · 标签 `已支付`（森绿）
     - `泥木验收款 30%` · `¥59,400` · `验收合格后放款` · 标签 `待验收`（琥珀）
     - `竣工质保尾款 5%` · `¥9,900` · 标签 `未到期`（中性灰）
  4. **分段切换栏**：`变更增减明细` | `空间估算对照`（选中态石墨黑底白字）。
     - 示例变更行：`厨房零嵌冰箱位定制柜深化` · `已确认滚入` · `+¥6,800`
     - 示例变更行：`阳台增设隐形晾衣架` · `待您确认`（朱砂红） · `+¥3,200`

### 页面 3：`pages/snags/snags`（验收与整改闭环）

- **区块顺序（从上至下）**：
  1. **简洁顶栏**：返回箭头 + `验收与整改` + 右侧 `共 3 项`。
  2. **统计与筛选一体栏**：分段 Tab `全部(3)` | `待整改(1)` | `待我复验(1)` | `已销项(1)`（高亮待复验数字用朱砂红）。
  3. **整改单细线列表**（每张单层白卡，不套内卡）：
     - **待我复验卡片示例**（突出业主强确认）：
       - 顶部：`厨房 · 强弱电` + 右侧琥珀徽章 `待您复验`
       - 标题：`弱电箱回路标签补齐与理线扎带规范`
       - 说明：`项目组已于 2026-12-30 完成整改并上传现场图，请核对。`
       - 底部等宽双按钮：白底细边 `退回重改` + 石墨黑实心 `确认整改通过`
     - **待整改卡片示例**：
       - 顶部：`主卫 · 防水工程` + 右侧朱砂红徽章 `待整改`
       - 标题：`管根阴角防水涂刷高度不足 1800mm`
       - 元信息：`AI 视觉质检识别 · 限期 2027-01-05`
  4. **底部吸底操作栏**：全宽石墨黑主按钮 `上报现场新问题`（点击调用拍照/相册 + 空间选择抽屉）。

### 页面 4：`pages/handover/handover`（新家数字护照与 10 年维保手册）

- **区块顺序（从上至下）**：
  1. **简洁顶栏**：返回箭头 + `新家数字护照`。
  2. **档案扉页白卡**：
     - 标题：`静安府 108㎡` + `10 年隐蔽维保档案`
     - 2×2 无间隙 `1px` 十字细线账本：`建筑面积 108 ㎡` | `隐蔽建档 12 / 14 项` | `安全校核 6 / 6 通过` | `服务等级 VIP 云监理`
  3. **隐蔽工程维保清单**（单张白卡，内部 `1px` 横线分组）：
     - `给水管道 · 厨房/主卫` · `PPR 抗菌热熔管 · 0.8MPa 打压 30 分钟` · `已验收建档`
     - `防水工程 · 主卫` · `柔性聚合物防水 · 48h 闭水无渗漏` · `施工中`
     - `强弱电布线 · 全屋` · `阻燃 PVC 套管 · 强弱电间距 ≥300mm` · `已验收建档`
  4. **6 规则安全校核清单**：简洁勾选项列表（承重外墙保护、燃气红线间距、湿区防水等级等）。
  5. **底部操作**：石墨黑主按钮 `复制脱敏维保摘要`。

---

## 六、实施顺序与验证清单（下一步开发建议）

1. **后端先行（1 天内可闭环）**：扩展 `models.py`（`BudgetMilestone`、`SnagItem` 及可选字段）、新增 `routers/budget.py` 与 `routers/snags.py`（全部同时挂 `POST`/`PATCH` 别名）、补充 `showcase.py` Seed 数据、新增 `pytest` 单元测试验证 JWT 客户隔离与状态机越权拦截。
2. **小程序 P0 落地（1–2 天）**：
   - 更新 `miniprogram/app.json`（升级 4 Tab + 注册 `advisor`、`budget`、`snags`、`handover`）与 1 套 `81×81px` 极简 Tab 图标；
   - 接入 `pages/advisor/advisor`（复用现有 `/knowledge/query`）与 `pages/handover/handover`（复用现有 `/handover-dossier` + `/spatial-plan/validate`）；
   - 落地 `pages/budget/budget` 与 `pages/snags/snags`，并瘦身 `pages/project/project`；
   - 在 `miniprogram/utils/api.ts` 中为新增接口补齐强类型与纯逻辑单测。
3. **交付门禁**：运行 `make verify`（后端 `pytest` + Admin `typecheck/lint/build` + 小程序 `npm run build && npm run typecheck && npm test`）及 `unslop-anything detect` 确保零违规色值与零 Card-in-Card。
