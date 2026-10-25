import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
const base = process.env.E2E_BASE_URL || "http://localhost:4188";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const customer = "浏览器示例-" + Date.now();
const out = "../artifacts/browser";
await mkdir(out, { recursive: true });
const projectSections=['项目概览','沟通与资料','任务与变更','客户汇报','营销草稿'];
const button = (name) => page.getByRole('button', {name:projectSections.includes(name)?new RegExp('^'+name+'(?:\\s*\\d+)?$'):name,exact:true});
try {
  await page.goto(base);
  await button("客户体验").click();
  await button("进入客户演示").click();
  await button("提交装修需求").click();
  await page.getByLabel("客户称呼").fill(customer);
  await page.getByLabel("联系方式（选填）").fill("13800000000");
  await page
    .getByLabel("装修需求 / 微信聊天文字")
    .fill(
      "虚构：89平米两居室，厨房增加收纳，台面换成岩板，颜色未确认，可能影响工期。预算20万元。",
    );
  await page
    .getByLabel("上传资料")
    .setInputFiles({
      name: "聊天需求.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("虚构补充：阳台需要洗烘柜。"),
    });
  await page.getByRole("checkbox").first().check();
  // Drop the first response after the server accepts it: retry must reuse the same intake.
  let dropped = false;
  await page.route("**/api/v1/intakes", async (route) => {
    if (route.request().method() === "POST" && !dropped) {
      dropped = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await button("提交需求").click();
  await page.getByRole("alert").waitFor();
  await button("提交需求").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.unroute("**/api/v1/intakes");
  await page.locator(".intake-item").first().waitFor();
  assert.equal(
    await page.locator(".intake-item").count(),
    1,
    "retry created duplicate intake",
  );
  await button("AI 整理 / 重试").click();
  await page.locator(".note").filter({ hasText: "需求整理结果" }).waitFor();
  await button("授权营销草稿").click();
  await button("撤回营销授权").waitFor();
  await page.screenshot({ path: out + "/customer-intake.png", fullPage: true });
  await button("切换公司工作台").click();
  await button("进入企业演示").click();
  await button("客户线索").click();
  await page
    .getByRole("button", { name: new RegExp(customer) })
    .first()
    .click();
  await button("修改结果").click();
  await page
    .getByLabel("摘要", { exact: true })
    .fill("人工已核对：厨房收纳与岩板台面需求，颜色及时间待确认。");
  await button("确认并保存").click();
  await page.locator(".analysis .badge.approved").waitFor();
  await button("转为装修项目").click();
  await page.locator(".project-progress").waitFor();
  await button("任务与变更").click();
  await page.getByRole("heading", { name: "项目待办" }).waitFor();
  await page.getByRole("textbox", { name: /^负责人：/ }).fill("示例设计师");
  await page.getByLabel(/^日期：/).fill("2026-11-01");
  await button("保存安排").click();
  await page.getByRole("combobox", { name: /^状态：/ }).selectOption("done");
  await page
    .getByLabel("核对费用及工期影响")
    .fill("需要现场核对费用，安装日期待双方确认。");
  await button("提交客户确认").click();
  await page.locator(".badge.awaiting_customer").waitFor();
  await button("导入项目沟通").click();
  await page
    .getByLabel("补充项目沟通")
    .fill("虚构补充：已确认阳台洗烘柜需要预留插座。");
  await page.getByRole("dialog").getByRole("checkbox").check();
  await button("提交需求").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const communication = page
    .locator(".project-intakes .intake-item")
    .filter({ hasText: "虚构补充：已确认阳台洗烘柜需要预留插座。" });
  await communication.waitFor();
  await communication
    .getByRole("button", { name: "整理这条沟通 / 重试" })
    .click();
  const supplemental = page
    .locator(".analysis")
    .filter({ hasText: "虚构补充：已确认阳台洗烘柜需要预留插座" });
  await supplemental.getByRole("button", { name: "确认并保存" }).click();
  await supplemental.locator(".badge.approved").waitFor();
  // Approved analysis remains accessible across project sections.
  await button("任务与变更").click();
  await button("沟通与资料").click();
  await supplemental.locator(".badge.approved").waitFor();
  await button("客户汇报").click();
  await button("生成汇报").click();
  await page.getByLabel("进度汇报内容").waitFor();
  await page
    .getByLabel("进度汇报内容")
    .fill("已核对厨房与阳台需求；任务已完成，台面变更等待客户确认。");
  await button("项目概览").click();
  await button("客户汇报").click();
  assert.equal(
    await page.getByLabel("进度汇报内容").inputValue(),
    "已核对厨房与阳台需求；任务已完成，台面变更等待客户确认。",
  );
  await button("确认并发布给客户").click();
  await page.locator(".report .badge.published").waitFor();
  await button("切换客户体验").click();
  await page
    .locator(".project-card")
    .filter({ hasText: customer + "的装修项目" })
    .click();
  await page
    .getByText("已核对厨房与阳台需求；任务已完成，台面变更等待客户确认。", {
      exact: true,
    })
    .waitFor();
  await button("确认").click();
  await page.locator(".badge.confirmed").waitFor();
  await page.screenshot({
    path: out + "/customer-project.png",
    fullPage: true,
  });
  await button("切换公司工作台").click();
  await button("装修项目").click();
  await page
    .locator(".project-card")
    .filter({ hasText: customer + "的装修项目" })
    .click();
  await button("营销草稿").click();
  for (const kind of ["朋友圈短文", "装修案例", "客户跟进"]) {
    await button("生成" + kind).click();
    await page
      .locator(".draft-card")
      .filter({ has: page.getByText(kind, { exact: true }) })
      .waitFor();
  }
  const draft = page.locator(".draft-card").first();
  await draft.getByRole("button", { name: "修改文案" }).click();
  await draft.getByLabel("文案标题").fill("人工编辑的装修需求草稿");
  await draft
    .getByLabel("文案正文")
    .fill("基于已确认需求整理的虚构示例。发布前人工核对。");
  await draft.getByRole("button", { name: "保存", exact: true }).click();
  await draft
    .getByRole("heading", { name: "人工编辑的装修需求草稿" })
    .waitFor();
  // Clipboard is granted only for the local test origin.
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await draft.getByRole("button", { name: "复制草稿" }).click();
  assert.match(
    await page.evaluate(() => navigator.clipboard.readText()),
    /人工编辑/,
  );
  await page.screenshot({
    path: out + "/company-marketing.png",
    fullPage: true,
  });
  await button("项目概览").click();
  await page.locator(".project-progress").waitFor();
  await page.screenshot({ path: out + "/company-project.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await button("切换客户").click();
  await page.getByRole("heading", { name: "我的装修" }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    "narrow layout overflows",
  );
  await page.screenshot({ path: out + "/mobile-customer.png", fullPage: true });
  await page
    .locator(".project-card")
    .filter({ hasText: customer + "的装修项目" })
    .click();
  await button("撤回营销授权").click();
  await button("授权生成营销草稿").waitFor();
  await button("切换公司").click();
  await button("装修项目").click();
  await page
    .locator(".project-card")
    .filter({ hasText: customer + "的装修项目" })
    .click();
  await button("营销草稿").click();
  await button("生成朋友圈短文").waitFor();
  assert.equal(await button("生成朋友圈短文").isDisabled(), true);
  assert.equal(
    await page.locator(".draft-card").count(),
    0,
    "withdrawal did not remove drafts",
  );
  for (const name of [
    "项目概览",
    "沟通与资料",
    "任务与变更",
    "客户汇报",
    "营销草稿",
  ]) {
    await button(name).click();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      "company section overflows at 390px: " + name,
    );
  }
  await page.screenshot({ path: out + "/mobile-company.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await button("营销灵感").click();
  await page.getByRole("heading", { name: "营销灵感." }).waitFor();
  await button("操作记录").click();
  await page.locator("tbody tr").first().waitFor();
  await button("工作概览").click();
  await page.locator(".stats").waitFor();
  await page.screenshot({
    path: out + "/company-overview.png",
    fullPage: true,
  });
  await button("装修项目").click();
  await page.getByLabel("搜索项目").fill(customer);
  assert.equal(await page.locator(".project-card").count(), 1);
  await page.getByLabel("搜索项目").fill("没有这样的项目-e2e");
  await page.getByText("没有匹配的项目，试试其他名称或地址。").waitFor();
  await page.locator('.project-shortcuts button').filter({hasText:customer}).click();
  await page.locator('.project-progress').waitFor();
  await page.setViewportSize({width:1280,height:800});
  await page.getByRole('button',{name:'切换客户体验',exact:true}).scrollIntoViewIfNeeded();
  assert.equal(await page.getByRole('button',{name:'切换客户体验',exact:true}).isVisible(),true);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      {
        result: "PASS",
        base,
        customer,
        checks: [
          "lost-response retry",
          "file upload",
          "human edit/approval",
          "project communication/recovery",
          "task owner/date/status",
          "customer confirms change",
          "published report",
          "three draft types",
          "edit/save/copy",
          "consent withdrawal",
          "390px layout",
          "project sections",
          "project search",
          "unsaved report preserved",
          "company sections at 390px",
        ],
        screenshots: out,
      },
      null,
      2,
    ),
  );
} catch (e) {
  await page.screenshot({ path: out + "/failure.png", fullPage: true });
  console.error(await page.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
