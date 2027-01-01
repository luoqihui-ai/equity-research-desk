import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestError, type Analysis, type Preview, type Project } from "./core";
import { demoRequest } from "./demo";

const settings = {
  question: "检查年度盈利变化",
  subject: "",
  as_of: "2026-04-01",
  import_id: null,
  mapping: {},
  confirmed: true,
};
const create = (input = {}) => demoRequest<Project>("/projects", { ...settings, ...input });
const act = (p: Project, action: string, value?: string, confirmed = false) =>
  demoRequest<Project>(`/projects/${p.id}/actions`, { action, value, confirmed });
const detail = (p: Project) => demoRequest<Project>("/projects/" + p.id);
const list = () => demoRequest<Project[]>("/projects");
const store = new Map<string, string>();
const offline = vi.fn(() => {
  throw new Error("体验数据不得访问网络");
});

beforeEach(() => {
  store.clear();
  vi.stubGlobal("fetch", offline);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(offline).not.toHaveBeenCalled();
});

describe("浏览器样例工作区", () => {
  it("不登录、不接触其他存储，展开只读样例不会改变之后的项目", async () => {
    expect(await demoRequest("/session", {})).toEqual({ authenticated: true });
    expect(await demoRequest("/session")).toEqual({ authenticated: true });
    const a = await demoRequest<Analysis>("/sample?detail=true");
    expect(a.breakdown.length).toBe(3);
    a.breakdown.length = 0;
    expect((await demoRequest<Analysis>("/sample?detail=true")).breakdown.length).toBe(3);
    expect((await demoRequest<Analysis>("/sample")).breakdown).toEqual([]);
    expect(await list()).toEqual([]);
    expect(store.size).toBe(0);
    store.set("research-project", "untouched");
    const p = await create();
    expect(p.status).toBe("completed");
    expect(p.analysis?.breakdown).toEqual([]);
    expect(store.get("research-project")).toBe("untouched");
    expect([...store.values()].join("")).not.toContain("profit_evidence");
    expect(await detail(p)).toEqual(p);
  });

  it("按披露日取可见的历史结果，对不存在的日期、资料和未确认请求不建项目", async () => {
    await expect(create({ confirmed: false })).rejects.toMatchObject({ status: 409 });
    for (const input of [
      { as_of: "2026-02-29" },
      { as_of: "2024-03-14" },
      { question: " " },
      { subject: "不存在" },
      { subject: "比亚迪", as_of: "2026-03-27" },
      { mapping: { year: "年度" } },
      { import_id: "other" },
    ])
      await expect(create(input)).rejects.toMatchObject({ status: 422 });
    expect(await list()).toEqual([]);
    const historical = await create({ as_of: "2025-03-14" });
    expect(historical.analysis?.year).toBe(2024);
    expect(historical.analysis?.trend.some((row) => row.year > 2024)).toBe(false);
    await expect(act(historical, "accept")).rejects.toMatchObject({ status: 409 });
    const early = await create({ as_of: "2026-03-27" });
    expect(early.analysis?.peers.length).toBeLessThan(3);
    expect((await create({ as_of: "2026-03-28" })).analysis?.peers.length).toBe(3);
    expect((await create({ subject: "002594" })).analysis?.company).toBe("比亚迪");
    expect((await create({ subject: "亿纬锂能" })).analysis?.company).toBe("亿纬锂能");
  });

  it("暂缓、确认、成果收藏和笔记均能重开，重复点击不重复追加", async () => {
    const p = await create();
    expect(p.suggestion).toBe("pending");
    expect(p.tasks).toHaveLength(2);
    await expect(act(p, "save", "breakdown")).rejects.toMatchObject({ status: 409 });
    await expect(act(p, "note", "   ")).rejects.toMatchObject({ status: 422 });
    expect((await act(p, "defer")).suggestion).toBe("deferred");
    expect((await detail(p)).analysis?.breakdown).toEqual([]);
    await act(p, "accept");
    const accepted = await act(p, "accept");
    expect(accepted.suggestion).toBe("accepted");
    expect(accepted.tasks).toHaveLength(3);
    expect(accepted.analysis?.breakdown).toHaveLength(3);
    expect(accepted.events.filter((e) => e.text.includes("确认追加"))).toHaveLength(1);
    await expect(act(p, "defer")).rejects.toMatchObject({ status: 409 });
    for (const result of ["trend", "trend", "breakdown", "peers"]) await act(p, "save", result);
    expect((await act(p, "unsave", "trend")).saved).toEqual(["breakdown", "peers"]);
    await act(p, "note", "再核对一次");
    vi.resetModules();
    const { demoRequest: reopen } = await import("./demo");
    const [restored] = await reopen<Project[]>("/projects");
    expect(restored.events[0].text).toBe("笔记 · 再核对一次");
    expect(restored.saved).toEqual(["breakdown", "peers"]);
    expect(restored.analysis?.breakdown).toHaveLength(3);
  });

  it("仅预览固定样表，拒绝表单、附加文件和映射改动", async () => {
    for (const input of [new FormData(), { example: false }, { example: true, file: "data" }])
      await expect(demoRequest("/imports", input)).rejects.toMatchObject({ status: 422 });
    const preview = await demoRequest<Preview>("/imports", { example: true });
    expect(preview.id).toBe("example");
    expect(preview.row_count).toBe(7);
    const config = { import_id: preview.id, mapping: preview.mapping };
    await expect(create({ import_id: preview.id })).rejects.toMatchObject({ status: 422 });
    const row = await create(config);
    expect(row.analysis?.company).toBe("甲公司（虚构）");
    expect(row.is_sample).toBe(false);
    preview.mapping.company = "年度";
    await expect(create(config)).rejects.toMatchObject({ status: 422 });
    expect((await list()).length).toBe(1);
  });

  it.each([false, true])("逐项目撤权不影响同源副本，已撤权项目不会复活，使用样表 %s", async (example) => {
    const config = example
      ? {
          import_id: "example",
          mapping: (await demoRequest<Preview>("/imports", { example: true })).mapping,
        }
      : {};
    const first = await create({ ...config, question: "仅此项目" });
    const second = await create(config);
    await act(first, "note", "暂存笔记");
    await act(first, "save", "trend");
    await expect(act(first, "revoke")).rejects.toMatchObject({ status: 409 });
    await act(first, "revoke", undefined, true);
    await expect(act(first, "note", "不能恢复")).rejects.toMatchObject({ status: 409 });
    const fresh = await create(config);
    await act(first, "revoke", undefined, true);
    expect(await detail(first)).toMatchObject({ status: "revoked", tasks: [], saved: [], analysis: null });
    expect([...store.values()].join("")).not.toMatch(/仅此项目|暂存笔记/);
    expect(await detail(second)).toEqual(second);
    expect(await detail(fresh)).toEqual(fresh);
  });

  it("中断不写入，存储异常给出提示，保留原始记录", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(demoRequest("/projects", settings, ctrl.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(store.size).toBe(0);
    const row = await create();
    localStorage.setItem = () => {
      throw new Error("quota");
    };
    await expect(act(row, "note", "不能写入")).rejects.toMatchObject({ status: 507 });
    expect(await detail(row)).toEqual(row);
    const [key] = store.keys();
    store.set(key, "{");
    await expect(create()).rejects.toBeInstanceOf(RequestError);
    expect(store.get(key)).toBe("{");
    await expect(demoRequest("/login", {})).rejects.toMatchObject({ status: 404 });
  });
});
