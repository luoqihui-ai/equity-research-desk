import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const evidence = "../docs/evidence/阶段2-1/";
const address = "http://127.0.0.1:3216";
const work = await mkdtemp(join(tmpdir(), "research-check-"));
const browser = await chromium.launch({ headless: true });
let server;
const errors = [];
const profile = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
});
const page = await profile.newPage();
page.on("pageerror", (e) => errors.push(e.name + e.message.slice(0, 110)));
page.setDefaultTimeout(6000);
const btn = (name) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
const click = async (name) => btn(name).click();
const ready = async () => page.locator(".goal").waitFor();
const shot = async (name) => {
  await wait(180);
  const over = await page.evaluate(
    () =>
      document.body.scrollWidth > innerWidth ||
      document.querySelector("main").scrollWidth > document.querySelector("main").clientWidth + 2,
  );
  assert.equal(over, false, "页面出现横向溢出 " + name);
  await page.screenshot({ path: evidence + name + ".png" });
  console.log(name, "OK");
};
const target = "http://127.0.0.1:18372";
async function isolate(tab) {
  await tab.route("**/api/v1/**", async (route) => {
    const loc = new URL(route.request().url());
    await route.continue({ url: target + loc.pathname + loc.search });
  });
}
try {
  if (!process.argv.includes("--preview")) {
    // Use an isolated store, including for the initial browser session.

    server = spawn(
      ".venv/bin/python",
      ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "18372", "--no-access-log"],
      {
        cwd: "../backend",
        env: { ...process.env, RESEARCH_DATA_DIR: work, MODEL_ENABLED: "false", MODEL_API_KEY: "" },
        stdio: "ignore",
      },
    );
    for (let n = 0; n < 60; n++) {
      if (server.exitCode !== null) throw Error("Isolated test port unavailable");
      if (
        await fetch(target + "/api/v1/health")
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await wait(120);
    }
    assert.equal(server.exitCode, null);
    await isolate(page);
  }
  await page.goto(address);
  await ready();
  await shot("智能研究-1440px");
  await page.keyboard.press("Control+k");
  await page.locator("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1024, height: 768 });
  await shot("智能研究-1024px");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("智能研究-390px");
  await page.locator(".mobile-actions").getByRole("button", { name: "发起研究" }).click();
  await page.getByRole("button", { name: "开始研究" }).waitFor();
  await click("关闭对话框");
  await click("导入资料");
  await page.locator("dialog input[type=file]").waitFor({ state: "attached" });
  await click("关闭对话框");
  await page.setViewportSize({ width: 1440, height: 900 });
  await click("查看拆解");
  await page.getByText("+1.969", { exact: true }).first().waitFor();
  await click("+1.969");
  await page.locator(".evidence .source").first().waitFor();
  await shot("毛利率拆解与证据-1440px");
  await click("同行比较");
  await click("动力电池");
  await page.getByText("待核", { exact: true }).first().waitFor();
  await click("智能研究");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("打开投研主管");
  await page.locator(".lead").waitFor();
  await shot("投研主管-390px");
  await page.locator(".composer textarea").fill("2024年归母净利润");
  await page.locator(".composer textarea").press("Enter");
  await page.getByText("宁德时代 · 2024 年归母净利润", { exact: true }).waitFor();
  await click("收起投研主管");
  assert.deepEqual(errors, []);
  if (!process.argv.includes("--preview")) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await ready();
    await click("发起研究");
    await page.getByRole("button", { name: "开始研究" }).waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
    assert.equal(await page.getByText(/邀请码|退出登录/).count(), 0);
    await page.locator("dialog input[type=checkbox]").check();
    await click("开始研究");
    await btn("确认追加").waitFor();
    await shot("个人研究-1440px");
    await click("暂不处理");
    await page.getByText("毛利率拆解已暂缓").waitFor();
    await page.reload();
    await ready();
    await page.getByText("毛利率拆解已暂缓").waitFor();
    await click("确认追加");
    await page.getByText("+1.969", { exact: true }).first().waitFor();
    await click("保存毛利率变动拆解");
    await btn("取消保存毛利率变动拆解").waitFor();
    await click("笔记");
    await page.locator(".composer textarea").fill("核对分产品口径");
    await click("保存笔记");
    await page.getByText("核对分产品口径", { exact: true }).first().waitFor();
    await page.reload();
    await ready();
    await click("成果库");
    await page.locator("dialog .file-row").first().click();
    await page.getByText("+1.969", { exact: true }).first().waitFor();
    await click("导入资料");
    await page.locator("input[type=file]").setInputFiles("../docs/样例导入.csv");
    await page.locator(".mapping select").first().waitFor();
    await shot("导入映射-1440px");
    await page.locator("dialog input[type=checkbox]").check();
    await click("开始研究");
    await page
      .getByRole("heading", { name: /甲公司/ })
      .first()
      .waitFor();
    await click("证据");
    await page.getByText("1,100.00 万元", { exact: true }).waitFor();
    await click("更多研究操作");
    await click("撤销资料权限");
    await click("确认撤权");
    await page.getByText("示例研究", { exact: true }).waitFor();
    await click("个人空间");
    await click("查看我的研究");
    await page.locator("dialog .file-row").first().waitFor();
    assert.equal(await page.locator("dialog .file-row").count(), 1);
    await page.keyboard.press("Escape");
    // A new browser profile may start working immediately, without seeing the other profile's data.
    const visitor = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    visitor.setDefaultTimeout(6000);
    await isolate(visitor);
    await visitor.goto(address);
    await visitor.locator(".goal").waitFor();
    await visitor.getByRole("button", { name: "研究项目", exact: true }).click();
    await visitor.getByText("还没有研究项目", { exact: true }).waitFor();
    await visitor.close();
    // A new tab using the original profile can still see the saved result.
    const tab = await profile.newPage();
    tab.setDefaultTimeout(6000);
    await isolate(tab);
    await tab.goto(address);
    await tab.locator(".goal").waitFor();
    await tab.getByRole("button", { name: "成果库", exact: true }).click();
    await tab.locator("dialog .file-row").first().waitFor();
    await tab.close();
    await page.context().clearCookies();
    await page.reload();
    await ready();
    await click("研究项目");
    await page.getByText("还没有研究项目", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "直接进入、研究、暂缓、刷新、确认追加、证据、收藏、笔记、表格导入、撤权、同浏览器重开及跨空间隔离通过",
    );
  }
} catch (e) {
  console.error(errors);
  if ((await page.locator("input[type=password]").count()) === 0)
    await page.screenshot({ path: "../data/ui-error.png" });
  throw e;
} finally {
  await browser.close();
  if (server && server.exitCode === null) {
    server.kill();
    await new Promise((r) => server.once("exit", r));
  }
  await rm(work, { recursive: true, force: true });
}
