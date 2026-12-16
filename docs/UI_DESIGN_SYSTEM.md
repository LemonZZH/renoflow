# RenoFlow 双身份 UI 设计规范与 3D 空间沙盘契约（UI Design System）

RenoFlow 服务两类心理预期截然不同的用户：**追求高信息密度、精确工程控制的装修企业团队**，以及**期待温暖、透明、无压力交付体验的房屋业主**。因此，我们在设计系统层面打破“一套后台皮肤套两类人”的传统做法，建立了清晰分层的 **双身份视觉语言（Dual-Identity Design Language）** 与跨端一致的 **3D/2D 空间沙盘交互契约**。

---

## 1. 双身份设计定位对照

| 维度 | 员工端 · RenoFlow Pro Studio（PC 工程控制台） | 业主端 · RenoFlow · 我的家（PC 客户门户 + 微信小程序） |
| --- | --- | --- |
| **视觉隐喻** | Precision Architectural Slate（精密建筑工程蓝图 × 深色导航轨） | Warm Residential Linen（自然原木亚麻 × 陶土暖居画册） |
| **核心情绪** | 冷静、精准、高效率、强审计感 | 温暖、安心、透明、无 B2B 术语压迫感 |
| **适用路由 / 端侧** | `/overview`、`/leads`、`/projects/:id/*`、`/knowledge`、`/marketing`、`/audit`、`/staff` | PC `/customer`、`/customer/projects/:id` + 微信小程序全 7 页 |
| **登录页动态切换** | `Login.tsx` 选中「公司工作台」→ 切换至 Slate 深蓝工程画布与徽章 | `Login.tsx` 选中「客户体验」→ 平滑过渡至 Warm Linen / Terracotta 暖居画布 |
| **技术实现作用域** | `admin/src/global.css` `:root` + Ant Design Pro v6 `ProLayout` | PC：`.rf-customer-portal` + AntD `ConfigProvider` 局部覆盖<br/>小程序：`miniprogram/app.json` + `miniprogram/app.wxss` |

---

## 2. 设计 Token 完整对照表

### 2.1 员工控制台 Token（Precision Architectural Slate）

定义位置：`admin/src/global.css`（`:root`）

| 语义分类 | CSS 变量 | 色值 / 规格 | 用途说明 |
| --- | --- | --- | --- |
| **画布底色** | `--canvas` | `#F4F6FA` | 全局工作台背景（顶部微蓝径向光晕） |
| **卡片表面** | `--surface` / `--surface-subtle` | `#FFFFFF` / `#F8FAFC` | ProCard、ProTable 与次级信息容器 |
| **深色侧边轨** | `--rail` / `--rail-elevated` | `#0F172A` / `#172338` | 左侧工程导航栏（渐变 `#0B1324 → #0F172A`） |
| **品牌主色** | `--brand` / `--brand-hover` | `#1E3A5F` / `#162D4C` | 核心结构色、强调标题与选中态底座 |
| **交互高亮色** | `--accent` / `--accent-soft` | `#2563EB` / `#EFF6FF` | 主要按钮、聚焦轮廓、链接与当前菜单蓝条 |
| **文字层级** | `--ink` / `--ink-secondary` / `--muted` | `#0F172A` / `#334155` / `#64748B` | 主标题 / 正文 / 辅助元信息 |
| **边框与分割线** | `--line` / `--line-strong` | `#E2E8F0` / `#CBD5E1` | 卡片描边、表格分割线 |
| **状态语义色** | `--success` / `--warning` / `--danger` | `#059669` / `#D97706` / `#DC2626` | 完工验收 / 待核对风险 / 高危拦截或报错 |
| **圆角体系** | `--radius-sm` / `-md` / `-lg` | `8px` / `12px` / `16px` | 控件 / 嵌套卡 / 顶层 ProCard |
| **字体栈** | `--font-sans` / `--font-mono` | Plus Jakarta Sans, Inter, PingFang SC / JetBrains Mono | 中文无衬线 + 等宽数字/Trace ID |

### 2.2 业主门户与微信小程序 Token（Warm Residential Linen）

定义位置：PC `admin/src/pages/Customer.tsx`（`CUSTOMER_PORTAL_THEME`）+ `admin/src/global.css`（`.rf-customer-portal`）；小程序 `miniprogram/app.json` + `miniprogram/app.wxss`

| 语义分类 | PC `ConfigProvider` Token | 小程序 `app.wxss` / `app.json` | 色值 | 用途说明 |
| --- | --- | --- | --- | --- |
| **暖麻画布** | `colorBgLayout` | `page { background }` / `navigationBarBackgroundColor` | `#FAF7F2` | 全局柔和纸感画布 |
| **温润纸卡** | `colorBgContainer` | `.card { background }` / `tabBar.backgroundColor` | `#FFFDF9` | 内容卡片与底栏容器 |
| **软砂描边** | `colorBorder` / `colorBorderSecondary` | `.card { border }` | `#E8DFD3` / `#EAE0D5` | 低对比度精致边框 |
| **陶土主色** | `colorPrimary` / `Hover` / `Active` | `.primary` / `tabBar.selectedColor` | `#C26D3D`（悬停 `#A8582C`，按钮渐变 `#C97343 → #B55D30`） | 主要行动按钮、品牌圆点与选中态 |
| **森林鼠尾草** | `colorSuccess` | 进度条与已完工徽章 | `#2E6F5E`（浅底 `#E9F3EF`） | 任务/施工进度、已验收状态 |
| **暖琥珀提醒** | `colorWarning` | 待您确认徽章 | `#C87D28` / `#C97A16`（浅底 `#FDF3E3`） | 待确认变更提醒横幅 |
| **赭红警示** | `colorError` | `.danger` | `#B84233` | 撤权/删除确认与风险警示 |
| **暖炭文字** | `colorText` / `Secondary` / `Tertiary` | `page { color }` / `.sub` / `.eyebrow` | `#2C241E` / `#6B5D52`（小程序 `#7A6B5F`） / `#8E7F73` | 主标题 / 正文说明 / 弱辅助提示 |
| **圆角与阴影** | `borderRadius: 12`, `LG: 16`, Card `18` | `.card { border-radius: 24rpx }` / 按钮 `999rpx` | `0 8rpx 28rpx rgba(44,36,30,0.06)` | 舒展温和的消费级触感 |

---

## 3. 组件层级与页面骨架架构

```mermaid
flowchart TB
    subgraph PC["PC Web 应用 (Ant Design Pro v6 / Umi Max)"]
        LOGIN["Login.tsx\n双角色动态主题切换"]
        GUARD["RequireSession Wrapper\n强制 /auth/me 服务端校验"]
        subgraph STAFF["Staff Studio (ProLayout 深色侧栏)"]
            OV["Overview.tsx\nKPI 概览 + 快捷运营入口"]
            LD["Leads / LeadDetail\n线索表 + AnalysisReview 人工审批"]
            PW["ProjectWorkspace.tsx\n概览 · 3D 沙盘 · 资料 · 任务变更 · 汇报 · 营销"]
            KB["Knowledge.tsx\n多轮 RAG 对话 + 工具轨迹 + 引用溯源"]
            AU["Audit.tsx\n观测概览 (P50/P95/预算/降级) + Trace Drawer"]
            ST["Staff.tsx\n仅 company_admin 团队治理"]
        end
        subgraph CUST["Customer Home Portal (.rf-customer-portal + ConfigProvider)"]
            CH["Customer.tsx\n暖居顶栏 · 4 阶段旅程条 · 待您确认横幅"]
            CT["SpatialTwin3D (theme='customer', editable=false)\n我的家 3D 施工沙盘"]
        end
    end

    subgraph MP["原生微信小程序 (7 页 · Warm Residential)"]
        MI["pages/index\n我的家首页 + 4 阶段旅程 + 快捷入口"]
        MPJ["pages/project\n交互式户型空间进度图 + 房间抽屉 + 变更确认"]
        MOTH["intake / result / projects / change / privacy\n完整需求提交 · 隐私授权 · 撤权删除"]
    end

    LOGIN --> GUARD
    GUARD -->|"STAFF_ROLES"| STAFF
    GUARD -->|"customer"| CUST
```

### 业主端 4 阶段旅程条（双端统一心智）
PC 客户门户（`Customer.tsx` `JourneyStepper`）与微信小程序（`pages/index`、`pages/project`）共享同一套 4 阶段居住交付进度模型，避免向业主暴露内部 B2B 状态字样：
1. **需求提交**（记录居住想法与户型偏好）
2. **方案核对**（确认预算、风格与排期）
3. **施工交付**（实时追踪各房间节点与变更）
4. **竣工验收**（整体验收与暖居交付）

---

## 4. 3D 装修空间数字孪生交互与降级契约（`SpatialTwin3D.tsx`）

`admin/src/components/SpatialTwin3D.tsx` 是完全自包含、**零外部 CDN 模型/贴图 URL**（100% 适配离线 Docker 与 CI）的程序化 Three.js 建筑空间孪生组件。

### 4.1 组件接口契约

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `projectId` | `string` | 必填 | 项目 ID，组件挂载后自动拉取 `GET /api/v1/projects/{id}/spatial-plan` |
| `projectName` | `string?` | — | 顶栏项目名展示 |
| `theme` | `'staff' \| 'customer'` | `'staff'` | `'staff'` 使用深蓝建筑蓝图布光；`'customer'` 使用暖阳亚麻住宅布光 |
| `editable` | `boolean` | `false` | 员工端开启后允许调整房间施工阶段、进度滑块与用材备注，并调用 `PUT /api/v1/projects/{id}/spatial-plan` 实时同步业主端 |
| `token` | `string?` | `''` | Bearer JWT；无凭证或接口暂未就绪时自动回退至 `buildFallbackSpatialPlan(projectId, detail)` 确定性渲染 |
| `detail` | `Detail?` | — | 项目详情对象，用于离线降级时融合真实任务与变更状态 |
| `onSaved` | `(plan: SpatialPlan) => void` | — | 员工保存空间方案成功后的回调 |

### 4.2 视觉编码与交互控制

1. **六阶段地面语义色编码（双主题自适应）**：
   - `demolition`（拆改砌筑）：Staff `#475569` / Customer `#B6896B`
   - `mep`（水电布管）：Staff `#2563EB` / Customer `#C26D3D`
   - `waterproof`（防水隐蔽）：Staff `#0891B2` / Customer `#3B7A6B`
   - `carpentry`（泥木安装）：Staff `#D97706` / Customer `#C87D28`
   - `finishing`（油漆软装）：Staff `#4F46E5` / Customer `#A8582C`
   - `done`（完工验收）：Staff `#059669` / Customer `#2E6F5E`
2. **四类悬浮空间点位（`SpatialPin`）**：
   - `checkpoint`（验收节点 `#059669`）、`risk`（风险提示 `#DC2626`）、`change`（变更确认 `#D97706`）、`material`（主材规格 `#2563EB`）。
3. **相机与图层交互**：
   - 拖拽旋转 + 滚轮缩放（`OrbitControls`），内置 3 组平滑插值相机预设：`等轴测 3D`、`顶视平面`、`重置视角`。
   - **施工阶段图层筛选**：`全览` / `拆改水电` / `防水隐蔽` / `泥木安装` / `完工状态`，未命中图层的房间半透明淡出，聚焦当前作业面。
   - **Raycasting 点击选中房间**：右侧建筑巡检面板实时联动展示该房间面积、当前阶段、完成度、主材备注及该空间全部风险/变更点位；员工端可就地编辑并一键保存。

### 4.3 WebGL 自动降级至 2D SVG 平面图契约（零白屏保障）

为保证在无独立 GPU、禁用硬件加速的办公电脑或无头浏览器（Playwright / GitHub Actions CI）中**永不白屏、永不抛未捕获异常**：
- 组件在 `useEffect` 中使用 `try { new THREE.WebGLRenderer(...) } catch` 探测上下文；一旦失败立即置 `webglFailed = true` 并无缝切换至 `viewMode = '2d'`。
- 2D 模式下渲染同等精致的 **交互式 SVG 户型平面图（`.spatial-svg-stage`）**，完整保留：双主题配色、施工阶段色块、图层过滤、悬浮 Pin 徽章、点击选中房间与右侧巡检/编辑能力。
- 用户也可随时通过顶栏 `Segmented` 控件在「3D 沙盘」与「2D 平面」之间主动切换。

### 4.4 微信小程序空间进度卡片对齐（`miniprogram/pages/project/`）

受限于小程序包体积与弱网渲染性能，小程序端不强行引入重型 WebGL，而是采用与 PC 端 100% 共享同一 `GET /api/v1/projects/{id}/spatial-plan` 数据的 **原生交互式户型空间进度图**：
- 按房间网格展示客厅、厨房、主卫、主卧、次卧/书房、阳台的面积、施工阶段、进度条与待核对/风险红点徽章；
- 点击任意房间卡片，下方「房间巡检卡」即刻展开当前阶段进度、主材备注与全部检查点/风险/变更详情。
