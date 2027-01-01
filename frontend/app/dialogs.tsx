import { useEffect, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Download, FileSpreadsheet, Search, UploadCloud, X } from "lucide-react";
import {
  type Preview,
  type Project,
  type NewProject,
  type ResultKey,
  sampleQuestion,
  shortDate,
  kinds,
  matching,
  request,
  message,
  onlineDemo,
  statuses,
} from "./core";
export type Modal =
  | "start"
  | "upload"
  | "projects"
  | "saved"
  | "search"
  | "account"
  | "revoke"
  | "edit"
  | "cancel";
export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "wide" : ""}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-inside">
        <header>
          <h2>{title}</h2>
          <button aria-label="关闭对话框" className="icon" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Start({
  mode,
  p,
  create,
  busy,
}: {
  mode: Modal;
  p: Project;
  create: (data: NewProject) => Promise<void>;
  busy: boolean;
}) {
  const [upload, setUpload] = useState(mode === "upload" || (mode === "edit" && !p.is_sample));
  const [asOf, setAsOf] = useState(
    mode === "edit"
      ? p.as_of
      : mode === "upload" && !onlineDemo
        ? new Date().toLocaleDateString("sv-SE")
        : "2026-04-01",
  );
  const [question, setQuestion] = useState(
    mode === "edit" ? p.question : upload ? "分析目标公司的年度盈利和同行毛利率变化。" : sampleQuestion,
  );
  const [subject, setSubject] = useState(mode === "edit" && p.is_sample ? (p.analysis?.company ?? "") : "");
  const [info, setInfo] = useState<Preview | null>(null);
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false),
    [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  async function loadExample() {
    setErr("");
    setConfirm(false);
    setLoading(true);
    try {
      setInfo(await request<Preview>("/imports", { example: true }));
    } catch (e) {
      setErr(message(e));
    } finally {
      setLoading(false);
    }
  }
  function select(file?: File) {
    if (!file) return;
    setInfo(null);
    setFileName("");
    setErr("");
    setConfirm(false);
    if (file.size > 20 * 1024 * 1024 || !file.size || !/[.](csv|xlsx)$/i.test(file.name)) {
      setErr("请选择 20 MB 以内、非空的 CSV 或 XLSX 文件。");
      return;
    }
    const data = new FormData();
    data.append("file", file);
    setLoading(true);
    void request<Preview>("/imports", data)
      .then((value) => {
        setInfo(value);
        setFileName(file.name);
      })
      .catch((e) => setErr(message(e)))
      .finally(() => setLoading(false));
  }
  function change(up: boolean) {
    if (up === upload) return;
    setUpload(up);
    setErr("");
    setSubject("");
    setConfirm(false);
    setQuestion(up ? "分析目标公司的年度盈利和同行毛利率变化。" : sampleQuestion);
    setAsOf(up && !onlineDemo ? new Date().toLocaleDateString("sv-SE") : "2026-04-01");
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setErr("");
        const mapping = info?.mapping ?? {};
        if (upload && (!info || info.fields.some((f) => f.required && !mapping[f.key]))) {
          setErr("请先导入表格并选择所有必填列。");
          return;
        }
        if (!question.trim() || !confirm) {
          setErr("请填写研究目标并确认资料用途和比较口径。");
          return;
        }
        void create({
          question: question.trim(),
          as_of: asOf,
          subject: subject.trim(),
          import_id: upload && info ? info.id : null,
          mapping: upload ? mapping : {},
          confirmed: true,
        }).catch((e) => setErr(message(e)));
      }}
    >
      <div className="switcher">
        <button type="button" aria-pressed={!upload} onClick={() => change(false)}>
          公开样例
        </button>
        <button type="button" aria-pressed={upload} onClick={() => change(true)}>
          {onlineDemo ? "虚构样表" : "导入表格"}
        </button>
      </div>
      {upload ? (
        <>
          {onlineDemo ? (
            <>
              <div className="notice">
                <FileSpreadsheet size={20} /> 甲、乙、丙三家虚构公司，共 7
                行年度数据。在线版仅使用预置样表，不接收个人文件。
              </div>
              {!info && (
                <button type="button" className="secondary w-full" onClick={loadExample} disabled={loading}>
                  <FileSpreadsheet size={16} />
                  载入示例表格
                </button>
              )}
            </>
          ) : (
            <>
              <label
                className="upload-area"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!loading) select(e.dataTransfer.files[0]);
                }}
              >
                <UploadCloud size={24} />
                {loading ? "正在读取表格…" : fileName || "拖放或选择 CSV / XLSX 文件"}
                <small>单文件 ≤ 20 MB · 单表 ≤ 5 万行 · 人民币年度合并实绩</small>
                <input
                  type="file"
                  aria-label="选择财务表格"
                  disabled={loading}
                  accept=".csv,.xlsx"
                  onChange={(e) => {
                    select(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <div className="helper">
                首行包含公司、年度、披露日期、单位、营业收入与营业成本。XLSX 仅限一张纯数值工作表，不能含公式。{" "}
                <a href="./example.csv" download="财务导入示例.csv" className="link">
                  <Download size={13} /> 下载样表
                </a>
              </div>
            </>
          )}
          {info && (
            <>
              <h4>核对字段 · {info.row_count} 行</h4>
              <div className="tablebox mini">
                <table>
                  <thead>
                    <tr>
                      {info.headers.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {info.sample.slice(0, 3).map((r, i) => (
                      <tr key={i}>
                        {r.map((cell, j) => (
                          <td key={j}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {onlineDemo ? (
                <p className="helper">
                  已匹配公司、年度、单位与各项收支。选择一家核心公司试算。{" "}
                  <a className="link" href="./example.csv" download="虚构财务样表.csv">
                    下载样表
                  </a>
                </p>
              ) : (
                <div className="mapping">
                  {info.fields.map((f) => (
                    <label key={f.key}>
                      {f.label}
                      {f.required ? " *" : ""}
                      <select
                        value={info.mapping[f.key] ?? ""}
                        required={f.required}
                        onChange={(e) => {
                          setConfirm(false);
                          setInfo({ ...info, mapping: { ...info.mapping, [f.key]: e.target.value } });
                        }}
                      >
                        <option value="">未映射</option>
                        {info.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <div className="notice">
          <FileSpreadsheet size={20} />
          宁德时代三年财报及两家同行的披露摘录，演示数据截至 2026-04-01。可调早日期检查历史可用性。
        </div>
      )}
      <label>
        研究目标
        <span className="helper">
          {onlineDemo
            ? "用于标记研究项目，按公司的披露日期载入已复算的财务趋势和同行对比。"
            : "记录为项目说明，本轮固定分析财务趋势和同行毛利率。"}
        </span>
        <textarea
          required
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={500}
          rows={2}
        />
      </label>
      <div className="two-fields">
        <label>
          核心公司
          {upload && onlineDemo ? (
            <select
              value={subject || "甲公司（虚构）"}
              onChange={(e) => {
                setSubject(e.target.value);
                setConfirm(false);
              }}
            >
              {["甲公司（虚构）", "乙公司（虚构）", "丙公司（虚构）"].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          ) : upload ? (
            <input
              placeholder="可留空，默认首家公司"
              value={subject}
              maxLength={100}
              onChange={(e) => {
                setSubject(e.target.value);
                setConfirm(false);
              }}
            />
          ) : (
            <select
              value={subject || "宁德时代"}
              onChange={(e) => {
                const next = e.target.value;
                if (question === sampleQuestion || question === "对比三家公司的合并毛利率及其变化。")
                  setQuestion(next === "宁德时代" ? sampleQuestion : "对比三家公司的合并毛利率及其变化。");
                setSubject(next);
                setConfirm(false);
              }}
            >
              {["宁德时代", "比亚迪", "亿纬锂能"].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          )}
        </label>
        <label>
          <span className="flex items-center gap-1">
            <CalendarDays size={14} />
            资料截至
          </span>
          <input
            type="date"
            required
            value={asOf}
            onChange={(e) => {
              setAsOf(e.target.value);
              setConfirm(false);
            }}
          />
        </label>
      </div>
      <label className="checkline">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
        {onlineDemo
          ? "使用上述示例资料和合并口径，记录仅保存在此浏览器。"
          : "我已核对资料使用权限、字段和合并口径，同意在本机分析。"}
      </label>
      {err && (
        <p className="fall" role="alert">
          {err}
        </p>
      )}
      <div className="modal-footer">
        <span>{onlineDemo ? "公开体验 · 请勿填写敏感信息" : "财务分析 + 行业研究 · 本地复算"}</span>
        <button className="primary" disabled={busy || loading || !confirm || (upload && !info)}>
          开始研究 <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}
export function Library({
  mode,
  items,
  select,
  start,
  sample,
}: {
  mode: Modal;
  items: Project[];
  select: (p: Project, k?: ResultKey) => void;
  start: () => void;
  sample: Project;
}) {
  const [q, setQ] = useState("");
  const saved = mode === "saved";
  const [kind, setKind] = useState("");
  const sources = matching(mode === "search" ? [...items, sample] : items, q);
  const rows = sources.flatMap((p) =>
    (saved ? p.saved.filter((k) => !kind || k === kind) : [undefined]).map((k) => ({ p, k })),
  );
  return (
    <>
      <label className="search-field">
        <Search size={18} />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索公司、代码、日期或研究问题"
        />
      </label>
      {saved && (
        <select aria-label="成果类型" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">全部类型</option>
          {Object.entries(kinds).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      )}
      <div className="file-list">
        {rows.map(({ p, k }) => (
          <button className="file-row" key={p.id + (k ?? "")} onClick={() => select(p, k)}>
            <div>
              <strong>
                {p.analysis?.company || "财务研究"} · {k ? kinds[k] : p.id ? statuses[p.status] : "公开样例"}
              </strong>
              <p>{p.question}</p>
              <small>
                截至 {p.as_of}　{p.id && "创建于 " + shortDate(p.created_at)}
              </small>
            </div>
            <ArrowRight size={16} />
          </button>
        ))}
        {!rows.length && (
          <div className="blank">
            <h4>{q ? "未找到匹配结果" : saved ? "还没有保存的成果" : "还没有研究项目"}</h4>
            <p>{saved ? "在研究成果的右上角点击书签即可保存。" : "可以用样例开始，或导入授权表格。"}</p>
          </div>
        )}
      </div>
      <button className="primary w-full" onClick={start}>
        发起研究 <ArrowRight size={16} />
      </button>
    </>
  );
}
