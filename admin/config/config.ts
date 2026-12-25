// Adapted from Ant Design Pro v6.0.3 (Alipay.inc, MIT). See UPSTREAM.md.
import { defineConfig } from '@umijs/max';
import settings from './defaultSettings';
import routes from './routes';

export default defineConfig({
  hash: true,
  routes,
  title: 'RenoFlow Pro Studio',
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
          colorPrimary: '#141416',
          colorPrimaryHover: '#27272A',
          colorPrimaryActive: '#09090B',
          colorInfo: '#C83E2B',
          colorLink: '#C83E2B',
          colorLinkHover: '#A93222',
          colorSuccess: '#1F6F4A',
          colorWarning: '#9A5B13',
          colorError: '#B42318',
          colorText: '#141416',
          colorTextSecondary: '#52525B',
          colorTextTertiary: '#71717A',
          colorBgLayout: '#F6F6F7',
          colorBgContainer: '#FFFFFF',
          colorBorder: '#E4E4E7',
          colorBorderSecondary: '#E4E4E7',
          borderRadius: 8,
          borderRadiusLG: 10,
          fontSize: 14,
          fontFamily:
            '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
          fontFamilyCode:
            '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          controlHeight: 36,
        },
        components: {
          Button: {
            primaryShadow: 'none',
            defaultShadow: 'none',
            fontWeight: 500,
          },
          Table: {
            headerBg: '#F2F2F4',
            headerColor: '#52525B',
            headerSplitColor: 'transparent',
            borderColor: '#E4E4E7',
            rowHoverBg: '#FAFAFB',
            cellPaddingBlock: 14,
          },
          Tabs: {
            horizontalItemGutter: 26,
            inkBarColor: '#C83E2B',
            itemSelectedColor: '#141416',
            itemHoverColor: '#C83E2B',
          },
          Card: {
            headerFontSize: 15,
            borderRadiusLG: 10,
          },
          Tag: {
            borderRadiusSM: 4,
          },
          Segmented: {
            trackBg: '#F2F2F4',
            itemSelectedBg: '#FFFFFF',
            itemSelectedColor: '#141416',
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
