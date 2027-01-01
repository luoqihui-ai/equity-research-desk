import { useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronsRight,
  Circle,
  ClipboardList,
  FileText,
  HelpCircle,
  MessageSquareText,
  NotebookPen,
  Paperclip,
  RotateCcw,
  X,
} from "lucide-react";
import { type Project, type Evidence, type Perform, type Analysis, active } from "./core";
import {
  EvidenceView,
  Star,
  Signals,
  type ShowEvidence,
  profitScale,
  precise,
  precisePercent as percent,
} from "./graphics";
export type Panel = "suggest" | "evidence" | "note";
type Props = {
  p: Project;
  a: Analysis;
  onAction: Perform;
  show: ShowEvidence;
  evidence: Evidence | null;
  panel: Panel;
  choose: (k: Panel) => void;
  hide: () => void;
  openAnalysis: () => void;
  attach: () => void;
  busy: boolean;
};
import { lookup } from "./lookup";
export function Lead({
  p,
  a,
  onAction,
  show,
  evidence,
  panel,
  choose,
  hide,
  openAnalysis,
  attach,
  busy,
}: Props) {
  const [text, setText] = useState("");
  const [question, setQuestion] = useState<{ text: string; e: Evidence } | null>(null);
  const query = question?.e === evidence ? question?.text : "";
  const scale = profitScale(a);
  const accepted = p.suggestion === "accepted",
    deferred = p.suggestion === "deferred",
    pending = p.suggestion === "pending";
  const notes = p.events.filter((e) => e.text.startsWith("笔记 · "));
  const t = a.trend.at(-1);
  const recent = p.id
    ? p.events.slice(0, 2).map((e) => e.text)
    : ["财务分析已提交盈利趋势图", "行业研究已提交同行对比表"];
  function submit() {
    const q = text.trim();
    if (!q) return;
    if (panel === "note") {
      void onAction("note", q).then((ok) => {
        if (ok) setText("");
      });
    } else {
      const result = lookup(a, q);
      show(result);
      setQuestion({ text: q, e: result });
      setText("");
    }
  }
  return (
    <>
      <div className="lead-title">
        <Star />
        <h2>投研主管</h2>
        <span className="badge">主 Agent</span>
        <button className="icon ml-auto" onClick={hide} aria-label="收起投研主管">
          <ChevronsRight size={20} />
        </button>
      </div>
      <div className="tabs lead-tabs">
        {(
          [
            ["suggest", "主动建议"],
            ["evidence", "证据"],
            ["note", "笔记"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={panel === key}
            onClick={() => {
              setQuestion(null);
              choose(key);
            }}
          >
            {label}
            {key === "suggest" && pending && <span className="count">1</span>}
          </button>
        ))}
      </div>
      <div className="lead-scroll" key={panel + "-" + (evidence?.title ?? "") + "-" + p.suggestion}>
        {panel === "evidence" ? (
          <>
            {query && (
              <div className="query-line">
                <MessageSquareText size={16} />
                {query}
              </div>
            )}
            {evidence ? (
              <EvidenceView
                e={evidence}
                dismiss={() => {
                  setQuestion(null);
                  show(null);
                }}
              />
            ) : (
              <>
                <h4>数据依据</h4>
                <p>选择图表中的数值查看原表、单位和计算过程。</p>
                {[...a.trend].reverse().map((m) => (
                  <div key={m.year} className="quick-evidence">
                    <button disabled={!m.margin_evidence} onClick={() => show(m.margin_evidence)}>
                      {m.year} 年毛利率 <span>{percent(m.margin)}</span>
                    </button>
                    <button disabled={!m.profit_evidence} onClick={() => show(m.profit_evidence)}>
                      归母净利润{" "}
                      <span>
                        {precise(m.profit == null ? null : m.profit * scale.factor)} {scale.unit}
                      </span>
                    </button>
                  </div>
                ))}
              </>
            )}
          </>
        ) : panel === "note" ? (
          <>
            <h4>个人研究笔记</h4>
            <p>{p.id ? "笔记仅在当前研究内可见。" : "在个人空间发起研究后即可保存笔记。"}</p>
            {notes.length ? (
              notes.map((n, i) => (
                <article key={i} className="note">
                  <small>{new Date(n.at).toLocaleString("zh-CN")}</small>
                  <p>{n.text.slice(5)}</p>
                </article>
              ))
            ) : (
              <div className="empty-note">
                <NotebookPen size={25} />
                还没有笔记
              </div>
            )}
          </>
        ) : (
          <>
            {pending || deferred || accepted ? (
              <>
                <div
                  className={
                    "eyebrow flex items-center gap-2 " + (pending ? "amber" : accepted ? "positive" : "muted")
                  }
                >
                  {accepted ? <CheckCircle2 size={15} /> : <Circle size={14} strokeWidth={2.5} />}
                  {pending ? "待你确认" : deferred ? "已暂缓" : "已确认追加"}
                </div>
                <h3>
                  {pending
                    ? "是否追加毛利率拆解？"
                    : deferred
                      ? "毛利率拆解已暂缓"
                      : a.breakdown.length
                        ? "毛利率拆解已就绪"
                        : "毛利率拆解 · " + (active(p) ? "正在计算" : "待处理")}
                </h3>
                <p>
                  {a.signals[0]?.delta != null && a.signals[0].delta > 0
                    ? "合并毛利率上升，但动力和储能两项业务的毛利率均下降。"
                    : "合并毛利率与两项电池业务的毛利率变动方向不同。"}
                </p>
                <Signals a={a} show={show} />
                <button className="link evidence-link" onClick={() => show(a.signals[0]?.evidence ?? null)}>
                  <FileText size={16} />
                  {a.year} 年{p.is_sample ? "报" : "度数据"} · 核对原表 <ArrowUpRight size={14} />
                </button>
                {accepted && a.breakdown.length ? (
                  <>
                    <p>
                      其余业务组内影响为 {precise(a.breakdown.at(-1)?.within ?? null, 3, true)}{" "}
                      个百分点。归因还需核对业务构成和成本。
                    </p>
                    <button className="primary w-full" onClick={openAnalysis}>
                      查看拆解明细 <ArrowUpRight size={16} />
                    </button>
                  </>
                ) : !accepted ? (
                  <>
                    <p className="reason">
                      {deferred
                        ? "不会自动追加。需要时可在这里重新发起。"
                        : "建议由财务分析 Agent 核对业务占比与组内毛利率变化。"}
                    </p>
                    <div className="decision">
                      <button className="primary" disabled={busy} onClick={() => onAction("accept")}>
                        {deferred && <RotateCcw size={15} />}
                        {p.id ? "确认追加" : "查看拆解"}
                      </button>
                      {!deferred && (
                        <button className="secondary" disabled={busy} onClick={() => onAction("defer")}>
                          暂不处理
                        </button>
                      )}
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <div className="eyebrow positive flex items-center gap-2">
                  <CheckCircle2 size={15} />
                  已核对
                </div>
                <h3>当前没有待确认的建议</h3>
                <p>
                  截至 {p.as_of}，{a.company}最近一期合并毛利率为 {percent(t?.margin ?? null)}
                  。分项不足或变化方向一致时不追加拆解。
                </p>
                {!!a.signals.length && <Signals a={a} show={show} />}
                {t?.margin_evidence && (
                  <button className="link evidence-link" onClick={() => show(t.margin_evidence)}>
                    <ClipboardList size={16} /> 核对原始口径 <ArrowUpRight size={15} />
                  </button>
                )}
              </>
            )}
            <div className="recent">
              <h4>{p.id ? "最近动态" : "示例成果"}</h4>
              {recent.map((item, i) => (
                <div key={i}>
                  <CheckCircle2 size={15} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="composer-wrap">
        <div className="composer">
          <textarea
            aria-label={panel === "note" ? "记录笔记" : "查询研究依据"}
            maxLength={500}
            placeholder={panel === "note" ? "记录研究想法…" : "查本项目数据，如“同行口径”…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="flex gap-2 items-center">
            <button aria-label="导入研究表格" className="icon" onClick={attach}>
              <Paperclip size={16} />
            </button>
            <span className="local-text">{panel === "note" ? "个人笔记" : "本地查询 · 未接模型"}</span>
            <button className="icon" title="使用说明" aria-label="查询说明" onClick={() => show(null)}>
              <HelpCircle size={14} />
            </button>
            {text && (
              <button aria-label="清空输入" className="icon" onClick={() => setText("")}>
                <X size={14} />
              </button>
            )}
            <button
              aria-label={panel === "note" ? "保存笔记" : "发送查询"}
              disabled={!text.trim() || busy}
              className="primary ml-auto send"
              onClick={submit}
            >
              <ArrowUp size={18} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
