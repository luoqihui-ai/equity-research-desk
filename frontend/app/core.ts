export const onlineDemo = process.env.NEXT_PUBLIC_RESEARCH_DEMO === "1";
export type Source = { title: string; location: string; value: string; url?: string | null };
export type Evidence = { title: string; formula: string; detail: string; sources: Source[] };
export type Metric = number | null;
export type Peer = {
  company: string;
  code: string;
  margin: Metric;
  prior_margin: Metric;
  delta: Metric;
  product_margin: Metric;
  product_status: string;
  reason: string;
  evidence: Evidence | null;
  product_evidence: Evidence | null;
};
export type Signal = { label: string; delta: Metric; evidence: Evidence };
export type Analysis = {
  company: string;
  code: string;
  year: number;
  prior_year: number;
  source_count: number;
  trend: {
    year: number;
    profit: Metric;
    margin: Metric;
    profit_evidence: Evidence | null;
    margin_evidence: Evidence | null;
  }[];
  peers: Peer[];
  signals: Signal[];
  breakdown: { label: string; mix: number; within: number; total: number; evidence: Evidence }[];
  can_suggest: boolean;
  warnings: string[];
};
export type TaskKey = "finance" | "industry" | "breakdown";
export type ResultKey = "trend" | "peers" | "breakdown";
export type Task = { key: TaskKey; status: string };
export type Project = {
  id: string;
  question: string;
  as_of: string;
  is_sample: boolean;
  created_at: string;
  status: string;
  suggestion: string;
  tasks: Task[];
  analysis: Analysis | null;
  saved: ResultKey[];
  events: { at: string; text: string }[];
  error?: string | null;
};
export type Preview = {
  id: string;
  headers: string[];
  sample: string[][];
  mapping: Record<string, string>;
  row_count: number;
  fields: { key: string; label: string; required: boolean }[];
};
export type NewProject = {
  question: string;
  as_of: string;
  subject: string;
  import_id: string | null;
  mapping: Record<string, string>;
  confirmed: true;
};
export type Action =
  | "defer"
  | "accept"
  | "save"
  | "unsave"
  | "pause"
  | "resume"
  | "retry"
  | "cancel"
  | "revoke"
  | "note";
export type Perform = (action: Action, value?: string) => Promise<boolean>;
export const statuses: Record<string, string> = {
  pending: "等待执行",
  running: "研究中",
  completed: "已完成",
  paused: "已暂停",
  failed: "失败",
  cancelled: "已取消",
  revoked: "已撤权",
  waiting: "等待中",
};
export const active = (p?: Project | null) => p?.status === "pending" || p?.status === "running";
export const kinds: Record<ResultKey, string> = {
  trend: "盈利趋势",
  peers: "同行毛利率对比",
  breakdown: "毛利率变动拆解",
};
export const sampleQuestion = "分析宁德时代盈利变化，对比三家公司的毛利率。";
export function demo(a: Analysis): Project {
  return {
    id: "",
    is_sample: true,
    question: sampleQuestion,
    as_of: "2026-04-01",
    created_at: "",
    status: "completed",
    tasks: [
      { key: "finance", status: "completed" },
      { key: "industry", status: "completed" },
    ],
    analysis: a,
    suggestion: a.can_suggest ? "pending" : "none",
    events: [],
    saved: [],
  };
}
export function num(v: Metric, digits = 2, signed = false) {
  return v == null || !Number.isFinite(v)
    ? "—"
    : (signed && v > 0 ? "+" : "") +
        v.toLocaleString("zh-CN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function percent(v: Metric) {
  return v == null || !Number.isFinite(v) ? "—" : num(v) + "%";
}
export function shortDate(t: string) {
  return t
    ? new Date(t).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
}
export function getSources(a: Analysis) {
  const evidence = [
    ...a.trend.flatMap((t) => [t.profit_evidence, t.margin_evidence]),
    ...a.peers.flatMap((p) => [p.evidence, p.product_evidence]),
    ...a.signals.map((s) => s.evidence),
    ...a.breakdown.map((b) => b.evidence),
  ];
  const sources = evidence.flatMap((e) => e?.sources ?? []);
  return [
    ...new Map(sources.map((s) => [JSON.stringify([s.title, s.location, s.value, s.url ?? ""]), s])).values(),
  ];
}
export function safeLink(link?: string | null) {
  if (!link) return;
  try {
    const u = new URL(link);
    if (u.protocol === "https:" && !u.username && !u.password) return u.href;
  } catch {
    return;
  }
}
export function nextCollection(items: Project[], p: Project) {
  return [p, ...items.filter((item) => item.id !== p.id)];
}
export function matching(items: Project[], q: string) {
  const needle = q.trim().toLowerCase();
  return items.filter(
    (p) =>
      p.status !== "revoked" &&
      [
        p.question,
        p.analysis?.code,
        p.analysis?.company,
        p.as_of,
        ...(p.analysis?.peers.map((c) => c.company) ?? []),
      ].some((t) => t?.toLowerCase().includes(needle)),
  );
}
export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (onlineDemo) {
    const { demoRequest } = await import("./demo");
    return demoRequest<T>(path, body, signal);
  }
  const multipart = body instanceof FormData;
  const res = await fetch("/api/v1" + path, {
    cache: "no-store",
    credentials: "same-origin",
    signal: signal ?? AbortSignal.timeout(30000),
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: multipart ? {} : { "Content-Type": "application/json" },
          body: multipart ? body : JSON.stringify(body),
        }),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || result === null)
    throw new RequestError(res.status, result?.error?.message || "研究服务暂不可用，请稍后重试。");
  return result as T;
}
export function message(e: unknown) {
  return e instanceof RequestError ? e.message : "连接中断，请检查本机服务后重试。";
}
