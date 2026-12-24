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
          colorPrimary: '#1A1816',
          colorPrimaryHover: '#302C28',
          colorPrimaryActive: '#0F0E0D',
          colorInfo: '#9E4A2B',
          colorLink: '#9E4A2B',
          colorLinkHover: '#7D381E',
          colorSuccess: '#2F6B4E',
          colorWarning: '#9E6319',
          colorError: '#A83226',
          colorText: '#1A1816',
          colorTextSecondary: '#5C574F',
          colorTextTertiary: '#7A746A',
          colorBgLayout: '#F7F5F0',
          colorBgContainer: '#FFFFFF',
          colorBorder: '#DFD9CD',
          colorBorderSecondary: '#EAE4D9',
          borderRadius: 8,
          borderRadiusLG: 12,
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
            headerBg: '#F4F1EA',
            headerColor: '#5C574F',
            headerSplitColor: 'transparent',
            borderColor: '#EAE4D9',
            rowHoverBg: '#FAF8F4',
            cellPaddingBlock: 14,
          },
          Tabs: {
            horizontalItemGutter: 26,
            inkBarColor: '#9E4A2B',
            itemSelectedColor: '#1A1816',
            itemHoverColor: '#9E4A2B',
          },
          Card: {
            headerFontSize: 15,
            borderRadiusLG: 12,
          },
          Tag: {
            borderRadiusSM: 6,
          },
          Segmented: {
            trackBg: '#EFECE5',
            itemSelectedBg: '#FFFFFF',
            itemSelectedColor: '#1A1816',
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
