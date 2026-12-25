// Synced to root DESIGN.md via src/theme/tokens.ts
import type { ProLayoutProps } from '@ant-design/pro-components';
import { COLORS } from '../src/theme/tokens';

const settings: ProLayoutProps = {
  navTheme: 'light',
  layout: 'mix',
  contentWidth: 'Fluid',
  fixedHeader: true,
  fixSiderbar: true,
  title: 'RenoFlow',
  logo: '/logo.svg',
  colorPrimary: COLORS.graphiteInk,
  siderWidth: 228,
  token: {
    header: {
      heightLayoutHeader: 56,
      colorBgHeader: COLORS.canvasAsh,
      colorTextMenu: COLORS.inkSecondary,
    },
    sider: {
      colorMenuBackground: COLORS.sidebarFog,
      colorBgMenuItemSelected: COLORS.surfaceWhite,
      colorBgMenuItemHover: 'rgba(20, 20, 22, 0.045)',
      colorTextMenuSelected: COLORS.graphiteInk,
      colorTextMenuActive: COLORS.graphiteInk,
      colorTextMenuItemHover: COLORS.graphiteInk,
      colorTextMenu: COLORS.inkSecondary,
      colorTextSubMenuSelected: COLORS.graphiteInk,
      colorMenuItemDivider: COLORS.borderHairline,
    },
    pageContainer: {
      paddingInlinePageContainerContent: 32,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
