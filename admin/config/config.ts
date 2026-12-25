// Adapted from Ant Design Pro v6.0.3 (Alipay.inc, MIT). See UPSTREAM.md.
import { defineConfig } from '@umijs/max';
import { ANTD_THEME_CONFIG } from '../src/theme/tokens';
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
      theme: ANTD_THEME_CONFIG,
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
