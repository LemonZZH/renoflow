/**
 * RenoFlow Design System v2 — Single Code Source of Truth
 * Mirrors root DESIGN.md (Obsidian Gallery × Warm Gallery Paper × Architectural Vermilion Seal).
 * Pure TS with zero DOM/runtime imports so both Umi config/ and src/ can import it.
 */

export const COLORS = {
  // Obsidian Signature (Dark Architectural Stage)
  obsidian: '#111113',
  obsidianElevated: '#1A1A1E',
  obsidianHover: '#232328',
  obsidianLine: '#2A2A2F',
  obsidianInk: '#F8F7F4',
  obsidianMuted: '#A1A1AA',

  // Primary (Graphite / Obsidian Ink — backward-compatible aliases)
  graphiteInk: '#111113',
  graphiteHover: '#232328',
  graphitePressed: '#09090B',

  // Neutral Ink
  inkSecondary: '#4A4A52',
  inkMuted: '#787882',

  // Warm Gallery Paper Surfaces & Hairlines
  canvasAsh: '#F5F4F1',
  sidebarFog: '#EEEDE8',
  surfaceWhite: '#FFFFFF',
  surfaceRecessed: '#EFECE6',
  rowHover: '#FAF9F6',
  borderHairline: '#E6E4DE',
  borderStrong: '#D4D1C8',

  // Accent (Architectural Vermilion — <= 3% visual budget)
  vermilion: '#C83E2B',
  vermilionHover: '#A93222',
  vermilionSoft: '#FBF1EF',
  vermilionBorder: '#F0CBC4',

  // Semantic Engineering Status
  success: '#1E6B47',
  successSoft: '#EEF6F1',
  successBorder: '#C6E2D2',
  warning: '#945714',
  warningSoft: '#FCF5EB',
  warningBorder: '#EED6B5',
  danger: '#B42318',
  dangerSoft: '#FDF1F0',
  dangerBorder: '#F2C1BD',
} as const;

export const TYPOGRAPHY = {
  fontSans:
    '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  fontMono:
    '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  sizeDisplay: 34,
  sizePageTitle: 24,
  sizeSectionTitle: 15,
  sizeBody: 14,
  sizeControl: 13.5,
  sizeCaption: 12,
  sizeMono: 12,
} as const;

export const RADIUS = {
  xs: 6,
  sm: 10,
  md: 12,
  lg: 16,
  xl: 20,
} as const;

export const ANTD_BASE_TOKEN = {
  colorPrimary: COLORS.obsidian,
  colorPrimaryHover: COLORS.obsidianHover,
  colorPrimaryActive: COLORS.graphitePressed,
  colorInfo: COLORS.vermilion,
  colorLink: COLORS.vermilion,
  colorLinkHover: COLORS.vermilionHover,
  colorSuccess: COLORS.success,
  colorWarning: COLORS.warning,
  colorError: COLORS.danger,
  colorText: COLORS.obsidian,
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
    primaryShadow: 'none',
    defaultShadow: 'none',
    fontWeight: 500,
    borderRadius: RADIUS.sm,
  },
  Table: {
    headerBg: COLORS.rowHover,
    headerColor: COLORS.inkMuted,
    headerSplitColor: 'transparent',
    borderColor: COLORS.borderHairline,
    rowHoverBg: COLORS.rowHover,
    cellPaddingBlock: 16,
  },
  Tabs: {
    horizontalItemGutter: 28,
    inkBarColor: COLORS.obsidian,
    itemSelectedColor: COLORS.obsidian,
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
    trackBg: COLORS.surfaceRecessed,
    itemSelectedBg: COLORS.surfaceWhite,
    itemSelectedColor: COLORS.obsidian,
  },
} as const;

export const ANTD_THEME_CONFIG = {
  token: ANTD_BASE_TOKEN,
  components: ANTD_BASE_COMPONENTS,
} as const;
