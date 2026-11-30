import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] || process.env.E2E_BASE_URL || 'http://127.0.0.1:18188';
const login = process.env.PRODUCTION_SMOKE_LOGIN || 'local-admin';
const password = process.env.PRODUCTION_SMOKE_PASSWORD;
if (!password) {
  console.error('缺少 PRODUCTION_SMOKE_PASSWORD 环境变量，已退出。');
  process.exit(2);
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
try {
  await page.goto(base + '/login');
  await page.getByLabel('账号', { exact: true }).fill(login);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录工作台', exact: true }).click();
  await page.waitForURL('**/overview');
  await page.locator('.metric-card').first().waitFor();
  assert.equal(await page.getByText('客户线索', { exact: true }).count() > 0, true);
  console.log(JSON.stringify({ result: 'PASS', mode: 'password', path: new URL(page.url()).pathname }));
} finally {
  await browser.close();
}
