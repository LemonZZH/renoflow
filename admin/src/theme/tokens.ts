/**
 * RenoFlow Design System — Single Code Source of Truth
 * Mirrors root DESIGN.md (Swiss Graphite × Pure White × Vermilion Micro-Accent).
 * Pure TS with zero DOM/runtime imports so both Umi config/ and src/ can import it.
 */

export const COLORS = {
  // Primary (Graphite Ink)
  graphiteInk: '#141416',
  graphiteHover: '#27272A',
  graphitePressed: '#09090B',

  // Neutral Ink
  inkSecondary: '#52525B',
  inkMuted: '#71717A',

  // Neutral Surfaces & Borders
  canvasAsh: '#F6F6F7',
  sidebarFog: '#F2F2F4',
  surfaceWhite: '#FFFFFF',
  surfaceRecessed: '#F4F4F5',
  rowHover: '#FAFAFB',
  borderHairline: '#E4E4E7',
  borderStrong: '#D4D4D8',

  // Accent (Architectural Vermilion — <= 5% visual budget)
  vermilion: '#C83E2B',
  vermilionHover: '#A93222',
  vermilionSoft: '#FDF2F0',
  vermilionBorder: '#F3CCC6',

  // Semantic Engineering Status
  success: '#1F6F4A',
  successSoft: '#ECF7F1',
  successBorder: '#C3E5D3',
  warning: '#9A5B13',
  warningSoft: '#FEF6EC',
  warningBorder: '#F3D9B6',
  danger: '#B42318',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#F5C2C0',
} as const;

export const TYPOGRAPHY = {
  fontSans:
    '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  fontMono:
    '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  sizeDisplay: 28,
  sizePageTitle: 22,
  sizeSectionTitle: 15,
  sizeBody: 14,
  sizeControl: 13.5,
  sizeCaption: 12,
  sizeMono: 12,
} as const;

export const RADIUS = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 10,
  xl: 12,
} as const;

export const ANTD_BASE_TOKEN = {
  colorPrimary: COLORS.graphiteInk,
  colorPrimaryHover: COLORS.graphiteHover,
  colorPrimaryActive: COLORS.graphitePressed,
  colorInfo: COLORS.vermilion,
  colorLink: COLORS.vermilion,
  colorLinkHover: COLORS.vermilionHover,
  colorSuccess: COLORS.success,
  colorWarning: COLORS.warning,
  colorError: COLORS.danger,
  colorText: COLORS.graphiteInk,
  colorTextSecondary: COLORS.inkSecondary,
  colorTextTertiary: COLORS.inkMuted,
  colorBgLayout: COLORS.canvasAsh,
  colorBgContainer: COLORS.surfaceWhite,
  colorBorder: COLORS.borderHairline,
  colorBorderSecondary: COLORS.borderHairline,
  borderRadius: RADIUS.md,
  borderRadiusLG: RADIUS.lg,
  fontSize: TYPOGRAPHY.sizeBody,
  fontFamily: TYPOGRAPHY.fontSans,
  fontFamilyCode: TYPOGRAPHY.fontMono,
  controlHeight: 36,
} as const;

export const ANTD_BASE_COMPONENTS = {
  Button: {
    primaryShadow: 'none',
    defaultShadow: 'none',
    fontWeight: 500,
  },
  Table: {
    headerBg: COLORS.sidebarFog,
    headerColor: COLORS.inkSecondary,
    headerSplitColor: 'transparent',
    borderColor: COLORS.borderHairline,
    rowHoverBg: COLORS.rowHover,
    cellPaddingBlock: 14,
  },
  Tabs: {
    horizontalItemGutter: 26,
    inkBarColor: COLORS.vermilion,
    itemSelectedColor: COLORS.graphiteInk,
    itemHoverColor: COLORS.vermilion,
  },
  Card: {
    headerFontSize: TYPOGRAPHY.sizeSectionTitle,
    borderRadiusLG: RADIUS.lg,
  },
  Tag: {
    borderRadiusSM: RADIUS.xs,
  },
  Segmented: {
    trackBg: COLORS.sidebarFog,
    itemSelectedBg: COLORS.surfaceWhite,
    itemSelectedColor: COLORS.graphiteInk,
  },
} as const;

export const ANTD_THEME_CONFIG = {
  token: ANTD_BASE_TOKEN,
  components: ANTD_BASE_COMPONENTS,
} as const;
