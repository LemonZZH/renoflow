import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

// End-to-end regression for the flagship 108㎡ sandbox: dual-theme login, 3D twin + X-Ray + spatial validation,
// handover dossier, render studio, VIP site patrol (+voice input) and the warm customer home portal.
const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:4188';
const FLAGSHIP = '南山海岸城 108㎡ 现代原木奶油风（旗舰样板）';
const out = '../artifacts/studio';
const pageErrors = [];
const checks = [];
const T = 30000;

await mkdir(out, {recursive: true});
const browser = await chromium.launch({
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader'],
});
const context = await browser.newContext({viewport: {width: 1440, height: 1100}});
const page = await context.newPage();
page.setDefaultTimeout(T);
page.on('pageerror', (e) => pageErrors.push(e.message));

const button = (name, scope = page) => scope.getByRole('button', {name, exact: true});
const tab = (name) => page.getByRole('tab', {name, exact: true});
const visibleText = (text, scope = page) => scope.getByText(text).filter({visible: true}).first();
const seen = async (text, scope = page) => visibleText(text, scope).waitFor({state: 'visible', timeout: T});
const pass = (name) => {
  checks.push(name);
  console.log('PASS stage:', name);
};
const openSegment = (text) => page.locator('.ant-segmented-item-label').filter({hasText: text}).first().click();
const closeModal = async (modal) => {
  await page.keyboard.press('Escape');
  await modal.waitFor({state: 'hidden'});
};
const assertNoOverflow = async (label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'horizontal overflow: ' + label);
// Opens the delivery & concealed-works handover dossier modal and checks its archive contents.
const checkDossier = async (label) => {
  await page.locator('[data-testid="open-handover-dossier-btn"]').or(button(/交付与隐蔽维保手册/)).first().click();
  const modal = page.locator('.ant-modal.rf-dossier-modal, [data-testid="handover-dossier"]').filter({visible: true}).first();
  await modal.waitFor({state: 'visible'});
  await modal.locator('[data-testid="handover-archive-code"]').filter({hasText: /RF-DOC-/}).first().waitFor({state: 'visible'});
  await modal.locator('[data-testid="dossier-section-concealed"]').filter({hasText: /10\s*年隐蔽工程/}).first().waitFor({state: 'visible'});
  await modal.locator('[data-testid="dossier-section-bom"]').filter({hasText: /BOM|清单/}).first().waitFor({state: 'visible'});
  await page.screenshot({path: `${out}/dossier-${label}.png`});
  await closeModal(modal);
};
const gotoTab = async (name, pathPart) => {
  await tab(name).click();
  await page.waitForURL(`**/projects/${projectId}/${pathPart}`);
};

let projectId = '';
try {
  // 1. Login dual-theme + instant flagship sandbox
  await page.goto(`${BASE_URL}/login`);
  await page.locator('.login-page.is-staff').waitFor();
  await openSegment('客户体验');
  await page.locator('.login-page.is-customer').waitFor();
  await page.screenshot({path: `${out}/login-customer.png`});
  await openSegment('公司工作台');
  await page.locator('.login-page.is-staff').waitFor();
  await page.screenshot({path: `${out}/login-staff.png`});
  await button('使用公开隔离沙箱免密体验').click();
  await button('进入企业沙箱').click();
  await page.waitForURL('**/overview');
  pass('dual-theme login + enterprise sandbox (seed_showcase)');

  await page.goto(`${BASE_URL}/projects`);
  const tile = page.locator('.project-tile').filter({hasText: FLAGSHIP}).first();
  await tile.waitFor();
  await tile.click();
  await page.waitForURL(/\/projects\/[^/]+/);
  projectId = new URL(page.url()).pathname.split('/')[2];
  assert.ok(projectId, 'flagship project id missing from URL');
  pass('flagship 108㎡ project seeded and opened');

  // 2. 3D twin + X-Ray + spatial validation + dossier
  await gotoTab('3D 空间沙盘', 'spatial');
  await page.locator('.spatial-twin-shell.is-staff canvas, .spatial-twin-shell.is-staff svg, .spatial-svg-stage').first().waitFor();
  const valPill = page.locator('[data-testid="spatial-validation-pill"]').filter({hasText: /空间校核/}).first();
  await valPill.waitFor({state: 'visible'});
  await valPill.click();
  await page.locator('[data-testid="spatial-validation-panel"]').first().waitFor({state: 'visible'});
  await valPill.click();
  await openSegment('隐蔽工程透视');
  await seen('隐蔽工程 X-Ray 透视');
  const concealedTab = page.locator('.ant-segmented-item-label').filter({hasText: /^隐蔽工程/}).last();
  if (await concealedTab.isVisible().catch(() => false)) {
    await concealedTab.click();
    await page.locator('.spatial-concealed-item').first().waitFor();
  }
  await page.waitForTimeout(500);
  await page.screenshot({path: `${out}/staff-spatial-xray.png`});
  await openSegment('明面实景').catch(() => {});
  await checkDossier('staff');
  pass('3D twin, spatial validation, X-Ray, handover dossier');

  // 3. Render studio + 360° Panorama viewer
  await gotoTab('效果图方案', 'renders');
  await page.locator('.studio-panel-shell.is-staff .studio-render-card, .studio-render-card').first().waitFor();
  assert.ok((await page.locator('.studio-render-card').count()) >= 1, 'no seeded render cards');
  await seen(/风格一致性参照房间/);
  await page.screenshot({path: `${out}/staff-renders.png`, fullPage: true});
  const panoBtn = page.locator('[data-testid="open-panorama-360-btn"]').first();
  await panoBtn.waitFor({state: 'visible', timeout: T});
  await panoBtn.click();
  const panoModal = page.locator('[data-testid="panorama-viewer-modal"]').first();
  await panoModal.waitFor({state: 'visible', timeout: T});
  await seen('360° 全景环视');
  await page.waitForTimeout(800);
  await page.screenshot({path: `${out}/staff-panorama-360.png`});
  await page.keyboard.press('Escape');
  await panoModal.waitFor({state: 'hidden', timeout: T});
  pass('render studio cards + 360 panorama viewer + style consistency reference');

  // 4. VIP site patrol + voice input
  await gotoTab('工地巡检', 'inspections');
  await seen('VIP 每日云监理已开启');
  await page.locator('.studio-inspection-card').first().waitFor();
  await seen('语音录入');
  await page.screenshot({path: `${out}/staff-inspections.png`, fullPage: true});
  pass('VIP site patrol records + voice input');

  // 5. Customer warm home portal, same sandbox
  await button('客户体验').click();
  await page.locator('.rf-customer-portal, .login-page.is-customer').first().waitFor();
  if (await page.locator('.login-page.is-customer').isVisible().catch(() => false)) {
    const sandboxToggle = button('使用公开隔离沙箱免密体验');
    if (await sandboxToggle.isVisible().catch(() => false)) await sandboxToggle.click();
    await button('进入客户沙箱').click();
    await page.waitForURL('**/customer');
  }
  await page.locator('.rf-customer-portal').waitFor();
  const steps = page.locator('.rf-journey-stepper .rf-journey-step');
  await steps.first().waitFor();
  assert.equal(await steps.count(), 4, 'journey stepper must show 4 stages');
  const card = page.locator('.customer-project-card').filter({hasText: FLAGSHIP}).first();
  await card.waitFor();
  await page.screenshot({path: `${out}/customer-home.png`, fullPage: true});
  await card.click();
  await page.waitForURL(`**/customer/projects/${projectId}`);
  await page.locator('.rf-customer-portal').waitFor();
  await seen(/待您确认变更/);
  await page.locator('.spatial-twin-shell.is-customer').first().waitFor();
  await page.locator('.studio-panel-shell.is-customer').first().waitFor();
  await page.locator('.studio-render-card').first().waitFor();
  await page.locator('.studio-inspection-card').first().waitFor();
  await assertNoOverflow('customer project');
  await page.screenshot({path: `${out}/customer-project.png`, fullPage: true});
  await checkDossier('customer');
  pass('customer warm portal: stepper, pending change, renders, patrol feed, dossier');

  assert.deepEqual(pageErrors, [], 'uncaught page errors: ' + pageErrors.join(' | '));
  console.log(`PASS: studio-e2e (${checks.length} stages: ${checks.join('; ')}) base=${BASE_URL} project=${projectId}`);
} catch (e) {
  await page.screenshot({path: `${out}/failure.png`, fullPage: true}).catch(() => {});
  console.error('FAIL: studio-e2e at', page.url());
  console.error('pageErrors:', pageErrors);
  console.error((await page.locator('body').innerText().catch(() => '')).slice(0, 3000));
  process.exitCode = 1;
  throw e;
} finally {
  await browser.close();
}
