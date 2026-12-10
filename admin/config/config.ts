// Adapted from Ant Design Pro v6.0.3 (Alipay.inc, MIT). See UPSTREAM.md.
import { defineConfig } from '@umijs/max';
import settings from './defaultSettings';
import routes from './routes';

export default defineConfig({
  hash: true,
  routes,
  title: 'RenoFlow AI Studio',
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
          colorPrimary: '#1E3A5F',
          colorInfo: '#2563EB',
          colorSuccess: '#059669',
          colorWarning: '#D97706',
          colorError: '#DC2626',
          colorText: '#0F172A',
          colorTextSecondary: '#475569',
          colorTextTertiary: '#64748B',
          colorBgLayout: '#F4F6FA',
          colorBgContainer: '#FFFFFF',
          colorBorder: '#CBD5E1',
          colorBorderSecondary: '#E2E8F0',
          borderRadius: 10,
          borderRadiusLG: 14,
          fontSize: 14,
          fontFamily:
            '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
          fontFamilyCode:
            '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          controlHeight: 38,
        },
        components: {
          Button: {
            primaryShadow: '0 1px 2px rgba(15, 23, 42, 0.14)',
            fontWeight: 500,
          },
          Table: {
            headerBg: '#F8FAFC',
            headerColor: '#475569',
            headerSplitColor: 'transparent',
            rowHoverBg: '#F8FAFC',
            cellPaddingBlock: 15,
          },
          Tabs: {
            horizontalItemGutter: 28,
            inkBarColor: '#2563EB',
            itemSelectedColor: '#1E3A5F',
            itemHoverColor: '#2563EB',
          },
          Card: {
            headerFontSize: 15,
            borderRadiusLG: 14,
          },
          Tag: {
            borderRadiusSM: 6,
          },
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
