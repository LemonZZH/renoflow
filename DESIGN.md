# RenoFlow Design System v3 · Apple Liquid Glass（苹果液态毛玻璃）

> **Single Source of Truth（单一设计真源）**：本文件统筹 RenoFlow **PC 员工端（RenoFlow Pro Studio）**、**PC 业主门户（`/customer`）** 与 **原生微信小程序（11 页 · 4 Tab · RenoFlow · 我的家）** 的视觉规范。所有前端样式改动必须先同步本文件，再落盘至 `admin/src/theme/tokens.ts`、`admin/src/styles/tokens.css` 与 `miniprogram/utils/theme.ts`。
>
> **Stitch 基准画布**：[RenoFlow Style 06 · Apple Liquid Glass](https://stitch.google.com/projects/13332775910058007830)

---

## 1. 设计哲学（iOS 26 / macOS Sequoia / Apple Home）

1. **通透光感与液态材质（Liquid Glass）**：以苹果原生浅冷灰画布（`#F5F5F7` + 极克制的日光珍珠环境微光）承托半透明磨砂玻璃面板（`rgba(255, 255, 255, 0.74)` + `backdrop-filter: blur(24px) saturate(180%)` + 顶部 `1px` 镜面高光内缘 `inset 0 1px 0 rgba(255,255,255,0.96)`）。
2. **连续超椭圆圆角与物理层级（Squircle & Single Elevation）**：卡片采用大曲率连续圆角（PC `20px` / 小程序 `32rpx–36rpx`），主动作按钮采用全圆角胶囊（`999px`），仅保留单一柔和弥散投影（`0 12px 32px rgba(0,0,0,0.055)`），杜绝生硬灰框与多重阴影叠加。
3. **克制精准的苹果色阶（SF System Palette）**：钛墨黑 `#1D1D1F` 承担清晰信息层级，唯一品牌交互色为 **Apple Blue `#0071E3`**（主按钮、侧栏选中胶囊、核心导航焦点），语义状态严格遵循苹果系统色（完成 `#34C759`/`#1D8A3E`、待确认 `#FF9500`/`#B86200`、告警 `#FF3B30`/`#D92D20`）。
4. **光学排版与等宽数字**：采用 `-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Noto Sans SC"` 系统光学字阶，所有金额、进度、面积、工期强制 `font-variant-numeric: tabular-nums`。
5. **可访问性与降级兜底**：强制支持 `prefers-reduced-transparency: reduce`（磨砂层自动回退为纯白 `#FFFFFF`）与 `prefers-reduced-motion: reduce`；全站严禁 Emoji 充当功能图标、严禁蓝紫霓虹渐变、严禁 `status-dot` 装饰圆点与卡片套娃。

---

## 2. 色彩系统（Dual-Platform Palette）

| Token 角色 | Hex / RGBA | 用途说明 |
| :--- | :--- | :--- |
| **Canvas Daylight** | `#F5F5F7` | 全局页面底色（叠加极轻日光珍珠径向微光） |
| **Liquid Glass Surface** | `rgba(255, 255, 255, 0.74)` | PC 悬浮卡片 / 侧边栏 / 小程序实景玻璃浮层 |
| **Liquid Glass Strong** | `rgba(255, 255, 255, 0.86)` | 高对比度玻璃英雄卡 / 悬浮底栏 |
| **Pure White Inset** | `#FFFFFF` | iOS Inset-Grouped 列表卡片 / 表格表面 |
| **Recessed Well** | `#EBEBF0` / `#F2F2F7` | 输入框、分段控件底槽、次级微芯片 |
| **Hairline Border** | `#E8E8ED` | 极细分割线与表格行分隔 |
| **Strong Border** | `#D2D2D7` | 次级按钮边框与控件轮廓 |
| **Specular Rim** | `rgba(255, 255, 255, 0.92)` | 液态毛玻璃卡片外缘与顶缘高光 |
| **Ink Primary** | `#1D1D1F` | 主标题、正文与核心指标数值 |
| **Ink Secondary** | `#424245` | 正文段落、次级标签 |
| **Ink Muted** | `#6E6E73` / `#86868B` | 辅助说明、表头、时间戳、未选 Tab |
| **Apple Blue（Brand）** | `#0071E3` | 主胶囊 CTA、侧栏激活态、微信小程序选中 Tab |
| **Apple Blue Hover** | `#0077ED` | 主按钮悬停态 |
| **Apple Blue Pressed** | `#005BB5` | 主按钮按压态 |
| **Apple Blue Soft** | `#E8F3FF` | 浅蓝信息底色与柔和标签底色 |
| **Apple Blue Border** | `#B8DAFF` | 聚焦态与柔和蓝边 |
| **Apple Green（Done）** | `#1D8A3E`（进度条 `#34C759`） | 已验收、已支付、安全合规通过（底色 `#EAF9EE`） |
| **Apple Orange（Pending）** | `#B86200`（指示条 `#FF9500`） | 待客户确认、待复验、施工提示（底色 `#FFF5E5`） |
| **Apple Red（Danger）** | `#D92D20`（警示 `#FF3B30`） | 删除资料、P0 隐患告警、退回重改（底色 `#FFF0EF`） |

---

## 3. 间距、圆角与光学栅格

- **PC 端**：页面容器左右留白 `28px–32px`，Liquid Glass KPI 卡片 4 列独立悬浮（`gap: 18px`、`padding: 22px 24px`、`border-radius: 20px`），主按钮全圆角 `999px`，侧栏导航选中项 `border-radius: 12px` 实心苹果蓝胶囊。
- **微信小程序端**：统一全局页面外边距 `padding: 32rpx 36rpx`（18px 画廊呼吸边距），卡片 `border-radius: 34rpx`（17px 连续超椭圆），主按钮 `border-radius: 999rpx` 全圆角苹果蓝胶囊，原生底部 TabBar 选中色 `#0071E3` + 配套苹果蓝 PNG 选中图标。

---

## 4. 字体与动效约束

- **字族**：`-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Noto Sans SC", sans-serif`
- **等宽字族**：`"SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **物理响应**：遵循 Apple Fluid Interfaces，按压反馈 `transform: scale(0.97)` 在 `120ms cubic-bezier(0.23, 1, 0.32, 1)` 内即时触发。
