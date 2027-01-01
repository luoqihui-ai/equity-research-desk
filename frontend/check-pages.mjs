import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const base = "/equity-research-desk/";
const site = resolve("out");
const live = process.argv.includes("--live");
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const file = resolve(site, path.slice(base.length) || "index.html");
  if (!path.startsWith(base) || !file.startsWith(site + "/")) return res.writeHead(404).end();
  const types = {
    html: "text/html; charset=utf-8",
    js: "application/javascript",
    css: "text/css",
    svg: "image/svg+xml",
    csv: "text/csv",
  };
  try {
    const value = await readFile(file);
    res.writeHead(200, { "Content-Type": types[file.split(".").at(-1)] || "text/plain" }).end(value);
  } catch {
    res.writeHead(404).end();
  }
});
if (!live) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = (live ? "https://luoqihui-ai.github.io" : "http://127.0.0.1:" + server.address().port) + base;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
  const errors = [];
  page.setDefaultTimeout(live ? 15000 : 4500);
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url().slice(0, 150)]);
  });
  page.on("request", (r) => {
    if (!r.url().startsWith(url) || r.url().includes("/api/") || r.method() !== "GET")
      errors.push("unexpected request " + r.url().split("?")[0].slice(0, 150));
  });
  page.on("pageerror", (e) => errors.push(e.name));
  const button = (name) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  const click = async (name) => button(name).click();
  const ready = async () => page.locator(".goal").waitFor();
  const has = async (text) => page.getByText(text, { exact: true }).first().waitFor();
  const layout = async (width, height) => {
    await page.setViewportSize({ width, height });
    await ready();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    console.log(width + "px OK");
  };
  try {
    const result = await page.goto(url, { waitUntil: "networkidle", timeout: 45000 });
    assert.equal(result.status(), 200);
    await layout(1440, 900);
    await has("在线体验");
    if (process.argv.includes("--cover")) await page.screenshot({ path: join("../docs", "workspace.png") });
    await click("查看拆解");
    await click("+1.969");
    await page.locator(".evidence .source").first().waitFor();
    await click("同行比较");
    await click("动力电池");
    await has("待核");
    await has("排除");
    await click("智能研究");
    await layout(1024, 768);
    await layout(390, 844);
    await click("打开投研主管");
    await click("收起投研主管");
    await click("发起研究");
    assert.equal(await page.locator("input[type=password],input[type=file]").count(), 0);
    await page.locator("dialog input[type=checkbox]").check();
    await click("开始研究");
    await page.getByText("已完成", { exact: true }).first().waitFor();
    await layout(1440, 900);
    await click("暂不处理");
    await has("毛利率拆解已暂缓");
    await page.reload();
    await ready();
    await has("毛利率拆解已暂缓");
    await click("确认追加");
    await has("+1.969");
    await click("保存毛利率变动拆解");
    await button("取消保存毛利率变动拆解").waitFor();
    await click("笔记");
    await page.locator(".composer textarea").fill("核对分产品口径");
    await click("保存笔记");
    await page.locator(".note p").filter({ hasText: "核对分产品口径" }).first().waitFor();
    await page.reload();
    await ready();
    await click("笔记");
    await page.locator(".note p").filter({ hasText: "核对分产品口径" }).first().waitFor();
    await click("成果库");
    await page.locator("dialog .file-row").first().click();
    await has("+1.969");
    await click("示例表格");
    await click("载入示例表格");
    await page.locator("dialog table").waitFor();
    assert.equal(await page.locator("input[type=file]").count(), 0);
    await page.locator("dialog input[type=checkbox]").check();
    await click("开始研究");
    await page
      .getByRole("heading", { name: /甲公司/ })
      .first()
      .waitFor();
    assert.deepEqual(errors, []);
    console.log("已验证工作台、同行口径、证据、追加、笔记保存、成果重开与虚构表格研究，全程无后端调用。");
  } catch (e) {
    console.error(errors);
    console.error((await page.locator("body").innerText()).slice(-500));
    throw e;
  }
} finally {
  await browser.close();
  if (server.listening) server.close();
}
