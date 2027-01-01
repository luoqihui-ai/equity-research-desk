import { lookup } from "./lookup";
import { precise, profitScale } from "./graphics";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  active,
  demo,
  getSources,
  matching,
  message,
  nextCollection,
  num,
  percent,
  request,
  RequestError,
  safeLink,
  shortDate,
  type Analysis,
  type Evidence,
  type Project,
  type Source,
} from "./core";

function example(): Analysis {
  return {
    company: "宁德时代",
    code: "300750.SZ",
    year: 2025,
    prior_year: 2024,
    source_count: 0,
    trend: [],
    signals: [],
    breakdown: [],
    warnings: [],
    can_suggest: true,
    peers: [
      {
        company: "亿纬锂能",
        code: "300014.SZ",
        margin: 16.17,
        prior_margin: 17.41,
        delta: -1.24,
        product_margin: null,
        product_status: "待核",
        reason: "口径待核",
        evidence: null,
        product_evidence: null,
      },
    ],
  };
}

describe("财务数字", () => {
  it("保留零和负值，百分点单列正负号，不将百分数再次乘百", () => {
    expect(percent(0)).toBe("0.00%");
    expect(percent(26.27)).toBe("26.27%");
    expect(num(0, 3, true)).toBe("0.000");
    expect(num(1.8281, 3, true)).toBe("+1.828");
    expect(num(-0.901, 3, true)).toBe("-0.901");
    expect(num(4237.01834)).toBe("4,237.02");
  });

  it("缺失不按零展示，缺日期不冒充当前日期", () => {
    for (const value of [null, NaN, Infinity, -Infinity]) {
      expect(num(value, 2, true)).toBe("—");
      expect(percent(value)).toBe("—");
    }
    expect(shortDate("")).toBe("");
  });
});

describe("研究状态与检索", () => {
  it("只对符合条件的样本提出建议，未确认不启动拆解，示例之间互不污染", () => {
    const a = demo(example());
    const b = demo({ ...example(), can_suggest: false });
    expect(a.suggestion).toBe("pending");
    expect(b.suggestion).toBe("none");
    expect(a.tasks.map((task) => task.key)).toEqual(["finance", "industry"]);
    a.saved.push("trend");
    a.tasks[0].status = "failed";
    expect(b.saved).toEqual([]);
    expect(b.tasks[0].status).toBe("completed");
  });

  it("仅对排队和运行中的任务继续轮询", () => {
    const p = demo(example());
    expect(active()).toBe(false);
    expect(active(null)).toBe(false);
    for (const status of ["pending", "running"]) {
      expect(active({ ...p, status })).toBe(true);
    }
    for (const status of ["paused", "failed", "cancelled", "completed", "revoked"]) {
      expect(active({ ...p, status })).toBe(false);
    }
  });

  it("按代码、同行、截至日、研究问题检索；撤权项目即使保留旧分析也不可见", () => {
    const p = { ...demo(example()), id: "a", question: "盈利变化" };
    const hidden = { ...p, id: "b", status: "revoked" };
    const empty = { ...p, id: "c", question: "另一项任务", as_of: "2024-03-20", analysis: null };
    const items = [hidden, p, empty];
    for (const text of [" 300750.sz ", "亿纬", "宁德", "2026-04", "盈利变化"]) {
      expect(matching(items, text)).toEqual([p]);
    }
    expect(matching(items, " ")).toEqual([p, empty]);
    expect(matching(items, "另一项")).toEqual([empty]);
    expect(matching(items, "未覆盖公司")).toEqual([]);
  });

  it("恢复的新版本替换旧记录，重复更新不增加条目，不改原列表", () => {
    const old: Project = { ...demo(example()), id: "a", status: "paused" };
    const other = { ...old, id: "b" };
    const fresh = { ...old, status: "running" };
    const original = [other, old];
    const updated = nextCollection(original, fresh);
    expect(updated).toEqual([fresh, other]);
    expect(nextCollection(updated, fresh)).toEqual(updated);
    expect(original).toEqual([other, old]);
  });
});

describe("证据定位", () => {
  it("合并全部结果中的重复证据，同页不同位置的原始行和不同原值均保留", () => {
    const a = example();
    const source: Source = { title: "年报", location: "第 25 页 A1", value: "100" };
    const nextCell = { ...source, location: "第 25 页 B1" };
    const changed = { ...source, value: "101" };
    const other = { ...source, title: "同行年报" };
    const last = { ...source, location: "第 116 页" };
    const facts = (...sources: Source[]): Evidence => ({
      title: "合并毛利率",
      formula: "毛利 ÷ 收入",
      detail: "合并口径",
      sources,
    });
    a.trend.push({
      year: 2025,
      profit: null,
      margin: 26.27,
      profit_evidence: null,
      margin_evidence: facts(source),
    });
    a.peers[0].evidence = facts(
      {
        value: source.value,
        location: source.location,
        title: source.title,
        url: null,
      },
      other,
    );
    a.peers[0].product_evidence = facts(nextCell);
    a.signals.push({ label: "动力", delta: -0.1, evidence: facts(changed) });
    a.breakdown.push({
      label: "其余",
      mix: -0.901,
      within: 1.969,
      total: 1.068,
      evidence: facts(last, source),
    });
    expect(getSources(a)).toEqual([source, other, nextCell, changed, last]);
    expect(getSources(example())).toEqual([]);
  });

  it("仅保留无内嵌凭证的 HTTPS 原页，保留锚点", () => {
    expect(safeLink("https://EXAMPLE.invalid/r.pdf#page=25")).toBe("https://example.invalid/r.pdf#page=25");
    for (const url of [
      null,
      undefined,
      "",
      "不是链接",
      "/relative",
      "//example.invalid",
      "http://example.invalid",
      "file:///tmp/a.pdf",
      "javascript:alert(1)",
      "data:text/html,hello",
      "https://user@example.invalid",
      "https://user:password@example.invalid",
    ]) {
      expect(safeLink(url)).toBeUndefined();
    }
  });
});

describe("同源 API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("读操作禁缓存并传递取消信号，写操作序列化 JSON", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    const { signal } = new AbortController();
    expect(await request("/projects", undefined, signal)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/projects",
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        signal,
      }),
    );
    expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
    await request("/projects/a/actions", { action: "defer" });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/projects/a/actions",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ action: "defer" }),
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("文件导入保留原 FormData，由浏览器指定 multipart 边界", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "preview" }));
    vi.stubGlobal("fetch", fetchMock);
    const form = new FormData();
    form.append("file", new Blob(["a,b\n1,2"]), "sample.csv");
    await request("/imports", form);
    const init = fetchMock.mock.calls[0][1];
    expect(init.body).toBe(form);
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it("保留可展示的业务错误和 HTTP 状态，非 JSON、空响应与网络异常不泄漏底层详情", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ error: { code: "NO_ACCESS", message: "无访问权限" } }, { status: 404 }),
        )
        .mockResolvedValueOnce(new Response("<html>internal trace</html>", { status: 502 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 })),
    );
    const access = await request("/projects/a").catch((e) => e);
    if (!(access instanceof RequestError)) throw new Error("未收到标准请求错误");
    expect(access.status).toBe(404);
    expect(message(access)).toBe("无访问权限");
    for (const status of [502, 204]) {
      await expect(request("/projects")).rejects.toMatchObject({
        status,
        message: "研究服务暂不可用，请稍后重试。",
      });
    }
    expect(message(new TypeError("internal trace"))).toBe("连接中断，请检查本机服务后重试。");
  });
});

describe("主管的本地依据查询", () => {
  const evidence = (title: string): Evidence => ({ title, detail: "", formula: "", sources: [] });
  function sample() {
    const a = example();
    a.peers[0].evidence = evidence("同行合并毛利率");
    a.peers.unshift({ ...a.peers[0], company: a.company, code: a.code, evidence: evidence("合并毛利率") });
    a.trend = [2024, 2025].map((year) => ({
      year,
      profit: 0.003,
      margin: 10,
      profit_evidence: evidence(year + " 年归母净利润"),
      margin_evidence: evidence(year + " 年毛利率"),
    }));
    return a;
  }
  it("指定期间和标的后只返回相应已核验材料", () => {
    const a = sample();
    expect(lookup(a, "2024年宁德时代的归母净利润是多少？").title).toBe("2024 年归母净利润");
    expect(lookup(a, "300014 毛利率").title).toBe("同行合并毛利率");
    expect(lookup(a, "2025年营业成本").title).toBe("2025 年毛利率");
  });
  it("未收录的公司、指标或年份不能套用核心公司数据", () => {
    for (const q of [
      "2019年毛利率",
      "腾讯毛利率",
      "000001毛利率",
      "亿纬锂能归母净利润",
      "亿纬锂能营业收入",
      "2024年亿纬锂能毛利率",
      "动力电池净利润",
      "未公开的盈利预测",
    ]) {
      expect(lookup(sample(), q).title).toBe("当前资料无法直接回答");
    }
  });
  it("分清组内贡献、当期毛利率和经营原因", () => {
    const a = sample();
    expect(lookup(a, "其余业务贡献").detail).toContain("先在主动建议");
    a.breakdown.push({
      label: "其余业务",
      mix: -0.901,
      within: 1.969,
      total: 1.068,
      evidence: evidence("组内贡献"),
    });
    expect(lookup(a, "其余业务贡献").title).toBe("组内贡献");
    expect(lookup(a, "原材料降价原因").title).toContain("待核");
  });
  it("小额和负值按同一尺度显示", () => {
    const a = sample();
    expect(profitScale(a)).toEqual({ unit: "万元", factor: 10000 });
    a.trend.forEach((t) => (t.profit = -0.00000002));
    expect(profitScale(a)).toEqual({ unit: "元", factor: 100000000 });
    expect(precise(-0.000084)).toBe("-0.000084");
  });
  it("对毛利率反向变化的追问只在追加后列出各组贡献", () => {
    const a = sample();
    a.signals = ["合并", "动力电池", "储能电池"].map((label, i) => ({
      label,
      delta: [1.828, -0.1, -0.13][i],
      evidence: evidence(label),
    }));
    const q = "宁德时代合并毛利率为何上升，两项电池业务却都下降？";
    expect(lookup(a, q).detail).toContain("确认追加");
    a.breakdown.push({
      label: "其余业务合计",
      mix: -0.901,
      within: 1.969,
      total: 1.068,
      evidence: evidence("其余业务"),
    });
    expect(lookup(a, q).detail).toContain("+1.068");
    expect(lookup(a, "原材料降价是毛利率上升的原因吗？").title).toContain("待核");
  });
});
