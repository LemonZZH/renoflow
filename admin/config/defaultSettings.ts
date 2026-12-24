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
  colorPrimary: '#1A1816',
  siderWidth: 232,
  token: {
    header: {
      heightLayoutHeader: 58,
      colorBgHeader: 'rgba(247, 245, 240, 0.9)',
      colorTextMenu: '#57524A',
    },
    sider: {
      colorMenuBackground: '#EFECE5',
      colorBgMenuItemSelected: '#FFFFFF',
      colorBgMenuItemHover: 'rgba(26, 24, 22, 0.05)',
      colorTextMenuSelected: '#1A1816',
      colorTextMenuActive: '#1A1816',
      colorTextMenuItemHover: '#1A1816',
      colorTextMenu: '#5C574F',
      colorTextSubMenuSelected: '#1A1816',
      colorMenuItemDivider: '#E2DCD0',
    },
    pageContainer: {
      paddingInlinePageContainerContent: 32,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
