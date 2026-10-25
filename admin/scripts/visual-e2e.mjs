import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {ensureFixture} from './migration-fixture.mjs';
const base=process.env.E2E_BASE_URL||'http://127.0.0.1:4188';
const fixture=await ensureFixture(base);
await mkdir('../artifacts/migration/after',{recursive:true});
const browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(({admin,customer})=>{localStorage.setItem('renoflow_admin',JSON.stringify(admin));localStorage.setItem('renoflow_customer',JSON.stringify(customer))},fixture);
try{
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:1000});
  if(width===390){await page.goto(base+'/overview');await page.locator('.metric-card').first().waitFor();const menu=page.getByRole('button',{name:'导航菜单',exact:true}).first();await menu.focus();await page.keyboard.press('Enter');await page.getByRole('link',{name:'客户线索',exact:true}).waitFor();await page.keyboard.press('Escape')}

  for(const [name,path,selector] of [['overview','/overview','.metric-card'],['lead','/leads/'+fixture.intake.lead_id,'.analysis-review'],['project','/projects/'+fixture.project.id+'/overview','.project-health'],['tasks','/projects/'+fixture.project.id+'/tasks','.task-title-cell:visible'],['marketing','/projects/'+fixture.project.id+'/marketing','[data-testid="draft-editor"]']]){
   await page.goto(base+path);await page.locator(selector).first().waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${name} overflows at ${width}`);
   await page.screenshot({path:`../artifacts/migration/after/${name}-${width}.png`,fullPage:true});
   if(name==='tasks'){await page.getByRole('button',{name:'编辑安排',exact:true}).first().click();const drawer=page.getByRole('dialog',{name:'编辑任务安排',exact:true});await drawer.waitFor();await drawer.getByLabel('负责人',{exact:true}).focus();await page.keyboard.press('Tab');assert.equal(await drawer.evaluate(d=>d.contains(document.activeElement)),true,'focus escaped task drawer');await page.screenshot({path:`../artifacts/migration/after/drawer-${width}.png`,fullPage:true});await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'})}

  }
  await page.goto(base+'/leads');await page.getByRole('button',{name:'登记需求',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();await page.getByLabel('客户称呼',{exact:true}).fill('焦点检查（未提交）');await page.keyboard.press('Tab');
  assert.equal(await dialog.evaluate(d=>d.contains(document.activeElement)),true,'focus escaped modal');await page.screenshot({path:`../artifacts/migration/after/modal-${width}.png`,fullPage:true});await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.textContent?.includes('登记需求'));
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',viewports:[1440,1024,390],pages:['overview','lead','project','tasks','marketing'],checks:['no horizontal overflow','modal focus and restored trigger','drawer focus and escape','mobile menu keyboard','escape closes modal','real deep links'],screenshots:'artifacts/migration/after'},null,2));
}catch(e){await page.screenshot({path:'../artifacts/migration/visual-failure.png',fullPage:true});console.error((await page.locator('body').innerText()).slice(0,2500));throw e}finally{await browser.close()}
