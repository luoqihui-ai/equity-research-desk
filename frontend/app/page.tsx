"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChartNoAxesCombined,
  CircleAlert,
  Ellipsis,
  FolderClosed,
  Layers3,
  Monitor,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import {
  type Analysis,
  type Project,
  type Evidence,
  type ResultKey,
  type NewProject,
  type Perform,
  request,
  active,
  demo,
  RequestError,
  statuses,
  message,
  onlineDemo,
  nextCollection,
} from "./core";
import { Logo, Star, precisePercent as percent } from "./graphics";
import { Lead, type Panel } from "./lead";
import { Dialog, Library, Start, type Modal } from "./dialogs";
import { Workspace, RuntimeState, tabs, type View } from "./workspace";
const titles: Record<Modal, string> = {
  start: "发起研究",
  upload: onlineDemo ? "体验表格研究" : "导入研究资料",
  projects: "研究项目",
  search: "搜索研究",
  saved: "成果库",
  account: "个人空间",
  revoke: "撤销资料访问权限",
  edit: "另存为新研究",
  cancel: "取消本次任务",
};
// Serialize first access across tabs so two simultaneous opens share a single space.
async function openWorkspace(signal?: AbortSignal) {
  const connect = async () => {
    const session = await request<{ authenticated: boolean }>("/session", {}, signal);
    if (!session.authenticated) throw new RequestError(401, "本机空间暂时不可用。");
  };
  if (!onlineDemo && navigator.locks) await navigator.locks.request("research-workspace", { signal }, connect);
  else await connect();
  return request<Project[]>("/projects", undefined, signal);
}
const activeKey = onlineDemo ? "equity-research.pages.active.v1" : "research-project";
function keep(id: string) {
  if (id) localStorage.setItem(activeKey, id);
  else localStorage.removeItem(activeKey);
}
export default function Home() {
  const [sample, setSample] = useState<Project | null>(null);
  const [items, setItems] = useState<Project[]>([]);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [view, setView] = useState<View>("overview");
  const [focus, setFocus] = useState<ResultKey>("trend");
  const [modal, setModal] = useState<Modal | null>(null);
  const [left, setLeft] = useState(false),
    [right, setRight] = useState(false);
  const [slim, setSlim] = useState(false),
    [hide, setHide] = useState(false);
  const [panel, setPanel] = useState<Panel>("suggest");
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState("");

  const pending = useRef(false);
  const p = items.find((p) => p.id === id) ?? sample;
  const a = p?.analysis;
  const polling = active(p);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [result, list] = await Promise.all([
        request<Analysis>("/sample", undefined, signal),
        openWorkspace(signal),
      ]);
      if (signal?.aborted) return;
      const last = list.find((p) => p.id === localStorage.getItem(activeKey) && p.status !== "revoked");
      setId(last?.id ?? list.find((r) => r.status !== "revoked")?.id ?? "");
      setSample(demo(result));
      setItems(list);
      setFailure("");
    } catch (e) {
      if (!signal?.aborted)
        setFailure(
          onlineDemo
            ? message(e)
            : e instanceof RequestError && e.status === 401
              ? "请允许本机工作台使用 Cookie，再重新连接。"
              : "请确认研究服务已启动。",
        );
    }
  }, []);
  useEffect(() => {
    const c = new AbortController();
    queueMicrotask(() => {
      if (!c.signal.aborted) void refresh(c.signal);
    });
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setLeft(false);
        setRight(false);
        setMenu(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModal("search");
      }
    }
    window.addEventListener("keydown", keys);
    return () => {
      c.abort();
      window.removeEventListener("keydown", keys);
    };
  }, [refresh]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const report = useCallback(
    (e: unknown) => {
      if (e instanceof RequestError && e.status === 401) {
        keep("");
        setItems([]);
        setSample(null);
        setId("");
        setEvidence(null);
        setPanel("suggest");
        setModal(null);
        setRight(false);
        setLeft(false);
        setView("overview");
        void refresh();
        return;
      }
      setToast(message(e));
    },
    [refresh],
  );
  useEffect(() => {
    if (!sample) return;
    const controller = new AbortController();
    async function update() {
      if (pending.current || controller.signal.aborted) return;
      try {
        const list = await request<Project[]>("/projects", undefined, controller.signal);
        if (pending.current || controller.signal.aborted) return;
        setItems(list);
        if (id && !list.some((item) => item.id === id && item.status !== "revoked")) {
          setId("");
          setView("overview");
          setEvidence(null);
          setPanel("suggest");
          setModal(null);
          keep("");
          setToast("资料已撤权，返回公开样例。");
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        report(e);
      }
    }
    const timer = setInterval(update, polling ? 550 : 15000);
    window.addEventListener("focus", update);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [id, polling, sample, busy, report]);
  function dialog(key: Modal) {
    setMenu(false);
    setLeft(false);
    setRight(false);
    setModal(key);
  }
  function goto(v: View, k?: ResultKey) {
    setView(v);
    setFocus(k ?? "trend");
    setLeft(false);
    setRight(false);
    setMenu(false);
    document.querySelector("main")?.scrollTo({ top: 0 });
  }
  function select(row: Project, k?: ResultKey) {
    keep(row.id);
    setId(row.id);
    setEvidence(null);
    setPanel("suggest");
    setModal(null);
    goto(k ? "analysis" : "overview", k);
  }
  function openPanel() {
    setHide(false);
    setLeft(false);
    setRight(window.matchMedia("(max-width: 1100px)").matches);
  }
  function show(e: Evidence | null) {
    setEvidence(e);
    setPanel("evidence");
    openPanel();
  }
  async function create(body: NewProject) {
    setBusy(true);
    try {
      const row = await request<Project>("/projects", body);
      setItems((data) => nextCollection(data, row));
      select(row);
    } finally {
      setBusy(false);
    }
  }
  const act: Perform = async (action, value) => {
    if (!p || pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      if (!p.id) {
        if (action === "defer" || action === "accept") {
          const expanded = action === "accept";
          const analysis = expanded ? await request<Analysis>("/sample?detail=true") : a;
          const tasks = expanded ? [...p.tasks, { key: "breakdown" as const, status: "completed" }] : p.tasks;
          setSample({
            ...p,
            tasks,
            analysis: analysis ?? null,
            suggestion: expanded ? "accepted" : "deferred",
          });
          if (expanded) goto("analysis", "breakdown");
          else setToast("已暂缓本次示例建议");
          return true;
        }
        dialog("start");
        setToast("示例仅供查阅，请先在个人空间发起研究。");
        return false;
      }
      const row = await request<Project>("/projects/" + p.id + "/actions", {
        action,
        value,
        ...(action === "revoke" ? { confirmed: true } : {}),
      });
      if (action === "revoke") {
        setItems([]);
        setModal(null);
        setId("");
        setEvidence(null);
        setPanel("suggest");
        goto("overview");
        keep("");
        setItems(await request<Project[]>("/projects"));
        setToast("资料访问权限已撤销");
      } else {
        setItems((data) => data.map((item) => (item.id === row.id ? row : item)));
        setModal(null);
        const msgs: Record<string, string> = {
          save: "已保存至成果库",
          unsave: "已从成果库移除",
          note: "笔记已保存",
          accept: "已追加毛利率拆解",
          defer: "已暂缓本次建议",
          cancel: "已取消未完成的工作",
        };
        if (msgs[action]) setToast(msgs[action]);
        if (action === "accept") {
          goto("results");
          setPanel("suggest");
        }
      }
      return true;
    } catch (e) {
      report(e);
      return false;
    } finally {
      setBusy(false);
      pending.current = false;
    }
  };
  if (!sample || !p)
    return (
      <div className="loading">
        <Star />
        <h2>{failure ? (onlineDemo ? "暂时无法打开体验版" : "暂时无法连接本机服务") : "正在打开研究工作台"}</h2>
        {failure && (
          <>
            <p>{failure}</p>
            <button className="primary" onClick={() => void refresh()}>
              重新连接
            </button>
          </>
        )}
      </div>
    );
  const currentTasks = p.tasks.filter((t) => t.status === "completed").length;
  const hasBreakdown = !!a?.breakdown.length;
  return (
    <div
      className={
        "shell " +
        (slim ? "slim " : "") +
        (hide ? "hide " : "") +
        (left ? "left-open " : "") +
        (right ? "right-open" : "")
      }
    >
      <header className="top">
        <button className="icon menu-button" onClick={() => setLeft(true)} aria-label="打开导航">
          <Menu />
        </button>
        <button className="brand" onClick={() => goto("overview")}>
          <Logo />
          <span>金融投研</span>
        </button>
        <button className="search-trigger" onClick={() => dialog("search")} aria-label="搜索研究">
          <Search size={17} />
          <span>搜索公司、代码或研究问题</span>
          <kbd>⌘ K</kbd>
        </button>
        <nav className="mode-switch">
          <button aria-pressed={view !== "analysis"} onClick={() => goto("overview")}>
            <Sparkles size={16} />
            智能研究
          </button>
          <button aria-pressed={view === "analysis"} onClick={() => goto("analysis")} disabled={!a}>
            <ChartNoAxesCombined size={16} />
            数据分析
          </button>
        </nav>
        <div className="top-acts">
          <button
            className="upload-link"
            onClick={() => dialog("upload")}
            aria-label={onlineDemo ? "示例表格" : "导入资料"}
          >
            <Paperclip size={17} />
            <span>{onlineDemo ? "示例表格" : "导入资料"}</span>
          </button>
          <button className="primary create-top" onClick={() => dialog("start")}>
            <Plus size={18} />
            发起研究
          </button>
          <button
            title="个人空间"
            aria-label="个人空间"
            className="avatar in"
            onClick={() => dialog("account")}
          >
            <UserRound size={19} />
          </button>
        </div>
      </header>
      {(left || right) && (
        <button
          className="scrim"
          aria-label="关闭侧栏"
          onClick={() => {
            setLeft(false);
            setRight(false);
          }}
        />
      )}
      <aside className="side">
        <button className="primary start" onClick={() => dialog("start")}>
          <Plus size={20} />
          <span>发起研究</span>
        </button>
        <nav>
          {(
            [
              ["智能研究", Sparkles, () => goto("overview"), view !== "analysis"],
              ["数据分析", ChartNoAxesCombined, () => goto("analysis"), view === "analysis"],
              ["研究项目", FolderClosed, () => dialog("projects"), false],
              ["成果库", Layers3, () => dialog("saved"), false],
            ] as const
          ).map(([name, Icon, fn, selected]) => (
            <button title={name} key={name} aria-pressed={selected} onClick={fn}>
              <Icon size={18} />
              <span>{name}</span>
            </button>
          ))}
        </nav>
        {a && (
          <div className="stocks">
            <div className="stock-title">
              <span>研究标的</span>
              <button className="icon" title="添加资料" aria-label="添加资料" onClick={() => dialog("upload")}>
                <Plus size={16} />
              </button>
            </div>
            <div className="stock-label">
              <span>公司</span>
              <span>{a.year} 毛利率</span>
            </div>
            {a.peers.map((c) => (
              <button
                className={"stock " + (c.company === a.company ? "chosen" : "")}
                key={c.company}
                onClick={() => {
                  goto("analysis", "peers");
                  show(c.evidence);
                }}
              >
                <span>
                  <strong>{c.company}</strong>
                  <small>{c.code || "合并口径"}</small>
                </span>
                <b>{percent(c.margin)}</b>
              </button>
            ))}
          </div>
        )}
        <div className="side-foot">
          <button title="打开样例" onClick={() => select(sample)}>
            <BookOpen size={17} />
            <span>公开样例</span>
          </button>
          <div className="side-bottom">
            <button onClick={() => dialog("account")}>
              <Monitor size={16} />
              <span>个人空间</span>
            </button>
            <button className="icon" aria-label={slim ? "展开左栏" : "收起左栏"} onClick={() => setSlim(!slim)}>
              {slim ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
        </div>
      </aside>
      <main>
        <div className="main-inner">
          <div className="title-row">
            <h1>
              {a?.company || "研究项目"} <span>·</span> {view === "analysis" ? "数据分析" : "深度研究"}
            </h1>
            <span className={"badge status " + (p.id && p.status === "completed" ? "ok" : "")}>
              <i />
              {p.id ? statuses[p.status] : onlineDemo ? "在线体验" : "示例研究"}
            </span>
            <div className="title-actions">
              {polling && (
                <button className="secondary" onClick={() => act("pause")}>
                  <Pause size={15} />
                  暂停
                </button>
              )}
              {p.status === "paused" && (
                <button className="secondary" onClick={() => act("resume")}>
                  <Play size={15} />
                  继续
                </button>
              )}
              {["failed", "cancelled"].includes(p.status) && (
                <button className="secondary" onClick={() => act("retry")}>
                  <RefreshCw size={15} />
                  重试
                </button>
              )}
              {a && (
                <button className="secondary lead-toggle" onClick={openPanel} aria-label="打开投研主管">
                  <Star />
                  <span>投研主管</span>
                  {p.suggestion === "pending" && <i />}
                </button>
              )}
              <button
                className="secondary more"
                aria-label="更多研究操作"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Ellipsis size={18} />
              </button>
              {menu && (
                <>
                  <button className="click-away" aria-label="关闭菜单" onClick={() => setMenu(false)} />
                  <div className="popmenu">
                    <button onClick={() => dialog("edit")}>另存为新研究</button>
                    <button onClick={() => select(sample)}>查看公开样例</button>
                    {p.id && (
                      <>
                        {(polling || p.status === "paused") && (
                          <button onClick={() => dialog("cancel")}>取消未完成任务</button>
                        )}
                        <button className="fall" onClick={() => dialog("revoke")}>
                          撤销资料权限
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
          {a && (
            <nav className="tabs project-tabs">
              {tabs.map(([key, label]) => (
                <button key={key} aria-pressed={view === key} onClick={() => goto(key)}>
                  {label}
                  {key === "results" && <span className="count">{2 + Number(hasBreakdown)}</span>}
                </button>
              ))}
              <button
                className="mobile-analysis"
                aria-pressed={view === "analysis"}
                onClick={() => goto("analysis")}
              >
                数据分析
              </button>
            </nav>
          )}
          {a ? (
            <Workspace
              p={p}
              a={a}
              view={view}
              goto={goto}
              onAction={act}
              show={show}
              edit={() => dialog("edit")}
              focus={focus}
            />
          ) : (
            <RuntimeState p={p} onAction={act} />
          )}
          {p.error && a && <div className="warnings">{p.error}</div>}
          <div className="mobile-actions">
            <button className="primary" onClick={() => dialog("start")}>
              <Plus size={17} />
              发起研究
            </button>
            <button className="secondary" onClick={() => goto("analysis")} disabled={!a}>
              <ChartNoAxesCombined size={16} />
              数据分析
            </button>
          </div>
        </div>
      </main>
      <aside className="lead">
        {a ? (
          <Lead
            key={p.id}
            p={p}
            a={a}
            onAction={act}
            show={show}
            evidence={evidence}
            panel={panel}
            choose={setPanel}
            hide={() => {
              if (right) setRight(false);
              else setHide(true);
            }}
            openAnalysis={() => goto("analysis", "breakdown")}
            attach={() => dialog("upload")}
            busy={busy}
          />
        ) : (
          <div className="blank">
            <Star />
            投研主管 · {currentTasks}/{p.tasks.length}
            <p>等待核对完成后查看依据。</p>
          </div>
        )}
      </aside>
      {modal && (
        <Dialog
          key={modal}
          title={titles[modal]}
          close={() => {
            setModal(null);
          }}
          wide={["start", "upload", "edit"].includes(modal)}
        >
          {modal === "account" ? (
            <>
              <div className="notice">
                <ShieldCheck size={19} />
                {onlineDemo ? "在线体验 · 仅保存在当前浏览器" : "本机空间 · 已自动连接"}
              </div>
              <p className="helper">
                {onlineDemo
                  ? "样例来自公开年报和虚构表格。分析由预先复算的数据和本地规则提供，未接入外部模型。仅供体验，不构成投资建议。"
                  : "研究和笔记保存在这台电脑上。请使用同一浏览器和地址继续研究。换浏览器或清除 Cookie 后，会打开独立的新空间。"}
              </p>
              <p className="helper">
                {onlineDemo
                  ? "共用此浏览器的人可以看到你的记录。请勿填写敏感信息，清除站点数据会删除体验记录。"
                  : "共用同一浏览器配置的人可以查看这里的研究。当前仅做本地计算，外部模型已关闭。"}
              </p>
              <button className="primary w-full" onClick={() => dialog("projects")}>
                <FolderClosed size={16} />
                查看我的研究
              </button>
            </>
          ) : modal === "revoke" || modal === "cancel" ? (
            <>
              <div className="notice danger">
                <CircleAlert size={19} />
                {modal === "revoke"
                  ? p.is_sample || onlineDemo
                    ? "撤权后无法查看本次研究、关联成果和笔记。公开样例仍可查看。此操作不可撤销。"
                    : "你在个人空间重复导入的相同文件也将一起撤权。关联研究、结果和笔记将停止展示，重新导入也无法恢复旧记录。"
                  : "将取消未完成任务，保留已产生的成果与已确认步骤。"}
              </div>
              <div className="decision">
                <button className="secondary" onClick={() => setModal(null)}>
                  返回
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => act(modal === "revoke" ? "revoke" : "cancel")}
                >
                  {modal === "revoke" ? "确认撤权" : "确认取消"}
                </button>
              </div>
            </>
          ) : ["start", "edit", "upload"].includes(modal) ? (
            <Start mode={modal} p={p} create={create} busy={busy} />
          ) : (
            <Library mode={modal} items={items} select={select} sample={sample} start={() => dialog("start")} />
          )}
        </Dialog>
      )}
      {toast && !modal && (
        <button className="toast" role="status" onClick={() => setToast("")}>
          {toast} <X size={15} />
        </button>
      )}
    </div>
  );
}
