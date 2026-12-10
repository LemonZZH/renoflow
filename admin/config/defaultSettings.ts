// Adapted from official v6.0.3; copyright Alipay.inc, MIT.
import type { ProLayoutProps } from '@ant-design/pro-components';

const settings: ProLayoutProps = {
  navTheme: 'light',
  layout: 'mix',
  contentWidth: 'Fluid',
  fixedHeader: true,
  fixSiderbar: true,
  title: 'RenoFlow',
  logo: '/logo.svg',
  colorPrimary: '#1E3A5F',
  siderWidth: 244,
  token: {
    header: {
      heightLayoutHeader: 64,
      colorBgHeader: 'rgba(255, 255, 255, 0.88)',
      colorTextMenu: '#334155',
    },
    sider: {
      colorMenuBackground: '#0F172A',
      colorBgMenuItemSelected: 'rgba(37, 99, 235, 0.22)',
      colorBgMenuItemHover: 'rgba(148, 163, 184, 0.12)',
      colorTextMenuSelected: '#FFFFFF',
      colorTextMenuActive: '#FFFFFF',
      colorTextMenuItemHover: '#F8FAFC',
      colorTextMenu: '#94A3B8',
      colorTextSubMenuSelected: '#FFFFFF',
      colorMenuItemDivider: 'rgba(148, 163, 184, 0.14)',
    },
    pageContainer: {
      paddingInlinePageContainerContent: 28,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
