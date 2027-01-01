import { RequestError, kinds, type Analysis, type Project, type ResultKey } from "./core";
import data from "./demo-data.json";

const storageKey = "equity-research.pages.projects.v1";
type Fields = Record<string, unknown>;
type Snapshot = { from: string; analysis: Analysis };
type Entry = Pick<
  Project,
  "id" | "question" | "as_of" | "is_sample" | "created_at" | "status" | "suggestion" | "saved" | "events"
> & { company: string };

function fields(value: unknown): value is Fields {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
function resultKey(value: unknown): value is ResultKey {
  return value === "trend" || value === "peers" || value === "breakdown";
}
function day(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function snapshot(sample: boolean, subject: string, asOf: string): Analysis {
  const series: Snapshot[][] = Object.values(sample ? data.public : data.example);
  const company = subject.trim() || (sample ? "宁德时代" : "甲公司（虚构）");
  const history = series.find(
    ([{ analysis: a }]) =>
      a.company === company || (a.code && [a.code, a.code.split(".")[0]].includes(company.toUpperCase())),
  );
  if (!history)
    throw new RequestError(422, "请选择预置公司：" + series.map(([s]) => s.analysis.company).join("、") + "。");
  const available = history.findLast((s) => s.from <= asOf);
  if (!available)
    throw new RequestError(422, "截至该日尚无该公司的披露数据，最早可选 " + history[0].from + "。");
  return available.analysis;
}

// The browser keeps only the user's decisions, never a second copy of the financial data.
function validEntry(item: unknown): item is Entry {
  return (
    fields(item) &&
    typeof item.id === "string" &&
    typeof item.question === "string" &&
    typeof item.is_sample === "boolean" &&
    typeof item.company === "string" &&
    day(item.as_of) &&
    typeof item.created_at === "string" &&
    (item.status === "completed" || item.status === "revoked") &&
    typeof item.suggestion === "string" &&
    ["pending", "deferred", "accepted", "none"].includes(item.suggestion) &&
    Array.isArray(item.saved) &&
    item.saved.every(resultKey) &&
    Array.isArray(item.events) &&
    item.events.every(
      (event) => fields(event) && typeof event.text === "string" && typeof event.at === "string",
    )
  );
}
function read(): Entry[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (Array.isArray(rows) && rows.every(validEntry)) return rows;
  } catch {
    // Preserve inaccessible or damaged data instead of replacing it with an empty workspace.
  }
  throw new RequestError(503, "无法读取体验项目，请检查浏览器是否允许此网站使用本地存储。");
}
function write(rows: Entry[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(rows));
  } catch {
    throw new RequestError(507, "未能保存本次操作，请允许浏览器使用本地存储并检查剩余空间。");
  }
}
function present({ company, ...row }: Entry): Project {
  if (row.status === "revoked") return { ...row, analysis: null, tasks: [] };
  const analysis = snapshot(row.is_sample, company, row.as_of);
  const accepted = row.suggestion === "accepted";
  const tasks: Project["tasks"] = [
    { key: "finance", status: "completed" },
    { key: "industry", status: "completed" },
  ];
  if (accepted) tasks.push({ key: "breakdown", status: "completed" });
  return { ...row, tasks, analysis: accepted ? analysis : { ...analysis, breakdown: [] } };
}
function create(input: Fields): Entry {
  if (input.confirmed !== true) throw new RequestError(409, "请先确认资料用途、字段与口径。");
  if (typeof input.question !== "string" || !input.question.trim() || input.question.trim().length > 500)
    throw new RequestError(422, "请填写 500 字以内的研究目标。");
  if (!day(input.as_of)) throw new RequestError(422, "请选择有效的资料截至日期。");
  if (input.import_id !== null && input.import_id !== "example")
    throw new RequestError(422, "在线体验仅支持公开样例和预置样表。");
  const sample = input.import_id === null;
  const expected = sample ? {} : data.preview.mapping;
  const mapping = input.mapping;
  if (
    !fields(mapping) ||
    Object.keys(mapping).length !== Object.keys(expected).length ||
    Object.entries(expected).some(([key, label]) => mapping[key] !== label)
  )
    throw new RequestError(422, "字段映射与预置资料不一致，请重新选择资料并核对。");
  const subject = input.subject ?? "";
  if (typeof subject !== "string") throw new RequestError(422, "请选择核心公司。");
  const a = snapshot(sample, subject, input.as_of);
  const at = new Date().toISOString();
  return {
    id: crypto.randomUUID().replaceAll("-", ""),
    question: input.question.trim(),
    as_of: input.as_of,
    company: a.company,
    is_sample: sample,
    created_at: at,
    status: "completed",
    suggestion: a.can_suggest ? "pending" : "none",
    saved: [],
    events: [{ at, text: "已确认资料和口径，载入预置财务趋势与同行对比" }],
  };
}
function apply(row: Entry, { action, value, confirmed }: Fields) {
  const event = (text: string) => row.events.unshift({ at: new Date().toISOString(), text });
  if (action === "revoke") {
    if (confirmed !== true) throw new RequestError(409, "请先确认撤销资料权限。");
    if (row.status === "revoked") return;
    row.status = "revoked";
    row.company = "";
    row.question = "已撤销资料权限";
    row.suggestion = "none";
    row.saved = [];
    row.events = [];
    event("资料权限已撤销，关联成果已停止展示");
    return;
  }
  if (row.status === "revoked") throw new RequestError(409, "资料权限已撤销。");
  if (action === "note") {
    if (typeof value !== "string" || !value.trim() || value.trim().length > 1000)
      throw new RequestError(422, "请填写 1000 字以内的笔记。");
    event("笔记 · " + value.trim());
  } else if (action === "save" || action === "unsave") {
    if (!resultKey(value) || !present(row).analysis?.[value].length)
      throw new RequestError(409, "该成果尚不可用。");
    if (row.saved.includes(value) === (action === "save")) return;
    row.saved = action === "save" ? [...row.saved, value] : row.saved.filter((key) => key !== value);
    event((action === "save" ? "已保存" : "已取消保存") + kinds[value]);
  } else if (action === "defer" || action === "accept") {
    const next = action === "defer" ? "deferred" : "accepted";
    if (row.suggestion === next) return;
    if (!["pending", "deferred"].includes(row.suggestion)) throw new RequestError(409, "没有可追加的建议。");
    row.suggestion = next;
    event(action === "defer" ? "已暂缓毛利率拆解" : "已确认追加毛利率拆解，载入预置拆解结果");
  } else {
    throw new RequestError(409, "体验项目直接载入预置结果，没有进行中的任务。");
  }
}
function route(path: string, body: unknown) {
  if (path === "/session" && (body === undefined || (fields(body) && !Object.keys(body).length)))
    return { authenticated: true };
  if (body === undefined && ["/sample", "/sample?detail=false", "/sample?detail=true"].includes(path)) {
    const a = snapshot(true, "", "2026-04-01");
    return path === "/sample?detail=true" ? a : { ...a, breakdown: [] };
  }
  if (path === "/imports") {
    if (fields(body) && body.example === true && Object.keys(body).length === 1) return data.preview;
    throw new RequestError(422, "在线体验仅支持预置样表，不接收个人文件。");
  }
  if (path === "/projects") {
    const rows = read();
    if (body === undefined) return rows.map(present);
    if (!fields(body)) throw new RequestError(422, "请核对研究设置。");
    const row = create(body);
    write([row, ...rows]);
    return present(row);
  }
  const match = /^\/projects\/([a-f0-9]{32})(\/actions)?$/.exec(path);
  if (match) {
    const rows = read();
    const row = rows.find((entry) => entry.id === match[1]);
    if (row && !match[2] && body === undefined) return present(row);
    if (row && match[2] && fields(body)) {
      apply(row, body);
      write(rows);
      return present(row);
    }
  }
  throw new RequestError(404, "找不到该研究或操作。");
}

export async function demoRequest<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const run = () => {
    signal?.throwIfAborted();
    return structuredClone(route(path, body)) as T;
  };
  // A second tab must not overwrite a note or restore an already revoked record.
  if (body !== undefined && path.startsWith("/projects") && globalThis.navigator?.locks)
    return navigator.locks.request(storageKey, { signal }, async () => run());
  return run();
}
