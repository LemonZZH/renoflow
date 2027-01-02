---
name: RenoFlow Design System v2 — Obsidian Gallery
description: Obsidian Gallery × Warm Gallery Paper × Architectural Vermilion Seal — matte obsidian signature hero cards paired with warm museum-paper surfaces, full-bleed architectural photography, and borderless editorial status typography.
colors:
  obsidian: "#111113"
  obsidian-elevated: "#1A1A1E"
  obsidian-hover: "#232328"
  obsidian-line: "#2A2A2F"
  obsidian-ink: "#F8F7F4"
  obsidian-muted: "#A1A1AA"
  graphite-ink: "#111113"
  graphite-hover: "#232328"
  graphite-pressed: "#09090B"
  ink-secondary: "#4A4A52"
  ink-muted: "#787882"
  canvas-paper: "#F5F4F1"
  sidebar-stone: "#EEEDE8"
  surface-white: "#FFFFFF"
  surface-recessed: "#EFECE6"
  row-hover: "#FAF9F6"
  border-hairline: "#E6E4DE"
  border-strong: "#D4D1C8"
  vermilion-accent: "#C83E2B"
  vermilion-hover: "#A93222"
  vermilion-soft: "#FBF1EF"
  vermilion-border: "#F0CBC4"
  status-success: "#1E6B47"
  status-success-soft: "#EEF6F1"
  status-success-border: "#C6E2D2"
  status-warning: "#945714"
  status-warning-soft: "#FCF5EB"
  status-warning-border: "#EED6B5"
  status-danger: "#B42318"
  status-danger-soft: "#FDF1F0"
  status-danger-border: "#F2C1BD"
typography:
  display:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.03em"
  page-title:
    fontFamily: "\"Plus Jakarta Sans\", Inter, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.28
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
    lineHeight: 1.68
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
  xs: "6px"
  sm: "10px"
  md: "12px"
  lg: "16px"
  xl: "20px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "20px"
  lg: "28px"
  xl: "36px"
---

# Design System: RenoFlow v2 — Obsidian Gallery（黑曜石画廊风）

> **单一事实源（Single Source of Truth）**  
> 本文件是 RenoFlow 全端（PC 员工工作台、PC 业主交付门户、微信小程序）的最高视觉与交互规范。后续任何页面新增、视觉改版或组件调整，**必须先更新本文件再同步双端代码**。

---

## Creative North Star: "Obsidian Gallery × Architectural Monograph（黑曜石画廊 × 建筑作品集）"

升级告别「冰冷白底灰框 B2B 税务表」的平庸感，转向**高定建筑事务所作品集与 Apple Home 级的空间画廊语言**：

1. **黑曜石锚点 × 美术馆纸白对比（Tonal Drama）**：
   - 每个核心主屏（小程序首页新家卡、资金总账卡、新家数字护照封面、户型建筑制图台；PC 登录左扉页、项目概览主卡、业主门户首屏）以**哑光深炭黑曜石（`#111113`）**作为视觉重心锚点，承载大号轻盈数字与高清全出血实景图；
   - 次级清单、表单与详述区铺展在**温润美术馆纸白画布（`#F5F4F1`）**与纯白展板（`#FFFFFF`）上，通过明暗与材质的强烈节奏建立天然高级感。
2. **去碎框徽章铁律（Zero Boxy-Tag Clutter）**：
   - **严禁每行堆砌带边框的矩形小胶囊**（如满屏 `已验收`、`施工中`、`SOP 检索`、`已核验引用` 小方框）。
   - 常规列表状态一律采用**极简无框状态指示**（`6px / 10rpx` 实心圆点 + 干净语义文字），仅在 Hero 封面或极少数主动作区保留 1 枚克制徽章。
3. **全出血作品摄影（Full-Bleed Architectural Media）**：
   - 空间效果图、3D 沙盘与现场实拍图直接全出血贴边铺展（顶部或卡片通栏），取消灰框套图与多余角标遮挡，让空间光影本身成为唯一色彩主角。
4. **画廊级呼吸感与字号反差（Gallery Whitespace & Optical Scale）**：
   - 加大模块间距（PC `24–28px` / 小程序 `32rpx`）与卡片内边距（PC `24–28px` / 小程序 `36–40rpx`）；
   - 拉开主数字（`34–40px` / `68–76rpx`，字重 `600`）与微距辅助文字（`12px` / `22rpx`）的视觉反差；
   - **严禁装饰性左竖条**（`border-left: 4px` 提醒条）与无意义的 `01 / 02 / 03` 装饰序号。

---

## Colors

### Obsidian Signature（深炭黑曜石主视觉表面）
- **Obsidian `#111113`**：主视觉 Hero 卡、数字护照扉页、资金总账头、户型制图台底色、主操作按钮。
- **Obsidian Elevated `#1A1A1E`**：黑曜石卡内次级单元、房间制图块、暗面微抬高表面。
- **Obsidian Hover `#232328`**：主按钮悬停态、暗面交互悬停态。
- **Obsidian Line `#2A2A2F`**：黑曜石表面内部 `1px` 极细分割线。
- **Obsidian Ink `#F8F7F4`**：黑曜石表面主文字与核心数字（温润柔白，避免刺眼纯白）。
- **Obsidian Muted `#A1A1AA`**：黑曜石表面次级标签与注释文字（对比度 ≥ 7.2:1）。

### Warm Gallery Paper（温润美术馆纸白画布）
- **Canvas Paper `#F5F4F1`**：PC 主内容画布、微信小程序页面底色与顶部导航栏底色。
- **Sidebar Stone `#EEEDE8`**：PC 侧边导航栏与表头温石底色。
- **Surface White `#FFFFFF`**：纯白展板卡片、表格主体、抽屉与小程序 TabBar 底色。
- **Surface Recessed `#EFECE6`**：凹陷输入框底色、分段器轨道底色、内嵌说明带。
- **Row Hover `#FAF9F6`**：表格与清单行悬停态。
- **Border Hairline `#E6E4DE`**：温润石膏 `1px` 细分割线。
- **Border Strong `#D4D1C8`**：次级按钮与强交互边框。

### Ink & Architectural Vermilion Seal（墨阶与朱砂印章 · 严格 ≤ 3% 面积）
- **Ink Primary `#111113`** / **Ink Secondary `#4A4A52`** / **Ink Muted `#787882`**
- **Architectural Vermilion `#C83E2B`**（悬停 `#A93222` / 极浅底 `#FBF1EF` / 细边 `#F0CBC4`）：仅作画廊落款印章、待客户确认关键数字、当前激活导航与高亮选中提示。

### Semantic（无框语义状态色）
- **Success（已完工 / 已支付 / 核验通过）**：`#1E6B47`（浅底 `#EEF6F1` / 细边 `#C6E2D2`）
- **Warning（待核对 / 待验收 / 待复验）**：`#945714`（浅底 `#FCF5EB` / 细边 `#EED6B5`）
- **Danger（风险 / 退回 / 不可逆删除）**：`#B42318`（浅底 `#FDF1F0` / 细边 `#F2C1BD`）

---

## Elevation, Shapes & Typography

- **单重海拔声明（Declare Elevation Once）**：
  - 亮面卡片在 `#F5F4F1` 纸白画布上优先采用 **纯净白面 + 柔和偏移微影**（`0 2px 14px rgba(17, 17, 19, 0.045)`，无需再叠重边框）或 **仅 `1px solid #E6E4DE` 细边（无阴影）**，二者选一，绝不双重堆叠。
  - 黑曜石主视觉卡使用实心 `#111113` + 柔和落地影（`0 16px 36px -14px rgba(17, 17, 19, 0.34)`），形成雕塑般的画廊景深。
- **几何倒角**：
  - 卡片圆角升级为建筑流线大倒角：**PC `14–16px` / 小程序 `28–32rpx`**；
  - 按钮与输入框：**PC `10–12px` / 小程序 `18–20rpx`**（小型辅助控件可用胶囊 `999px`）。
- **数字与排版**：
  - 所有金额、百分比、面积、编号强制 `font-variant-numeric: tabular-nums`；
  - 中文与英文标题字距控制在 `-0.02em ~ -0.03em`，严禁 `< -0.04em`；
  - 零 Emoji 充当功能图标，严禁在标题上方堆叠 Kicker 眉标。

---

## 变更治理清单（双端同步唯一入口）

- PC 主题与样式：`admin/src/theme/tokens.ts`、`admin/src/styles/tokens.css`、`admin/src/styles/{base,shell,components,responsive}.css`、`admin/src/styles/pages/*.css`
- 微信小程序配置与样式：`miniprogram/app.json`、`miniprogram/utils/theme.ts`、`miniprogram/styles/{base,home,intake,project,v2}.wxss`
