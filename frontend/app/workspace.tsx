import { useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  FileSpreadsheet,
  Layers,
  ListChecks,
  Orbit,
  Paperclip,
  Pencil,
  PieChart,
  ShieldCheck,
} from "lucide-react";
import {
  active,
  onlineDemo,
  getSources,
  shortDate,
  statuses,
  type Analysis,
  type Project,
  type Perform,
  type ResultKey,
} from "./core";
import {
  Breakdown,
  PeerChart,
  precise,
  precisePercent as percent,
  profitScale,
  ResultHeader,
  Star,
  SourceList,
  TrendChart,
  Waves,
  type ShowEvidence,
} from "./graphics";

export type View = "overview" | "materials" | "results" | "activity" | "analysis";
export const tabs = [
  ["overview", "任务总览"],
  ["materials", "研究资料"],
  ["results", "研究成果"],
  ["activity", "活动记录"],
] as const;
type Props = {
  p: Project;
  a: Analysis;
  show: ShowEvidence;
  onAction: Perform;
  view: View;
  goto: (v: View, k?: ResultKey) => void;
  edit: () => void;
  focus: ResultKey;
};
const taskNames = { finance: "财务分析", industry: "行业研究", breakdown: "毛利率拆解" };
export function Goal({ p, a, edit, goto }: Props) {
  return (
    <div className="goal">
      <Waves />
      <Star round />
      <div className="relative min-w-0">
        <div className="flex gap-2 items-center">
          <h4>研究目标</h4>
          <button title="基于此问题发起新研究" aria-label="调整研究目标并另存" className="icon" onClick={edit}>
            <Pencil size={14} />
          </button>
        </div>
        <p>{p.question}</p>
        <div className="meta">
          <span>
            <CalendarDays />
            资料截至 {p.as_of}
          </span>
          <button onClick={() => goto("materials")}>
            <Paperclip />
            {a.source_count} 份资料
          </button>
          {p.is_sample && <span className="sample-badge">公开样例</span>}
        </div>
      </div>
    </div>
  );
}
export function Team({ p, a, goto }: Props) {
  const done = p.tasks.filter((t) => t.status === "completed").length;
  return (
    <section className="team">
      <div className="section-head">
        <div className="flex items-center gap-3">
          <h3>AI 投研团队</h3>
          <span className="badge">
            {new Set(p.tasks.map((t) => (t.key === "industry" ? "industry" : "finance"))).size} 个 Agent
          </span>
        </div>
        <div className="flex items-center gap-3 progress">
          <span>
            {done} / {p.tasks.length} 已完成
          </span>
          <div>
            {p.tasks.map((t) => (
              <i key={t.key} className={t.status} />
            ))}
          </div>
        </div>
      </div>
      <div className="team-list">
        {p.tasks.map((t) => {
          const key = t.key;
          const Icon = key === "finance" ? ChartNoAxesColumnIncreasing : key === "industry" ? Layers : PieChart;
          const completed = t.status === "completed";
          const count =
            key === "finance"
              ? a.trend.length + " 期财务数据"
              : key === "industry"
                ? a.peers.length + " 家公司合并口径"
                : "业务占比与组内影响";
          return (
            <button
              className="task"
              key={key}
              onClick={() =>
                completed
                  ? goto("analysis", key === "finance" ? "trend" : key === "industry" ? "peers" : "breakdown")
                  : goto("activity")
              }
            >
              <span>
                <i className={"task-icon " + key}>
                  <Icon size={20} strokeWidth={1.9} />
                </i>
                <strong>{taskNames[key]}</strong>
              </span>
              <span className="task-description">{completed ? count : statuses[t.status]}</span>
              <span className={completed ? "positive" : ""}>
                {completed ? (
                  <span className="done-mark">
                    <Check size={11} strokeWidth={3} />
                  </span>
                ) : (
                  <Clock3 size={15} />
                )}
                {statuses[t.status]}
              </span>
              <ChevronRight size={17} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
export function Cards(props: Props) {
  const { a, p, goto, show, onAction } = props;
  return (
    <div className="result-grid">
      <article className="result-card">
        <ResultHeader
          title={a.trend.some((t) => t.profit != null) ? "归母净利润趋势" : "合并毛利率趋势"}
          k="trend"
          p={p}
          onAction={onAction}
          expand={() => goto("analysis", "trend")}
        />
        <TrendChart a={a} show={show} />
      </article>
      <article className="result-card">
        <ResultHeader
          title="同行毛利率对比"
          k="peers"
          p={p}
          onAction={onAction}
          expand={() => goto("analysis", "peers")}
        />
        <PeerChart a={a} show={show} />
      </article>
    </div>
  );
}
export function DataView({ a, p, focus, goto, show, onAction }: Props) {
  const [product, setProduct] = useState(false);
  const scale = profitScale(a);
  return (
    <div className="data-view">
      <div className="switcher">
        <button onClick={() => goto("analysis", "trend")} aria-pressed={focus === "trend"}>
          财务趋势
        </button>
        <button onClick={() => goto("analysis", "peers")} aria-pressed={focus === "peers"}>
          同行比较
        </button>
        {a.breakdown.length > 0 && (
          <button onClick={() => goto("analysis", "breakdown")} aria-pressed={focus === "breakdown"}>
            变动拆解
          </button>
        )}
      </div>
      <div className="flex items-center flex-wrap gap-2 text-xs muted mb-4">
        <CalendarDays size={15} />
        资料截至 {p.as_of}　·　年度实绩　·　{a.company}
      </div>
      {focus === "breakdown" ? (
        <Breakdown p={p} show={show} onAction={onAction} />
      ) : focus === "trend" ? (
        <section className="result-card detail">
          <ResultHeader title={a.company + " · 财务趋势"} k="trend" p={p} onAction={onAction} />
          <TrendChart a={a} show={show} />
          <div className="tablebox">
            <table>
              <thead>
                <tr>
                  <th>财年</th>
                  <th>归母净利润（{scale.unit}）</th>
                  <th>合并毛利率</th>
                </tr>
              </thead>
              <tbody>
                {a.trend.map((t) => (
                  <tr key={t.year}>
                    <th>{t.year}</th>
                    <td>
                      <button disabled={!t.profit_evidence} onClick={() => show(t.profit_evidence)}>
                        {precise(t.profit == null ? null : t.profit * scale.factor)}
                      </button>
                    </td>
                    <td>
                      <button disabled={!t.margin_evidence} onClick={() => show(t.margin_evidence)}>
                        {percent(t.margin)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>按未舍入的数值计算。点击表中数字可查原始单位、换算方式与重列说明。</p>
        </section>
      ) : (
        <section className="result-card detail">
          <ResultHeader title={a.year + " 年 · 同行毛利率对比"} k="peers" p={p} onAction={onAction} />
          <div className="scope-toggle flex">
            <button aria-pressed={!product} onClick={() => setProduct(false)}>
              合并口径
            </button>
            <button aria-pressed={product} onClick={() => setProduct(true)}>
              动力电池
            </button>
          </div>
          {product ? (
            <>
              <p>产品分类不同，以下仅供逐项核对，暂停可比排名。</p>
              <div className="tablebox">
                <table className="product-table">
                  <thead>
                    <tr>
                      <th>公司</th>
                      <th>毛利率</th>
                      <th>状态</th>
                      <th>可比性说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.peers.map((c) => (
                      <tr key={c.company}>
                        <th>{c.company}</th>
                        <td>
                          <button disabled={!c.product_evidence} onClick={() => show(c.product_evidence)}>
                            {percent(c.product_margin)}
                          </button>
                        </td>
                        <td
                          className={
                            c.product_status === "可用"
                              ? "positive"
                              : c.product_status === "待核"
                                ? "amber"
                                : "muted"
                          }
                        >
                          {c.product_status}
                        </td>
                        <td>{c.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <PeerChart a={a} show={show} />
              <div className="tablebox">
                <table>
                  <thead>
                    <tr>
                      <th>公司</th>
                      <th>{a.prior_year} 年</th>
                      <th>{a.year} 年</th>
                      <th>变化（百分点）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.peers.map((c) => (
                      <tr key={c.company}>
                        <th>{c.company}</th>
                        <td>{percent(c.prior_margin)}</td>
                        <td>
                          <button disabled={!c.evidence} onClick={() => show(c.evidence)}>
                            {percent(c.margin)}
                          </button>
                        </td>
                        <td>{precise(c.delta, 2, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>仅代表已纳入的公司样本，无法推断全行业变化。缺失值以“—”标明，差额可能因展示精度存在尾差。</p>
            </>
          )}
        </section>
      )}
      <button className="subtle link mt-5" onClick={() => goto("overview")}>
        返回任务总览 <ArrowRight size={15} />
      </button>
    </div>
  );
}
export function RuntimeState({ p, onAction }: { p: Project; onAction: Perform }) {
  return (
    <div className="blank">
      {active(p) ? <Orbit size={36} className="animate-spin" /> : <ListChecks size={36} />}
      <h3>{active(p) ? "正在核对研究资料" : statuses[p.status]}</h3>
      <p>{p.error || p.events.at(0)?.text || "等待已提交的财务数据。"}</p>
      {p.tasks.map((t) => (
        <div className="flex gap-5" key={t.key}>
          {taskNames[t.key]} <span className="muted">{statuses[t.status]}</span>
        </div>
      ))}
      {p.status === "failed" && (
        <button className="primary" onClick={() => onAction("retry")}>
          重新执行
        </button>
      )}
      {p.status === "paused" && (
        <button className="primary" onClick={() => onAction("resume")}>
          继续研究
        </button>
      )}
    </div>
  );
}
export function Workspace(props: Props) {
  const { p, a, view, show, onAction, goto } = props;
  return (
    <>
      {a.warnings.length > 0 && (
        <details className="warnings">
          <summary>口径提醒 · {a.warnings.length} 项</summary>
          {a.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </details>
      )}
      {view === "overview" && (
        <>
          <Goal {...props} />
          <Team {...props} />
        </>
      )}
      {(view === "overview" || view === "results") && (
        <>
          <div className="section-head results-heading">
            <h3>研究成果</h3>
            {view === "overview" ? (
              <button className="link" onClick={() => goto("results")}>
                查看全部 <ArrowUpRight size={15} />
              </button>
            ) : (
              <span className="muted text-sm">已保存 {p.saved.length} 项</span>
            )}
          </div>
          {view === "results" && (
            <p className="muted text-sm mb-4">选择书签图标保存成果。点开图表可在证据栏核对原值和计算方式。</p>
          )}
          {a.breakdown.length > 0 && <Breakdown p={p} show={show} onAction={onAction} />}
          <Cards {...props} />
        </>
      )}
      {view === "analysis" && <DataView {...props} />}
      {view === "materials" && (
        <div className="materials">
          <div className="section-head">
            <h3>资料与取数依据</h3>
            <span className="badge">{a.source_count} 份资料</span>
          </div>
          <p className="muted text-sm mb-4">
            截至 {p.as_of}。
            {p.is_sample
              ? "仅展示截至日内的原值与获准摘录，外部链接可查看原页。"
              : "以下为已确认的导入数据及其原始位置。"}
          </p>
          <div className="flex gap-2 items-center text-sm mb-3">
            <ShieldCheck size={17} className="positive" />{" "}
            {onlineDemo ? "来自预置资料 · 不构成投资建议" : "仅供本地分析 · 未发送给模型"}
          </div>
          <SourceList items={getSources(a)} />
        </div>
      )}
      {view === "activity" && (
        <div className="activity">
          <div className="section-head">
            <h3>活动记录</h3>
            <span className="badge">{onlineDemo ? "浏览器体验" : "本地研究"}</span>
          </div>
          {p.events.length ? (
            p.events.map((e, i) => (
              <div className="event" key={i}>
                <CircleCheck size={17} />
                <p>{e.text}</p>
                <small>{shortDate(e.at)}</small>
              </div>
            ))
          ) : (
            <div className="blank">
              <FileSpreadsheet size={29} />
              <strong>这是一份只读样例</strong>
              <p>在个人空间发起研究后，任务进度和确认记录会保存在这里。</p>
            </div>
          )}
          {p.suggestion === "deferred" && (
            <button className="primary mt-5" onClick={() => onAction("accept")}>
              重新打开并确认追加拆解
            </button>
          )}
        </div>
      )}
      {view === "results" && (
        <button className="mt-5 link" onClick={() => goto("materials")}>
          <BookOpen size={16} /> 核对研究资料
        </button>
      )}
    </>
  );
}
