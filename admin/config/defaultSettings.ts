// Synced to root DESIGN.md (Swiss Graphite × Pure White × Vermilion Micro-Accent)
import type { ProLayoutProps } from '@ant-design/pro-components';

const settings: ProLayoutProps = {
  navTheme: 'light',
  layout: 'mix',
  contentWidth: 'Fluid',
  fixedHeader: true,
  fixSiderbar: true,
  title: 'RenoFlow',
  logo: '/logo.svg',
  colorPrimary: '#141416',
  siderWidth: 228,
  token: {
    header: {
      heightLayoutHeader: 56,
      colorBgHeader: '#F6F6F7',
      colorTextMenu: '#52525B',
    },
    sider: {
      colorMenuBackground: '#F2F2F4',
      colorBgMenuItemSelected: '#FFFFFF',
      colorBgMenuItemHover: 'rgba(20, 20, 22, 0.045)',
      colorTextMenuSelected: '#141416',
      colorTextMenuActive: '#141416',
      colorTextMenuItemHover: '#141416',
      colorTextMenu: '#52525B',
      colorTextSubMenuSelected: '#141416',
      colorMenuItemDivider: '#E4E4E7',
    },
    pageContainer: {
      paddingInlinePageContainerContent: 32,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
