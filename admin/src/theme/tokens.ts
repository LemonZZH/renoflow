/**
 * RenoFlow Design System v3 — Single Code Source of Truth
 * Mirrors root DESIGN.md (Apple Liquid Glass · iOS 26 / macOS Sequoia / Apple Home).
 * Pure TS with zero DOM/runtime imports so both Umi config/ and src/ can import it.
 */

export const COLORS = {
  // Apple Blue Signature Brand
  appleBlue: '#0071E3',
  appleBlueHover: '#0077ED',
  appleBluePressed: '#005BB5',
  appleBlueSoft: '#E8F3FF',
  appleBlueBorder: '#B8DAFF',

  // Primary Titanium Ink (backward-compatible aliases preserved)
  obsidian: '#1D1D1F',
  obsidianElevated: '#2C2C2E',
  obsidianHover: '#3A3A3C',
  obsidianLine: '#E8E8ED',
  obsidianInk: '#FFFFFF',
  obsidianMuted: '#86868B',

  graphiteInk: '#1D1D1F',
  graphiteHover: '#0077ED',
  graphitePressed: '#005BB5',

  // Neutral Ink
  inkSecondary: '#424245',
  inkMuted: '#6E6E73',

  // Apple Daylight & Liquid Glass Surfaces
  canvasAsh: '#F5F5F7',
  sidebarFog: '#F5F5F7',
  surfaceWhite: '#FFFFFF',
  surfaceRecessed: '#EBEBF0',
  rowHover: '#F5F5F7',
  borderHairline: '#E8E8ED',
  borderStrong: '#D2D2D7',

  // Accent alias -> Apple Blue (kept name `vermilion` for backward-compat imports)
  vermilion: '#0071E3',
  vermilionHover: '#0077ED',
  vermilionSoft: '#E8F3FF',
  vermilionBorder: '#B8DAFF',

  // Apple HIG Semantic Status
  success: '#1D8A3E',
  successFill: '#34C759',
  successSoft: '#EAF9EE',
  successBorder: '#BBEBC8',
  warning: '#B86200',
  warningFill: '#FF9500',
  warningSoft: '#FFF5E5',
  warningBorder: '#FFD8A8',
  danger: '#D92D20',
  dangerFill: '#FF3B30',
  dangerSoft: '#FFF0EF',
  dangerBorder: '#FFC5C0',
} as const;

export const TYPOGRAPHY = {
  fontSans:
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Noto Sans SC", "Helvetica Neue", sans-serif',
  fontMono:
    '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  sizeDisplay: 34,
  sizePageTitle: 24,
  sizeSectionTitle: 15,
  sizeBody: 14,
  sizeControl: 13.5,
  sizeCaption: 12,
  sizeMono: 12,
} as const;

export const RADIUS = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
} as const;

export const ANTD_BASE_TOKEN = {
  colorPrimary: COLORS.appleBlue,
  colorPrimaryHover: COLORS.appleBlueHover,
  colorPrimaryActive: COLORS.appleBluePressed,
  colorInfo: COLORS.appleBlue,
  colorLink: COLORS.appleBlue,
  colorLinkHover: COLORS.appleBlueHover,
  colorSuccess: COLORS.success,
  colorSuccessBg: COLORS.successSoft,
  colorSuccessBorder: COLORS.successBorder,
  colorSuccessText: '#146C32',
  colorWarning: COLORS.warning,
  colorWarningBg: COLORS.warningSoft,
  colorWarningBorder: COLORS.warningBorder,
  colorWarningText: COLORS.warning,
  colorError: COLORS.danger,
  colorErrorBg: COLORS.dangerSoft,
  colorErrorBorder: COLORS.dangerBorder,
  colorErrorText: COLORS.danger,
  colorInfoBg: COLORS.appleBlueSoft,
  colorInfoBorder: COLORS.appleBlueBorder,
  colorInfoText: COLORS.appleBlue,
  colorText: COLORS.graphiteInk,
  colorTextSecondary: COLORS.inkSecondary,
  colorTextTertiary: COLORS.inkMuted,
  colorBgLayout: COLORS.canvasAsh,
  colorBgContainer: COLORS.surfaceWhite,
  colorBorder: COLORS.borderHairline,
  colorBorderSecondary: COLORS.borderHairline,
  borderRadius: RADIUS.sm,
  borderRadiusLG: RADIUS.lg,
  fontSize: TYPOGRAPHY.sizeBody,
  fontFamily: TYPOGRAPHY.fontSans,
  fontFamilyCode: TYPOGRAPHY.fontMono,
  controlHeight: 38,
} as const;

export const ANTD_BASE_COMPONENTS = {
  Button: {
    primaryShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
    defaultShadow: 'none',
    fontWeight: 500,
    borderRadius: 999,
  },
  Table: {
    headerBg: '#F9F9FB',
    headerColor: COLORS.inkMuted,
    headerSplitColor: 'transparent',
    borderColor: COLORS.borderHairline,
    rowHoverBg: '#F5F5F7',
    cellPaddingBlock: 16,
  },
  Tabs: {
    horizontalItemGutter: 28,
    inkBarColor: COLORS.appleBlue,
    itemSelectedColor: COLORS.appleBlue,
    itemHoverColor: COLORS.appleBlueHover,
  },
  Card: {
    headerFontSize: TYPOGRAPHY.sizeSectionTitle,
    borderRadiusLG: RADIUS.lg,
  },
  Tag: {
    borderRadiusSM: RADIUS.xs,
  },
  Segmented: {
    trackBg: COLORS.surfaceRecessed,
    itemSelectedBg: COLORS.surfaceWhite,
    itemSelectedColor: COLORS.graphiteInk,
  },
} as const;

export const ANTD_THEME_CONFIG = {
  token: ANTD_BASE_TOKEN,
  components: ANTD_BASE_COMPONENTS,
} as const;
