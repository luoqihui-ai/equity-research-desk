import { useId } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Check,
  ChevronRight,
  CircleCheck,
  Download,
  ExternalLink,
  Sigma,
  X,
} from "lucide-react";
import {
  type Analysis,
  type Evidence,
  type ResultKey,
  type Source,
  type Project,
  type Perform,
  num,
  safeLink,
} from "./core";

export function Logo() {
  return (
    <svg viewBox="0 0 48 40" width="38" aria-hidden>
      <defs>
        <linearGradient id="logoA" x2=".9" y2=".6">
          <stop stopColor="#85e7ff" />
          <stop offset="1" stopColor="#0082ff" />
        </linearGradient>
        <linearGradient id="logoB" x1="1" x2=".1" y1="0" y2="1">
          <stop stopColor="#77bfff" />
          <stop offset=".47" stopColor="#365eff" />
          <stop offset="1" stopColor="#1766bd" />
        </linearGradient>
      </defs>
      <path fill="#1454bf" d="M23 4 27 36 21 36 18 16Z" />
      <path fill="url(#logoA)" d="M1 35 6 17 24 4 21 21Z" />
      <path fill="url(#logoB)" d="M21 21 46 4 41 22 21 36Z" />
    </svg>
  );
}
export function Star({ round = false }: { round?: boolean }) {
  const id = "gem" + useId().replaceAll(":", "");
  return (
    <svg viewBox="0 0 80 80" className={round ? "orbit" : "gem"} aria-hidden>
      <defs>
        <linearGradient id={id} x1=".1" x2=".9" y1="0" y2="1">
          <stop stopColor="#caf6ff" />
          <stop offset=".29" stopColor="#5997ff" />
          <stop offset=".59" stopColor="#2145bc" />
          <stop offset="1" stopColor="#72caff" />
        </linearGradient>
        <linearGradient id={id + "b"} x2=".8" y2="1">
          <stop stopColor="#2b68ff" />
          <stop offset=".5" stopColor="#92caff" />
          <stop offset=".87" stopColor="#3567e2" />
        </linearGradient>
      </defs>
      {round ? (
        <g transform="rotate(-9 40 40)" stroke={"url(#" + id + ")"} fill="none">
          <ellipse cx="40" cy="40" rx="31" ry="13" transform="rotate(43 40 40)" strokeWidth="4" opacity=".62" />
          <ellipse cx="40" cy="40" rx="34" ry="18" strokeWidth="6" />
          <ellipse cx="40" cy="40" rx="18" ry="34" strokeWidth="6" />
          <path d="M6 39 Q28 62 73 35" stroke={"url(#" + id + "b)"} strokeWidth="4" />
          <path d="M41 6 Q54 9 58 42" strokeWidth="2" />
        </g>
      ) : (
        <g strokeLinejoin="round" strokeWidth=".65" stroke="#85abff">
          <path
            fill={"url(#" + id + ")"}
            d="M5 35 22 27 36 6 44 5 55 25 75 37 72 45 54 54 42 74 34 73 24 55 6 44Z"
          />
          <path fill="#2543a8" d="M6 35 33 39 44 5 50 35 74 38 46 43 35 73 31 45Z" />
          <path fill={"url(#" + id + "b)"} d="M5 35 Q26 48 74 38 L52 49 Q31 53 6 44Z" />
          <path
            fill={"url(#" + id + ")"}
            d="M44 5 Q43 22 34 38 L14 36 Q31 31 44 5ZM35 73 52 49 73 43 54 54 42 74Z"
          />
        </g>
      )}
    </svg>
  );
}
export function Waves() {
  return (
    <svg aria-hidden viewBox="0 0 380 110" preserveAspectRatio="none" className="waves">
      <defs>
        <linearGradient id="wave">
          <stop stopColor="#5088fa" stopOpacity="0" />
          <stop offset=".56" stopColor="#4c8cff" />
          <stop offset="1" stopColor="#3872e8" stopOpacity=".5" />
        </linearGradient>
      </defs>
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          fill="none"
          stroke="url(#wave)"
          strokeWidth=".95"
          opacity={0.72 - i * 0.025}
          d={
            "M-5 " +
            (79 + i * 2) +
            " C75 " +
            (132 - i * 1.6) +
            " 94 " +
            (27 + i * 5) +
            " 154 " +
            (66 + i * 1.4) +
            " S248 " +
            (-24 + i * 8) +
            " 344 " +
            (26 + i * 2) +
            " T411 32"
          }
        />
      ))}
      {[
        [74, 78],
        [135, 57],
        [173, 72],
        [214, 55],
        [261, 24],
        [307, 14],
        [356, 31],
        [288, 65],
      ].map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="5.4" fill="#5788ff" opacity=".13" />
          <circle cx={x} cy={y} r="2.6" fill="#a6d8ff" stroke="#639bff" />
        </g>
      ))}
    </svg>
  );
}
export type ShowEvidence = (e: Evidence | null) => void;
export function SourceList({ items }: { items: Source[] }) {
  return (
    <div className="source-list">
      {items.map((s, i) => (
        <div className="source" key={i}>
          <div className="flex items-center gap-2">
            <BookOpen size={15} />
            <strong>{s.title}</strong>
          </div>
          <p>{s.location}</p>
          <div className="source-value">{s.value}</div>
          {safeLink(s.url) && (
            <a
              className="inline-flex items-center gap-1"
              href={safeLink(s.url)}
              target="_blank"
              rel="noreferrer"
            >
              查看原文 <ExternalLink size={13} />
            </a>
          )}
        </div>
      ))}
    </div>
  );
}
export function EvidenceView({ e, dismiss }: { e: Evidence; dismiss: () => void }) {
  return (
    <div className="evidence">
      <div className="flex items-center justify-between">
        <div className="eyebrow">指标依据</div>
        <button aria-label="关闭当前依据" className="icon" onClick={dismiss}>
          <X size={16} />
        </button>
      </div>
      <h3>{e.title}</h3>
      <p>{e.detail}</p>
      <div className="formula">
        <Sigma size={16} className="shrink-0" />
        {e.formula}
      </div>
      <h4>原始资料 · {e.sources.length}</h4>
      <SourceList items={e.sources} />
    </div>
  );
}
export function profitScale(a: Analysis) {
  const peak = Math.max(0, ...a.trend.map((t) => Math.abs(t.profit ?? 0)));
  if (peak === 0 || peak >= 1) return { unit: "亿元", factor: 1 };
  if (peak >= 0.0001) return { unit: "万元", factor: 10000 };
  return { unit: "元", factor: 100000000 };
}
export function precise(v: number | null, digits = 2, signed = false) {
  const places = v ? Math.max(digits, 1 - Math.floor(Math.log10(Math.abs(v)))) : digits;
  return num(v, Math.min(places, 14), signed);
}
export function precisePercent(v: number | null) {
  return v == null || !Number.isFinite(v) ? "—" : precise(v) + "%";
}
export function Signals({ a, show }: { a: Analysis; show: ShowEvidence }) {
  const max = Math.max(...a.signals.map((s) => Math.abs(s.delta ?? 0)), 0.01);
  const min = Math.abs(Math.min(0, ...a.signals.map((s) => s.delta ?? 0)));
  const zero = min === 0 ? 0 : Math.min(80, Math.max(19, (min / (min + max)) * 100));
  const scale = Math.min(
    min ? zero / min : Infinity,
    (100 - zero) / Math.max(...a.signals.map((s) => s.delta ?? 0), 0.001),
  );
  return (
    <div className="signal-chart">
      <div className="flex items-center justify-between">
        <h4>毛利率同比变化</h4>
        <small>单位 · 百分点</small>
      </div>
      {a.signals.map((s) => (
        <button key={s.label} onClick={() => show(s.evidence)} className="signal">
          <span>{s.label.replace("系统", "").replace("合并毛利率", "合并")}</span>
          <span className="rail">
            <i style={{ left: zero + "%" }} />
            {s.delta != null && (
              <b
                className={s.delta < 0 ? "negative" : ""}
                style={{
                  left: zero + Math.min(0, s.delta) * scale + "%",
                  width: Math.abs(s.delta) * scale + "%",
                }}
              />
            )}
          </span>
          <strong>{precise(s.delta, 2, true)}</strong>
        </button>
      ))}
    </div>
  );
}
export function ResultHeader({
  title,
  k,
  p,
  onAction,
  expand,
}: {
  title: string;
  k: ResultKey;
  p: Project;
  onAction: Perform;
  expand?: () => void;
}) {
  const saved = p.saved.includes(k);
  return (
    <div className="result-head">
      <h4>{title}</h4>
      <div className="flex items-center gap-1">
        <button
          className={"icon " + (saved ? "selected" : "")}
          aria-label={(saved ? "取消保存" : "保存") + title}
          title={saved ? "取消保存" : "保存到成果库"}
          onClick={() => onAction(saved ? "unsave" : "save", k)}
        >
          {saved ? <Check size={17} /> : <Bookmark size={16} />}
        </button>
        {expand && (
          <button title="查看分析表" aria-label={"查看" + title + "明细"} className="icon" onClick={expand}>
            <ArrowUpRight size={19} />
          </button>
        )}
      </div>
    </div>
  );
}
export function TrendChart({ a, show }: { a: Analysis; show: ShowEvidence }) {
  const profit = a.trend.some((t) => t.profit != null);
  const scale = profit ? profitScale(a) : { unit: "%", factor: 1 };
  const data = a.trend
    .slice(-5)
    .map((t) => ({
      year: t.year,
      v: profit ? (t.profit == null ? null : t.profit * scale.factor) : t.margin,
      e: profit ? t.profit_evidence : t.margin_evidence,
    }));
  const vs = data.map((t) => t.v ?? 0);
  const lo = Math.min(...vs, 0),
    hi = Math.max(...vs, 0),
    range = hi - lo || 1;
  const factor = 10 ** (Math.floor(Math.log10(range)) - 1);
  const step = Math.ceil(range / 8 / factor) * factor * 2;
  const bottom = Math.floor(lo / step) * step;
  const max = Math.max(Math.ceil(hi / step) * step, bottom + 4 * step);
  const height = max - bottom;
  return (
    <div className="profit-chart">
      <small>
        {scale.unit} · 合并口径{a.trend.length > 5 && " · 近 5 期"}
      </small>
      <div className="plot">
        {Array.from({ length: 5 }, (_, i) => (
          <div className="gridline" key={i} style={{ bottom: i * 25 + "%" }}>
            <span>{(bottom + (i * height) / 4).toLocaleString("zh-CN", { maximumSignificantDigits: 3 })}</span>
          </div>
        ))}
        {data.map((t) => (
          <button
            key={t.year}
            title={t.year + " · " + precise(t.v) + scale.unit}
            disabled={!t.e}
            className="column"
            onClick={() => show(t.e)}
          >
            <div
              className={"bar " + ((t.v ?? 0) < 0 ? "down" : "")}
              style={{
                height: (Math.abs(t.v ?? 0) / height) * 100 + "%",
                bottom: ((Math.min(0, t.v ?? 0) - bottom) / height) * 100 + "%",
              }}
            >
              <b className={Math.abs(t.v ?? 0) / height < 0.28 ? "outside" : ""}>{precise(t.v, 1)}</b>
            </div>
            <span>{t.year}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
export function PeerChart({ a, show }: { a: Analysis; show: ShowEvidence }) {
  const peers = [...a.peers]
    .filter((p) => p.margin != null)
    .sort((p, q) => Number(q.margin) - Number(p.margin));
  const shown = peers.slice(0, 4);
  const subject = peers.find((p) => (a.code ? p.code === a.code : p.company === a.company));
  if (subject && !shown.includes(subject)) shown[3] = subject;
  const values = shown.map((p) => p.margin ?? 0);
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values);
  const range = high - low || 1;
  const labelWidth = Math.max(4.3, ...values.map((v) => precisePercent(v).length * 0.65));
  return (
    <div className="peer-chart">
      <small>
        {a.year} 年 · 合并口径
        {shown.length < a.peers.length && " · 展示 " + shown.length + " / " + a.peers.length + " 家"}
      </small>
      {shown.map((p, i) => (
        <button
          key={i}
          title={p.company + " · " + precisePercent(p.margin)}
          onClick={() => show(p.evidence)}
          style={labelWidth > 4.3 ? { gridTemplateColumns: "4.3em 1fr " + labelWidth + "em" } : undefined}
        >
          <span>{p.company}</span>
          <div style={{ position: "relative" }}>
            {low < 0 && (
              <span
                aria-hidden
                style={{
                  position: "absolute",
                  top: -3,
                  bottom: -3,
                  left: (-low * 100) / range + "%",
                  width: 1,
                  background: "#8094b0",
                }}
              />
            )}
            <i
              className={"peer-bar peer-" + i}
              style={{
                marginLeft: ((Math.min(0, values[i]) - low) * 100) / range + "%",
                width: (Math.abs(values[i]) * 100) / range + "%",
                ...(values[i] < 0 ? { background: "var(--salmon)" } : {}),
              }}
            />
          </div>
          <b>{precisePercent(p.margin)}</b>
        </button>
      ))}
      {!peers.length && <p>缺少可比较的营业收入或成本</p>}
    </div>
  );
}
export function Breakdown({ p, show, onAction }: { p: Project; show: ShowEvidence; onAction: Perform }) {
  const a = p.analysis;
  if (!a?.breakdown.length) return null;
  return (
    <section className="result-card detail">
      <ResultHeader title="毛利率变动拆解" k="breakdown" p={p} onAction={onAction} />
      <p>单位 · 百分点　先变收入占比，再变组内毛利率</p>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>业务分组</th>
              <th>占比影响</th>
              <th>组内影响</th>
              <th>合计</th>
            </tr>
          </thead>
          <tbody>
            {a.breakdown.map((b) => (
              <tr key={b.label}>
                <th>
                  <button onClick={() => show(b.evidence)}>
                    {b.label}
                    <ChevronRight size={13} />
                  </button>
                </th>
                {[b.mix, b.within, b.total].map((v, i) => (
                  <td key={i}>
                    <button className={v > 0 ? "positive" : "fall"} onClick={() => show(b.evidence)}>
                      {precise(v, 3, true)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th>合并变动</th>
              <td colSpan={3}>{precise(a.signals[0]?.delta, 3, true)} 个百分点</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        其余业务由合并总额扣减两组电池业务得出。贡献值按原始精度汇总，展示值有舍入差异。仅凭这项拆解无法确定提价或降本原因。
      </p>
    </section>
  );
}
export function StatusIcon({ done }: { done: boolean }) {
  return done ? <CircleCheck size={16} fill="currentColor" stroke="#071a1b" /> : <Download size={16} />;
}
