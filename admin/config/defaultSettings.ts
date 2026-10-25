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
  colorPrimary: '#BA4B31',
  siderWidth: 232,
  token: {
    header: { heightLayoutHeader: 72, colorBgHeader: '#ffffff' },
    sider: {
      colorMenuBackground: '#fff',
      colorBgMenuItemSelected: '#F6E9E0',
      colorTextMenuSelected: '#A4442C',
      colorTextMenu: '#73695E',
    },
    pageContainer: {
      paddingInlinePageContainerContent: 28,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
