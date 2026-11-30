// Adapted from Ant Design Pro v6.0.3 (Alipay.inc, MIT). See UPSTREAM.md.
import { defineConfig } from '@umijs/max';
import settings from './defaultSettings';
import routes from './routes';
export default defineConfig({
  hash: true,
  routes,
  title: 'RenoFlow 工作室',
  model: {},
  initialState: {},
  access: {},
  request: {},
  layout: { locale: false, ...settings },
  antd: {
    appConfig: {},
    configProvider: {
      theme: {
        token: {
          colorPrimary: '#BA4B31',
          colorInfo: '#BA4B31',
          colorText: '#282623',
          colorBgLayout: '#F7F6F2',
          colorBorderSecondary: '#EAE5DC',
          borderRadius: 10,
          fontSize: 14,
          fontFamily:
            'Geist,Inter,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif',
          controlHeight: 40,
        },
        components: {
          Button: { primaryShadow: 'none' },
          Table: {
            headerBg: '#F8F7F3',
            headerColor: '#7E756B',
            cellPaddingBlock: 18,
          },
          Tabs: { horizontalItemGutter: 28 },
          Card: { headerFontSize: 16 },
        },
      },
    },
  },
  locale: { default: 'zh-CN', antd: true, baseNavigator: false },
  proxy: {
    '/api': {
      target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:8011',
      changeOrigin: true,
    },
    '/healthz': {
      target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:8011',
      changeOrigin: true,
    },
  },
  mock: false,
  utoopack: {},
});
