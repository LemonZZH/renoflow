---
name: RenoFlow Design System
description: Swiss Graphite × Pure White × Vermilion Micro-Accent — achromatic architectural precision where 3D spatial plans, room renders, and site photos carry the color.
colors:
  graphite-ink: "#141416"
  graphite-hover: "#27272A"
  graphite-pressed: "#09090B"
  ink-secondary: "#52525B"
  ink-muted: "#71717A"
  canvas-ash: "#F6F6F7"
  sidebar-fog: "#F2F2F4"
  surface-white: "#FFFFFF"
  surface-recessed: "#F4F4F5"
  border-hairline: "#E4E4E7"
  border-strong: "#D4D4D8"
  vermilion-accent: "#C83E2B"
  vermilion-hover: "#A93222"
  vermilion-soft: "#FDF2F0"
  vermilion-border: "#F3CCC6"
  status-success: "#1F6F4A"
  status-success-soft: "#ECF7F1"
  status-success-border: "#C3E5D3"
  status-warning: "#9A5B13"
  status-warning-soft: "#FEF6EC"
  status-warning-border: "#F3D9B6"
  status-danger: "#B42318"
  status-danger-soft: "#FEF2F2"
  status-danger-border: "#F5C2C0"
typography:
  display:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.03em"
  page-title:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  section-title:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  body:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  caption:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0.01em"
  mono:
    fontFamily: "\"JetBrains Mono\", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0em"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.graphite-ink}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.graphite-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.graphite-ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 16px"
  card-sheet:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.graphite-ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
  input-field:
    backgroundColor: "{colors.surface-recessed}"
    textColor: "{colors.graphite-ink}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 12px"
  badge-attention:
    backgroundColor: "{colors.vermilion-soft}"
    textColor: "{colors.vermilion-accent}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
---

# Design System: RenoFlow

> **单一事实源（Single Source of Truth）**  
> 本文件是 RenoFlow 全端（PC 员工工作台、PC 业主交付门户、微信小程序）的最高视觉与交互规范。后续任何新增页面、组件修改、主题调整或重构，**必须先更新本文件再同步代码**，严禁绕过 `DESIGN.md` 在单页硬编码临时色值、字号或圆角。

---

## Overview

**Creative North Star: "Swiss Drafting Instrument（瑞士建筑制图仪）"**

RenoFlow 是一套面向真实室内设计与施工交付的双端产品。界面本身不是抢风头的装饰画，而是一台精准、冷静、完全退居幕后的“建筑制图仪”——95% 的界面表面严格克制在纯粹的中性黑白灰（石墨黑、极净白、浅冷灰）中，让 3D 空间沙盘、高清室内效果图、360° 全景图与工地实拍照片成为画面中唯一的色彩主角。

本体系刻意拒绝三代典型的“AI 生成模板审美”：
1. 拒绝深海蓝黑侧栏 + 高饱和科技蓝（2023–2024 Tailwind / v0 模板味）；
2. 拒绝紫粉霓虹渐变、发光描边与毛玻璃堆叠（2023 AI 营销模板味）；
3. 拒绝泛黄暖米底 + 大面积陶土橘 + 衬线大标题（2025–2026 Claude 系暖米色模板味）。

**Key Characteristics:**
- **95/5 消色差比例**：95% 表面为净白、极浅灰与纯石墨黑；仅 5% 的关键焦点与待确认提醒使用建筑朱砂红（`#C83E2B`）。
- **单层海拔声明**：结构层级只靠 1px 细线边框（`#E4E4E7`）与背景灰度微差表达，卡片不叠加虚浮投影，杜绝卡片套卡片（Card-in-Card）。
- **数据精度优先**：所有工期、预算、Token、延迟、面积与编号强制开启 `font-variant-numeric: tabular-nums`。
- **双端同源**：PC 端（`px`）与微信小程序端（`rpx`，以 375px 宽 `1px = 2rpx` 映射）共享同一套命名色板与层级语言。

---

## Colors

一套极度克制的中性灰阶底座，搭配单一高辨识度的建筑朱砂红作为微点缀，辅以三组低饱和工程语义色。

### Primary（品牌主墨）
- **Graphite Ink（瑞士石墨黑）** `#141416`：主按钮填充、一级标题、核心数值、当前激活态文字与芯片选中底色。
- **Graphite Hover（石墨悬停）** `#27272A`：主按钮悬停态。
- **Graphite Pressed（石墨按压）** `#09090B`：主按钮按下态。

### Accent（唯一点缀色 · 严格限用 ≤ 5% 面积）
- **Architectural Vermilion（建筑朱砂红）** `#C83E2B`：仅用于当前选中态图标/下划线、待客户确认数字、重要交互链接、微信小程序 Tab 选中态与高亮强调。
- **Vermilion Hover（朱砂悬停）** `#A93222`：文字链接与朱砂操作悬停态。
- **Vermilion Soft（朱砂极浅底）** `#FDF2F0`：待确认提示条、活跃行程节点与引用悬停底色。
- **Vermilion Border（朱砂细边）** `#F3CCC6`：与 `Vermilion Soft` 成对使用的 1px 边框。

### Neutral（画布、表面与灰阶文字）
- **Surface White（纯白纸面）** `#FFFFFF`：所有内容卡片、表格、弹窗、表单面板与小程序 TabBar 底色。
- **Canvas Ash（极浅灰底）** `#F6F6F7`：PC 主内容画布、登录右侧背景、小程序页面底色与导航栏背景。
- **Sidebar Fog（建筑雾灰）** `#F2F2F4`：PC 侧边导航栏、登录左侧扉页、表格表头底色。
- **Surface Recessed（凹陷灰面）** `#F4F4F5`：输入框默认底色、无强调标签底色、内嵌只读信息块底色。
- **Border Hairline（1px 制图细线）** `#E4E4E7`：卡片边框、表格分割线、侧栏右边界、账本列分割线。
- **Border Strong（强调边框）** `#D4D4D8`：次级按钮边框、输入框默认边框、分割竖线。
- **Ink Secondary（次级正文）** `#52525B`：常规段落说明、侧栏未选中导航文字、表格正文次要信息（对比度 ≥ 7.4:1）。
- **Ink Muted（辅助注释）** `#71717A`：时间戳、字段标签、占位提示与页脚说明（在白底对比度 ≥ 4.8:1，满足 WCAG AA）。

### Semantic（工程状态语义色 · 禁止高饱和彩虹标签）
- **Success / 已完工・已确认・核验通过**：文字 `#1F6F4A` / 浅底 `#ECF7F1` / 边框 `#C3E5D3`
- **Warning / 待核对・待确认・需关注**：文字 `#9A5B13` / 浅底 `#FEF6EC` / 边框 `#F3D9B6`
- **Danger / 风险・停用・拒绝・删除**：文字 `#B42318` / 浅底 `#FEF2F2` / 边框 `#F5C2C0`

### Named Rules
- **The 95/5 Achromatic Rule（95/5 消色差铁律）**：任何完整屏幕内，建筑朱砂红（`#C83E2B`）可见面积不得超过 5%。大按钮一律用纯石墨黑（`#141416`），不用朱砂红铺满整行。
- **The No-Rainbow-Tag Rule（禁彩虹标签铁律）**：严禁在列表或侧栏并排使用 Ant Design 默认的蓝/紫/青/金/橙/绿高饱和 `<Tag>`。角色、操作类型、文档可见性一律使用石墨黑、中性灰或极低饱和的语义浅底细线标签。
- **The Content-Carries-Color Rule（作品承载色彩铁律）**：让 3D 沙盘、室内效果图、360° 全景与工地实拍照片成为页面色彩重心；UI 壳层绝不与用户作品抢色。

---

## Typography

**Primary Sans（全端主字体）**：`"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif`（现代几何无衬线，干净克制，告别易显旧的衬线体大标题）。  
**Data & Code Mono（等宽数据字体）**：`"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`（**仅用于** Trace ID、Token 数、耗时 `ms`、面积 `㎡`、档案编号与模型 ID，严禁拿等宽字体装点普通中文标题）。

### Hierarchy（PC `px` ↔ 微信小程序 `rpx` 严格对照表）

| 层级角色 | PC 字号 / 字重 / 行高 | 小程序字号 / 字重 / 行高 | 字距 (Tracking) | 适用场景 |
|---|---|---|---|---|
| **Display（封面主标题）** | `28px` / `700` / `1.25` | `40rpx` / `700` / `1.28` | `-0.03em` | 登录页主标、业主门户欢迎标题、小程序页首标题 |
| **Page Title（页面主标题）** | `22px` / `700` / `1.30` | `34rpx` / `700` / `1.30` | `-0.025em` | PC `PageContainer` 标题、项目主名 |
| **KPI Metric（核心大数字）** | `28–32px` / `700` / `1.15` | `48–52rpx` / `700` / `1.15` | `-0.03em` | 概览指标、完成百分比、观测 KPI（强制 `tabular-nums`） |
| **Section Title（分区标题）** | `15px` / `600` / `1.40` | `30rpx` / `600` / `1.38` | `-0.01em` | 卡片主标题、抽屉标题、表单分区标题 |
| **Body（标准正文）** | `14px` / `400` / `1.65` | `28rpx` / `400` / `1.65` | `0em` | 需求原文、AI 摘要、RAG 回答正文、表格主列 |
| **Sub-Body / Control（控件文字）** | `13.5px` / `500` / `1.45` | `26rpx` / `500` / `1.45` | `0em` | 按钮文字、导航菜单、筛选项、表单标签 |
| **Caption / Meta（辅助元信息）** | `12px` / `500` / `1.50` | `22–24rpx` / `400–500` / `1.50` | `0.01em` | 时间、联系方式、文档切片数、表头列名 |
| **Mono Telemetry（观测数据）** | `11.5–12px` / `500` / `1.50` | `22rpx` / `500` / `1.50` | `0em` | `tr-xxxx`、Token 统计、模型名、档案 `#id` |

### Named Rules
- **The Zero-Kicker Rule（零眉标铁律）**：禁止在卡片或页面大标题上方堆叠小号全大写英文或彩色胶囊眉标（如 `当前装修项目`、`主动提交边界`）。直接用清晰的标题层级与留白建立秩序。
- **The Tabular Numerals Rule（等宽数字铁律）**：所有 KPI、百分比、金额、日期时间与表格数字列必须声明 `font-variant-numeric: tabular-nums`。

---

## Layout

### PC 端布局规范（`admin/`）
- **全局壳层**：固定左栏 `228px`（`#F2F2F4` + 右侧 `1px solid #E4E4E7`），固定顶栏 `56px`（纯色 `#F6F6F7` + 底部 `1px solid #E4E4E7`，不做冗余毛玻璃）。
- **内容容器**：最大宽度 `1400px` 居中，水平内边距 `32px`，垂直节奏 `20px–24px`。
- **响应式断点**：`xl ≥ 1280px`、`lg ≥ 992px`（992px 以下侧栏自动折叠，4 列指标带转为 2×2）、`md ≥ 768px`、`sm < 640px`。
- **信息密度**：统一账本带（`metric-grid` / `obs-metrics-grid`）内部零卡片间隙，仅用 `1px solid #E4E4E7` 竖向分割线区分列。

### 微信小程序布局规范（`miniprogram/`）
- **外边距与安全区**：页面左右统一 `32rpx`，顶部 `28rpx`，底部 `calc(56rpx + env(safe-area-inset-bottom))`。
- **卡片内边距与节奏**：主卡片统一 `padding: 32rpx`，模块垂直间距 `24rpx`。
- **列表优先**：移动端快捷入口与隐私条款优先采用原生微信/iOS 细线分组列表（单张白卡 + 内部 `1rpx solid #E4E4E7` 分隔线），严禁把桌面端 3 列/6 列小卡片硬塞进手机屏。

---

## Elevation & Depth

**Explicit Flat + Hairline Layering（纯平面 + 1px 制图细线层级）**

- **默认内容表面（卡片、表格、账本、输入框）**：`box-shadow: none`，仅通过 `1px solid #E4E4E7` 与画布 `#F6F6F7` / 卡片 `#FFFFFF` 的明度差区分海拔。
- **仅允许在浮层（Modal / Drawer / Dropdown / Popover / Tooltip）使用微弱投影**：
  - `shadow-float`: `0 8px 28px -8px rgba(20, 20, 22, 0.12), 0 1px 3px rgba(20, 20, 22, 0.06)`
- **禁止**：在已有 `1px` 实线边框的普通静态卡片上叠加弥散大阴影；禁止任何彩色发光阴影（`0 0 16px rgba(...)`）。

---

## Shapes

克制、利落的建筑几何倒角，告别 `999px` 泡泡感大按钮：

| Token | PC (`px`) | 小程序 (`rpx`) | 适用对象 |
|---|---|---|---|
| `rounded.xs` | `4px` | `8rpx` | 状态徽章、引用脚注、计数角标、进度条 |
| `rounded.sm` | `6px` | `10rpx` | 输入框、选项芯片、Trace 按钮、小型图标按钮 |
| `rounded.md` | `8px` | `12rpx` | 主/次按钮、侧栏导航选中项、头像方块 |
| `rounded.lg` | `10px` | `16rpx` | 内容卡片、数据表格容器、账本容器、登录卡片 |
| `rounded.xl` | `12px` | `20rpx` | 模态对话框、底部抽屉顶角 |

---

## Components

### 1. Buttons（按钮）
- **Primary（主操作）**：底色 `#141416`，文字 `#FFFFFF`，无阴影；Hover `#27272A`；Active `transform: scale(0.97)`（`120ms cubic-bezier(0.23, 1, 0.32, 1)`）；Disabled 透明度 `0.45`。
- **Secondary（次级操作）**：底色 `#FFFFFF`，边框 `1px solid #D4D4D8`，文字 `#141416`；Hover 边框 `#141416`、底色 `#FAFAFA`。
- **Danger（危险不可逆操作）**：白底 `#FFFFFF` + 边框 `#F5C2C0` + 文字 `#B42318`，严禁大面积血红实心填充（仅二次确认框内可用实心红）。

### 2. Status & Role Badges（状态与角色徽章）
- 统一为 `padding: 2px 8px`、`border-radius: 4px`、`font-size: 12px`、`font-weight: 500` 的细线矩形标签（**不加装饰圆点**）：
  - 成功态：`#ECF7F1` 底 / `#C3E5D3` 边 / `#1F6F4A` 字
  - 关注态：`#FEF6EC` 底 / `#F3D9B6` 边 / `#9A5B13` 字
  - 警示/待确认态：`#FDF2F0` 底 / `#F3CCC6` 边 / `#C83E2B` 字
  - 管理员角色：`#141416` 实心石墨底 / `#FFFFFF` 字；其余角色统一浅灰 `#F4F4F5` 或朱砂浅底 `#FDF2F0`。

### 3. Cards & Hairline Ledgers（卡片与细线账本）
- 单层白卡 `background: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 10px; box-shadow: none;`。
- 卡片内部子项（文档行、任务行、隐私条款、规格字段、指标列）一律用 `1px solid #E4E4E7` 细线分隔，**绝不在白卡内部再套带圆角和边框的二级小卡片**。

### 4. Inputs & Selectable Chips（输入与筛选芯片）
- 默认底色 `#F4F4F5`，边框 `1px solid #E4E4E7`；聚焦态切换白底 `#FFFFFF` + 边框 `#141416` + 单层 `0 0 0 2px rgba(20, 20, 22, 0.08)` 焦点环（不叠加双层外框）。
- 筛选芯片默认 `#F4F4F5` / `#52525B`，选中态为纯石墨黑 `#141416` / `#FFFFFF`。

### 5. Navigation & TabBar（导航与底栏）
- **PC 侧栏**：`#F2F2F4` 底，未选中 `#52525B`，选中项纯白 `#FFFFFF` + `1px solid #E4E4E7` + 朱砂图标 `#C83E2B`。
- **PC 顶栏**：单条内联元信息胶囊（`模型名 | 环境 | 角色`，竖线 `1px × 11px` 分隔），无多余边框 Tag。
- **小程序 TabBar**：白底 `#FFFFFF` + 顶部原生细线（`borderStyle: "black"`），未选中 `#71717A` 线稿图标、选中 `#C83E2B` 实心/高亮图标（`81×81px` 透明底 PNG，`12px` 四周安全留白）。

### 6. Motion & Accessibility（动效与无障碍）
- 标准缓动：`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`；按压反馈 `120ms`，UI 状态切换 `160–180ms`，浮层 `220ms`。
- 所有悬停效果包裹在 `@media (hover: hover) and (pointer: fine)` 中，防止移动端粘滞悬停。
- 强制支持 `@media (prefers-reduced-motion: reduce)`（关闭位移缩放动效）与键盘 `:focus-visible` 焦点环。

---

## Do's and Don'ts

### Do:
- **Do** 先改 `DESIGN.md` 再改代码：任何色值、字号、圆角或组件规范变更，先修订本文件 frontmatter 与对应章节，再同步至 `admin/config/config.ts`、`admin/config/defaultSettings.ts`、`admin/src/global.css`、`miniprogram/app.json` 与 `miniprogram/app.wxss`。
- **Do** 严格遵守 95/5 消色差比例：让 3D 沙盘、效果图、全景图与工地实拍成为画面色彩中心。
- **Do** 对表格操作列设置 `white-space: nowrap` 与固定宽度，避免中文动词竖向折行。
- **Do** 每次 UI 改动交付前跑完四道门禁：`npm run build`、`unslop-anything detect`（0 findings）、`unslop-anything record --check`（零接线丢失）以及真实浏览器渲染审片。

### Don't:
- **Don't** 引入深海蓝黑侧栏（`#0F172A`）、高饱和科技蓝（`#2563EB`）、紫粉渐变或暖米黄背景（`#F7F5F0` / `#FAF7F2`）。
- **Don't** 在卡片内部再嵌套圆角边框小卡片，或在标题上方添加装饰性彩色眉标胶囊（Kicker Pill）与无意义装饰圆点。
- **Don't** 使用 `999px` / `999rpx` 泡泡胶囊样式作为主提交按钮，或在静态边框卡片上叠加虚浮阴影。
- **Don't** 在代码里硬编码脱离本规范的新色值；所有颜色必须能在本文件 `colors` 表中找到唯一对应项。

---

## 变更治理流程（后续迭代铁律）

1. **改视觉先改 `DESIGN.md`**：需要调整主题色或字号体系时，只需先修改本文件顶部的 YAML `colors` / `typography` / `rounded` Token。
2. **双端映射文件清单**（后续一键同步的唯一改动点）：
   - PC 主题单一代码源：`admin/src/theme/tokens.ts`（由 `admin/config/config.ts`、`admin/config/defaultSettings.ts`、`Login.tsx`、`Customer.tsx` 及全站业务组件统一引用）
   - PC 样式模块入口：`admin/src/styles/tokens.css`（CSS 变量唯一源）与 `admin/src/global.css`（12 个域样式模块清单）
   - 小程序全局配置与样式：`miniprogram/app.json`、`miniprogram/utils/theme.ts`、`miniprogram/app.wxss`（4 个域样式模块清单）、`miniprogram/assets/tab/*.png`
3. **验收门禁**：每次按本规范同步后，必须确保 `unslop-anything detect` 退出码 `0`、`record --check` 零丢失，并附带真实渲染截图复核。
