import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ArrowLeft,
  Clock3,
  CircleDot,
  ArrowRight,
  FolderOpen,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  FolderKanban,
  House,
  LayoutDashboard,
  Leaf,
  LoaderCircle,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  UsersRound,
  X,
} from "lucide-react";
import {
  API,
  api,
  post,
  patch,
  date,
  label,
  sample,
  type Session,
  type Lead,
  type Project,
  type Detail,
  type LeadDetail,
  type Analysis,
  type Facts,
  type Draft,
  type Audit,
  type Asset,
  type Intake,
  type Update,
} from "./api";

type Perform = (job: () => Promise<unknown>, message?: string) => Promise<void>;
const emptyFacts: Facts = {
  summary: "",
  lead_profile: {},
  requirements: [],
  decisions: [],
  tasks: [],
  risks: [],
  questions: [],
  changes: [],
  confidence: 0,
  requires_human_review: true,
};
const loadSession = (key: string): Session | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};
const Badge = ({ value }: { value: string }) => (
  <span className={"badge " + value}>{label(value)}</span>
);
const Empty = ({ children }: { children: ReactNode }) => (
  <div className="empty">
    <Leaf size={28} />
    <p>{children}</p>
  </div>
);
const Lines = ({ items }: { items: string[] }) => (
  <ul className="facts">
    {items.map((v, i) => (
      <li key={i}>{v}</li>
    ))}
  </ul>
);

export default function App() {
  const [mode, setMode] = useState<"admin" | "customer">("admin");
  const [session, setSession] = useState<Session | null>(() =>
    loadSession("renoflow_admin"),
  );
  const [tab, setTab] = useState("overview");
  const [leads, setLeads] = useState<Lead[]>([]),
    [projects, setProjects] = useState<Project[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [audits, setAudits] = useState<Audit[]>([]);
  const [selected, setSelected] = useState<string | null>(null),
    [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [version, setVersion] = useState(0),
    [showIntake, setShowIntake] = useState(false);
  const token = session?.access_token || "";
  const running = useRef(false);
  const perform: Perform = async (job, message) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await job();
      setVersion((v) => v + 1);
      if (message) setNotice(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请重试");
    } finally {
      setBusy(false);
      running.current = false;
    }
  };
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      try {
        const ps = await api<Project[]>("/projects", token);
        if (!active) return;
        setProjects(ps);
        if (mode === "admin") {
          const [ls, ds, as] = await Promise.all([
            api<Lead[]>("/leads", token),
            api<Draft[]>("/marketing-drafts", token),
            api<Audit[]>("/audit-events", token),
          ]);
          if (active) {
            setLeads(ls);
            setDrafts(ds);
            setAudits(as);
          }
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, version, mode]);
  function navigate(next: string, id: string | null = null) {
    setTab(next);
    setSelected(id);
    setSearch("");
    setError("");
  }
  function changeMode(next: "admin" | "customer") {
    setMode(next);
    setSession(loadSession("renoflow_" + next));
    setSelected(null);
    setTab(next === "admin" ? "overview" : "customer");
    setError("");
    setLeads([]);
    setProjects([]);
    setDrafts([]);
    setAudits([]);
  }
  async function enter() {
    const data = await post<Session>("/auth/mock-login", "", {
      name: mode === "admin" ? "工作室管理员" : "演示客户",
      role: mode === "admin" ? "company_admin" : "customer",
    });
    localStorage.setItem("renoflow_" + mode, JSON.stringify(data));
    setSession(data);
  }
  async function seed() {
    const c = await post<Session>("/auth/mock-login", "", {
      name: "示例客户（虚构）",
      role: "customer",
    });
    const intake = await post<Intake>("/intakes", c.access_token, {
      customer_name: "林女士（示例）",
      text: sample,
      processing_consent: true,
      marketing_consent: true,
    });
    localStorage.setItem("renoflow_customer", JSON.stringify(c));
    await post("/intakes/" + intake.id + "/analyze", c.access_token);
    navigate("leads", intake.lead_id);
  }
  const navigation = [
    ["overview", "工作概览", LayoutDashboard],
    ["leads", "客户线索", UsersRound],
    ["projects", "装修项目", FolderKanban],
    ["marketing", "营销灵感", Sparkles],
    ["audit", "操作记录", BookOpen],
  ] as const;
  if (!session)
    return (
      <div className="login-shell">
        <div className="login-art">
          <div className="wordmark">
            <House /> RenoFlow<span>MINI</span>
          </div>
          <p className="eyebrow">FOR HOMES. FOR PEOPLE.</p>
          <h1>
            把琐碎沟通，
            <br />
            变成家的进展。
          </h1>
          <p>
            从第一份装修需求，到每一次方案确认。
            <br />让 AI 整理信息，让你专注客户与空间。
          </p>
          <div className="architecture">
            <div className="arch-door" />
            <div className="arch-step" />
            <span>让每一个家的故事，有条不紊。</span>
          </div>
        </div>
        <main className="login-panel">
          <div className="mode-switch">
            <button
              className={mode === "admin" ? "active" : ""}
              onClick={() => changeMode("admin")}
            >
              公司工作台
            </button>
            <button
              className={mode === "customer" ? "active" : ""}
              onClick={() => changeMode("customer")}
            >
              客户体验
            </button>
          </div>
          <div>
            <span className="badge">本地体验版</span>
            <h2>{mode === "admin" ? "欢迎回到工作室" : "开始规划你的家"}</h2>
            <p className="muted">
              {mode === "admin"
                ? "整理客户需求、跟进项目、发现内容灵感。"
                : "提交装修需求，查看项目进展，确认方案变更。"}
            </p>
            <button
              className="primary wide"
              disabled={busy}
              onClick={() => perform(enter)}
            >
              {busy ? <LoaderCircle className="spin" /> : <ArrowUpRight />}进入
              {mode === "admin" ? "企业" : "客户"}演示
            </button>
            <p className="fine">
              使用独立演示身份，无需微信 AppID。仅用于本地功能体验。
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer>RenoFlow Mini · Open source, made for better homes.</footer>
        </main>
      </div>
    );
  const title =
    mode === "customer"
      ? "我的装修"
      : navigation.find((n) => n[0] === tab)?.[1] || "工作概览";
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="wordmark"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate(mode === "admin" ? "overview" : "customer");
          }}
        >
          <House />
          RenoFlow<span>MINI</span>
        </a>
        <div className="workspace">
          <span className="studio-icon">R</span>
          <div>
            <strong>家装工作室</strong>
            <small>{mode === "admin" ? "企业协作空间" : "客户专属空间"}</small>
          </div>
          <ChevronRight size={16} />
        </div>
        <span className="nav-caption">工作空间</span>
        <nav>
          {mode === "admin" ? (
            navigation.map(([key, text, Icon]) => (
              <button
                key={key}
                className={tab === key ? "active" : ""}
                onClick={() => navigate(key)}
              >
                <Icon size={19} />
                {text}
                {key === "leads" && leads.length > 0 && (
                  <small>{leads.length}</small>
                )}
              </button>
            ))
          ) : (
            <button className="active" onClick={() => navigate("customer")}>
              <House size={19} />
              我的装修
            </button>
          )}
        </nav>
        {mode === "admin" && (
          <div className="project-shortcuts">
            <span className="nav-caption">
              最近项目 <span>{projects.length}</span>
            </span>
            {projects.slice(0, 5).map((p) => (
              <button
                key={p.id}
                className={
                  selected === p.id && tab === "projects" ? "active" : ""
                }
                onClick={() => navigate("projects", p.id)}
              >
                <span className="project-marker" />
                <span>{p.name}</span>
                <ChevronRight size={13} />
              </button>
            ))}
            {!projects.length && (
              <p className="fine">需求转为项目后，在这里快速切换。</p>
            )}
            <button
              className="all-projects"
              onClick={() => navigate("projects")}
            >
              <FolderOpen size={15} />
              查看全部项目
            </button>
          </div>
        )}
        <div className="sidebar-bottom">
          <div className="assist-card">
            <Sparkles size={20} />
            <strong>把下一步，理清楚</strong>
            <p>
              AI 整理信息，你来确认
              <br />
              每一个重要决定。
            </p>
          </div>
          <button
            className="subtle"
            onClick={() => changeMode(mode === "admin" ? "customer" : "admin")}
          >
            <UsersRound size={16} />
            切换{mode === "admin" ? "客户体验" : "公司工作台"}
          </button>
          <button
            className="subtle"
            onClick={() => {
              localStorage.removeItem("renoflow_" + mode);
              setSession(null);
            }}
          >
            <LogOut size={16} />
            退出演示
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <span>
            工作空间 <ChevronRight size={14} /> {title}
          </span>
          <div>
            <button
              className="secondary mobile-mode"
              onClick={() =>
                changeMode(mode === "admin" ? "customer" : "admin")
              }
            >
              切换{mode === "admin" ? "客户" : "公司"}
            </button>
            <button
              className="mobile-mode"
              onClick={() => {
                localStorage.removeItem("renoflow_" + mode);
                setSession(null);
              }}
            >
              退出
            </button>
            <span className="local-indicator">本地演示</span>
            <span className="avatar">{mode === "admin" ? "管" : "客"}</span>
            <span>{session.user.name}</span>
          </div>
        </header>
        <div className="content" aria-busy={busy}>
          {error && (
            <div className="alert" role="alert">
              {error}
              <button aria-label="关闭错误" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="toast" role="status">
              <CheckCircle2 size={18} />
              {notice}
            </div>
          )}
          {busy && (
            <div className="working" role="status">
              <LoaderCircle className="spin" size={16} />
              正在处理，请稍候…
            </div>
          )}
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                {mode === "admin"
                  ? "RENOVATION, IN FLOW"
                  : "YOUR HOME, IN PROGRESS"}
              </p>
              <h1>
                {title}
                <span className="heading-dot">.</span>
              </h1>
              <p className="muted">
                {mode === "admin"
                  ? "让需求有回应，让项目有进展。"
                  : "你的想法与每一步进展，都在这里。"}
              </p>
            </div>
            <div className="actions">
              {mode === "admin" && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => perform(seed, "已导入一条虚构示例线索")}
                >
                  <Sparkles size={17} />
                  导入示例线索
                </button>
              )}
              <button className="primary" onClick={() => setShowIntake(true)}>
                <Plus size={18} />
                {mode === "admin" ? "登记需求" : "提交装修需求"}
              </button>
            </div>
          </div>
          {mode === "admin" && tab === "overview" && (
            <>
              <div className="workspace-intro">
                <div>
                  <span className="status-dot" />
                  工作室正在有序推进 <span className="intro-divider">
                    /
                  </span>{" "}
                  {new Intl.DateTimeFormat("zh-CN", {
                    month: "long",
                    day: "numeric",
                    weekday: "long",
                  }).format(new Date())}
                </div>
                <button
                  className="text-button"
                  onClick={() => navigate("projects")}
                >
                  进入项目空间 <ArrowRight size={16} />
                </button>
              </div>
              <div className="stats">
                {[
                  [
                    "客户线索",
                    leads.length,
                    "每一次咨询，都值得认真回应",
                    UsersRound,
                  ],
                  [
                    "待核对需求",
                    leads.filter((l) => l.status === "new").length,
                    "查看 AI 建议，确认下一步",
                    ClipboardList,
                  ],
                  [
                    "装修项目",
                    projects.length,
                    "从需求到落地，持续跟进",
                    FolderKanban,
                  ],
                  [
                    "内容草稿",
                    drafts.length,
                    "用真实需求，讲好项目故事",
                    Sparkles,
                  ],
                ].map(([text, num, sub, Icon]) => {
                  const I = Icon as typeof UsersRound;
                  return (
                    <div className="stat" key={String(text)}>
                      <div>
                        {String(text)}
                        <I size={19} />
                      </div>
                      <strong>{String(num).padStart(2, "0")}</strong>
                      <small>{String(sub)}</small>
                    </div>
                  );
                })}
              </div>
              <div className="overview-grid">
                <section className="panel">
                  <div className="section-heading">
                    <h2>最近的客户需求</h2>
                    <button
                      className="text-button"
                      onClick={() => navigate("leads")}
                    >
                      查看全部 <ChevronRight size={16} />
                    </button>
                  </div>
                  <LeadList
                    leads={leads.slice(0, 4)}
                    open={(id) => navigate("leads", id)}
                  />
                </section>
                <section className="panel attention-panel">
                  <div className="section-heading">
                    <h2>接下来，关注这些</h2>
                    <CircleDot size={18} />
                  </div>
                  <button
                    className="attention-item"
                    onClick={() => navigate("leads")}
                  >
                    <span className="attention-icon amber">
                      <ClipboardList size={19} />
                    </span>
                    <span>
                      <strong>核对客户需求</strong>
                      <small>
                        {leads.filter((l) => l.status === "new").length}{" "}
                        条新线索等待整理
                      </small>
                    </span>
                    <ArrowUpRight size={17} />
                  </button>
                  <button
                    className="attention-item"
                    onClick={() => navigate("projects")}
                  >
                    <span className="attention-icon sand">
                      <FolderKanban size={19} />
                    </span>
                    <span>
                      <strong>跟进装修项目</strong>
                      <small>{projects.length} 个项目可查看最新进展</small>
                    </span>
                    <ArrowUpRight size={17} />
                  </button>
                  <button
                    className="attention-item"
                    onClick={() => navigate("marketing")}
                  >
                    <span className="attention-icon stone">
                      <FileText size={19} />
                    </span>
                    <span>
                      <strong>核对内容草稿</strong>
                      <small>{drafts.length} 份草稿，发布前人工检查</small>
                    </span>
                    <ArrowUpRight size={17} />
                  </button>
                  <div className="quiet-note">
                    <ShieldCheck size={16} />
                    <span>重要行动经人工确认，营销授权由客户掌握。</span>
                  </div>
                </section>
              </div>
            </>
          )}
          {mode === "admin" &&
            tab === "leads" &&
            (selected ? (
              <LeadPage
                key={selected}
                id={selected}
                token={token}
                version={version}
                perform={perform}
                busy={busy}
                back={() => setSelected(null)}
                openProject={(id) => navigate("projects", id)}
              />
            ) : (
              <section className="panel">
                <div className="section-heading">
                  <h2>
                    所有线索 <span className="count">{leads.length}</span>
                  </h2>
                  <label className="search">
                    <Search size={16} />
                    <input
                      aria-label="搜索客户"
                      placeholder="搜索客户或联系方式"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                </div>
                <LeadList
                  leads={leads.filter((l) =>
                    (l.customer_name + " " + l.contact).includes(search),
                  )}
                  open={setSelected}
                />
              </section>
            ))}
          {(tab === "projects" || mode === "customer") &&
            (selected ? (
              <ProjectPage
                key={selected}
                id={selected}
                token={token}
                version={version}
                perform={perform}
                busy={busy}
                customer={mode === "customer"}
                back={() => setSelected(null)}
              />
            ) : (
              <>
                {mode === "customer" && (
                  <CustomerIntakes
                    token={token}
                    version={version}
                    perform={perform}
                    busy={busy}
                  />
                )}
                {mode === "admin" && (
                  <div className="project-list-toolbar">
                    <div>
                      <h2>
                        项目空间{" "}
                        <span className="count">{projects.length}</span>
                      </h2>
                      <p className="muted">
                        按客户与项目组织沟通、资料和下一步。
                      </p>
                    </div>
                    <label className="search">
                      <Search size={16} />
                      <input
                        aria-label="搜索项目"
                        placeholder="搜索项目名称或地址"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  </div>
                )}
                <section className="project-grid">
                  {projects
                    .filter((p) =>
                      (p.name + " " + (p.address || "")).includes(search),
                    )
                    .map((p) => (
                      <button
                        className="project-card"
                        onClick={() => setSelected(p.id)}
                        key={p.id}
                      >
                        <div className="project-illustration">
                          <FolderOpen size={24} strokeWidth={1.5} />
                          <span>
                            PROJECT / {p.id.slice(0, 4).toUpperCase()}
                          </span>
                          <ArrowUpRight size={18} />
                        </div>
                        <div>
                          <Badge value={p.status} />
                          <h2>{p.name}</h2>
                          <p>{p.address || "地址待确认"}</p>
                          <footer>
                            {date(p.created_at)}
                            <ArrowUpRight size={18} />
                          </footer>
                        </div>
                      </button>
                    ))}
                </section>
                {search &&
                  projects.length > 0 &&
                  !projects.some((p) =>
                    (p.name + " " + (p.address || "")).includes(search),
                  ) && <Empty>没有匹配的项目，试试其他名称或地址。</Empty>}
                {projects.length === 0 && (
                  <section className="panel">
                    <Empty>
                      {mode === "customer"
                        ? "提交需求后，公司会联系你并创建项目。"
                        : "还没有项目。从线索详情将需求转为项目吧。"}
                    </Empty>
                  </section>
                )}
                {mode === "customer" && (
                  <CustomerPrivacy token={token} perform={perform} />
                )}
              </>
            ))}
          {mode === "admin" && tab === "marketing" && (
            <section className="draft-grid">
              {drafts.map((d) => (
                <DraftCard
                  key={d.id}
                  draft={d}
                  token={token}
                  perform={perform}
                  busy={busy}
                />
              ))}
              {!drafts.length && (
                <section className="panel">
                  <Empty>
                    在项目中确认资料并取得客户授权后，即可生成营销草稿。
                  </Empty>
                </section>
              )}
            </section>
          )}
          {mode === "admin" && tab === "audit" && (
            <section className="panel">
              <h2>操作记录</h2>
              <p className="muted">记录资料处理、人工确认和内容生成的操作。</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>操作</th>
                      <th>对象</th>
                      <th>记录编号</th>
                      <th>时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audits.map((a) => (
                      <tr key={a.id}>
                        <td>{actionName(a.action)}</td>
                        <td>{a.entity_type}</td>
                        <td className="mono">{a.entity_id?.slice(0, 8)}</td>
                        <td>{date(a.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <footer className="page-footer">
            <Leaf size={14} /> RenoFlow Mini{" "}
            <span>为更好的家，留出更多专注。</span>
          </footer>
        </div>
      </main>
      {showIntake && (
        <Modal title="收集装修需求" close={() => setShowIntake(false)}>
          <IntakeForm
            token={token}
            customer={mode === "customer"}
            perform={perform}
            busy={busy}
            onDone={(intake) => {
              setShowIntake(false);
              if (mode === "admin") navigate("leads", intake.lead_id);
              setNotice("需求已保存，可在需求列表中进行 AI 整理并查看结果。");
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function actionName(name: string) {
  return (
    (
      {
        mock_login: "进入演示",
        create_intake: "提交需求",
        upload_asset: "上传附件",
        extract_project_facts: "AI 整理资料",
        approve_analysis: "确认 AI 结果",
        convert_project: "创建装修项目",
        generate_client_update: "生成进度报告",
        update_client_report: "更新进度报告",
        generate_marketing_copy: "生成营销文案",
        edit_marketing_copy: "编辑文案",
        update_task: "更新任务",
        draft_change_order: "创建变更申请",
        update_change: "更新变更",
        marketing_consent: "变更营销授权",
        delete_customer_data: "删除客户资料",
      } as Record<string, string>
    )[name] || name
  );
}
function LeadList({
  leads,
  open,
}: {
  leads: Lead[];
  open: (id: string) => void;
}) {
  return leads.length ? (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>客户</th>
            <th>需求摘要</th>
            <th>状态</th>
            <th>最近创建</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {leads.map((l, i) => (
            <tr key={l.id}>
              <td>
                <button className="customer-cell" onClick={() => open(l.id)}>
                  <span className={"mini-avatar color-" + (i % 3)}>
                    {l.customer_name.slice(0, 1)}
                  </span>
                  <span>
                    <strong>{l.customer_name}</strong>
                    <small>
                      {l.source === "staff_intake" ? "公司代录" : "客户提交"}
                    </small>
                    <small>{l.contact || "暂未填写联系方式"}</small>
                  </span>
                </button>
              </td>
              <td>
                <span className="muted">
                  {Object.values(l.profile_json).join(" · ") ||
                    "待 AI 整理与人工核对"}
                </span>
              </td>
              <td>
                <Badge value={l.status} />
              </td>
              <td>{date(l.created_at)}</td>
              <td>
                <button
                  className="icon-button"
                  aria-label={"查看" + l.customer_name}
                  onClick={() => open(l.id)}
                >
                  <ArrowUpRight size={19} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>还没有线索。可以登记需求，或导入一条示例体验完整流程。</Empty>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        ref={dialog}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Tab") {
            const nodes = dialog.current?.querySelectorAll<HTMLElement>(
              "button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[href]",
            );
            if (!nodes?.length) return;
            const first = nodes[0],
              last = nodes[nodes.length - 1];
            if (
              e.shiftKey &&
              (document.activeElement === first ||
                document.activeElement === dialog.current)
            ) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="section-heading">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function IntakeForm({
  token,
  customer,
  projectId,
  perform,
  busy,
  onDone,
}: {
  token: string;
  customer: boolean;
  projectId?: string;
  perform: Perform;
  busy: boolean;
  onDone: (intake: Intake) => void;
}) {
  const [name, setName] = useState(""),
    [contact, setContact] = useState(""),
    [text, setText] = useState("");
  const [consent, setConsent] = useState(false),
    [marketing, setMarketing] = useState(false),
    [files, setFiles] = useState<File[]>([]),
    [uploaded, setUploaded] = useState<Asset[]>([]);
  const [pending, setPending] = useState<Intake | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  async function submit(e: FormEvent) {
    e.preventDefault();
    await perform(async () => {
      const assets = [...uploaded];
      for (let i = assets.length; i < files.length; i++) {
        const form = new FormData();
        form.set("file", files[i]);
        form.set("processing_consent", "true");
        assets.push(await post<Asset>("/assets", token, form));
        setUploaded([...assets]);
      }
      const intake =
        pending ||
        (await post<Intake>("/intakes", token, {
          request_id: requestId,
          customer_name: name || "未命名客户",
          contact: contact || null,
          text,
          asset_ids: assets.map((a) => a.id),
          project_id: projectId || null,
          processing_consent: true,
          marketing_consent: marketing,
        }));
      setPending(intake);
      onDone(intake);
    });
  }
  return (
    <form onSubmit={submit} className="form">
      {!projectId && (
        <div className="form-row">
          <label>
            客户称呼
            <input
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：林女士"
              disabled={!!pending}
            />
          </label>
          <label>
            联系方式（选填）
            <input
              maxLength={160}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="电话或邮箱"
              disabled={!!pending}
            />
          </label>
        </div>
      )}
      <label>
        {projectId ? "补充项目沟通" : "装修需求 / 微信聊天文字"}
        <textarea
          rows={6}
          maxLength={20000}
          required={!files.length}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="告诉我们户型、预算、风格和想改变的地方；也可以粘贴聊天中的需求。"
          disabled={!!pending}
        />
      </label>
      <label className="upload-zone">
        <Upload size={23} />
        <strong>
          {files.length ? `已选择 ${files.length} 个文件` : "添加图片或文件"}
        </strong>
        <small>
          JPG / PNG / WebP / PDF / DOCX / TXT · 每个 20MB，最多 6 个
        </small>
        <input
          aria-label="上传资料"
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.pdf,.docx,.txt,.md"
          disabled={busy || uploaded.length > 0 || !!pending}
          onChange={(e) =>
            setFiles(Array.from(e.target.files || []).slice(0, 6))
          }
        />
      </label>
      {files.map((f) => (
        <small key={f.name} className="muted">
          {f.name}
        </small>
      ))}
      {uploaded.map(
        (a) =>
          a.parse_note && (
            <p className="note" key={a.id}>
              {a.parse_note}
            </p>
          ),
      )}
      <label className="checkline">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        我同意将主动提交的资料用于需求整理和项目服务。资料会由后端及配置的 AI
        服务处理。
      </label>
      {customer && !projectId && (
        <label className="checkline">
          <input
            type="checkbox"
            checked={marketing}
            onChange={(e) => setMarketing(e.target.checked)}
          />
          我另外授权使用脱敏的已确认资料生成营销草稿（可选，可随时撤回）。
        </label>
      )}
      <button className="primary" disabled={busy || !consent}>
        <Sparkles size={17} />
        {pending ? "查看已提交需求" : "提交需求"}
      </button>
      <p className="fine">
        AI 输出由工作人员核对后生效。图片识别需要配置视觉模型。
      </p>
    </form>
  );
}

function LeadPage({
  id,
  token,
  version,
  perform,
  busy,
  back,
  openProject,
}: {
  id: string;
  token: string;
  version: number;
  perform: Perform;
  busy: boolean;
  back: () => void;
  openProject: (id: string) => void;
}) {
  const [detail, setDetail] = useState<LeadDetail | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<LeadDetail>("/leads/" + id, token)
      .then((d) => {
        if (live) setDetail(d);
      })
      .catch((e) => setError(e.message));
    return () => {
      live = false;
    };
  }, [id, token, version]);
  if (!detail) return <p>{error || "正在加载…"}</p>;
  return (
    <>
      <button className="back" onClick={back}>
        <ArrowLeft size={16} />
        返回线索列表
      </button>
      <div className="detail-header panel">
        <div>
          <Badge value={detail.lead.status} />
          <h2>{detail.lead.customer_name}</h2>
          <p className="muted">
            {detail.lead.contact || "未填写联系方式"} ·{" "}
            {date(detail.lead.created_at)}
          </p>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            perform(async () => {
              if (detail.project_id) {
                openProject(detail.project_id);
                return;
              }
              const p = await post<Project>(
                "/leads/" + id + "/convert-project",
                token,
                { name: detail.lead.customer_name + "的装修项目" },
              );
              openProject(p.id);
            })
          }
        >
          <FolderKanban size={17} />
          {detail.project_id ? "查看装修项目" : "转为装修项目"}
        </button>
      </div>
      <div className="detail-grid">
        <div>
          <section className="panel">
            <h2>原始需求</h2>
            {detail.intakes.map((i) => (
              <div className="intake-item" key={i.id}>
                <small className="muted">{date(i.created_at)}</small>
                <p className="prewrap">{i.text || "附件资料"}</p>
                {i.asset_ids.length > 0 && (
                  <p className="fine">包含 {i.asset_ids.length} 个附件</p>
                )}
                {detail.assets
                  .filter((a) => i.asset_ids.includes(a.id))
                  .map((a) => (
                    <div key={a.id}>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => perform(() => downloadAsset(a, token))}
                      >
                        {a.filename} · 下载原件
                      </button>
                      {a.parse_note && <p className="note">{a.parse_note}</p>}
                    </div>
                  ))}
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    perform(
                      () => post("/intakes/" + i.id + "/analyze", token),
                      "已整理资料",
                    )
                  }
                >
                  <Sparkles size={16} />
                  AI 整理 / 重试
                </button>
              </div>
            ))}
          </section>
          <section className="panel">
            <h2>客户授权</h2>
            <p className="muted">
              {detail.lead.marketing_consent
                ? "客户已授权使用脱敏资料生成营销草稿。"
                : "客户暂未授权营销用途，项目服务不受影响。"}
            </p>
          </section>
        </div>
        <div>
          {detail.analyses.map((a) => (
            <AnalysisCard
              key={a.id + version}
              analysis={a}
              token={token}
              perform={perform}
              busy={busy}
            />
          ))}
          {!detail.analyses.length && (
            <section className="panel">
              <Empty>点击 AI 整理，提取客户需求和下一步。</Empty>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function AnalysisCard({
  analysis: a,
  token,
  perform,
  busy,
}: {
  analysis: Analysis;
  token: string;
  perform: Perform;
  busy: boolean;
}) {
  const [edit, setEdit] = useState(false),
    [facts, setFacts] = useState<Facts>({ ...emptyFacts, ...a.result_json });
  const data = a.result_json;
  const [profileError, setProfileError] = useState(false);
  const listField = (
    key: "requirements" | "decisions" | "questions",
    title: string,
  ) => (
    <label>
      {title}
      <textarea
        value={facts[key].join("\n")}
        onChange={(e) =>
          setFacts({
            ...facts,
            [key]: e.target.value.split("\n").filter(Boolean),
          })
        }
        placeholder="每行一项"
        rows={3}
      />
    </label>
  );
  return (
    <section className="panel analysis">
      <div className="section-heading">
        <h2>
          <Sparkles size={18} />
          需求整理
        </h2>
        <Badge value={a.status} />
      </div>
      <p className="fine">
        {a.provider === "mock"
          ? "演示规则生成 · 不识别图片"
          : "AI 生成 · 请核对原始资料"}
      </p>
      {a.error && <p className="note">{a.error}</p>}
      {edit ? (
        <div className="form">
          <label>
            摘要
            <textarea
              aria-label="摘要"
              required
              rows={3}
              value={facts.summary}
              onChange={(e) => setFacts({ ...facts, summary: e.target.value })}
            />
          </label>
          {listField("requirements", "客户需求")}
          {listField("decisions", "已确认决定")}
          {listField("questions", "待确认问题")}
          <label>
            客户画像（JSON 对象）
            <textarea
              aria-label="客户画像"
              defaultValue={JSON.stringify(facts.lead_profile, null, 2)}
              onBlur={(e) => {
                try {
                  const v = JSON.parse(e.target.value);
                  if (
                    !v ||
                    Array.isArray(v) ||
                    typeof v !== "object" ||
                    Object.values(v).some((x) => typeof x !== "string")
                  )
                    throw new Error();
                  setFacts({ ...facts, lead_profile: v });
                  e.target.setCustomValidity("");
                  setProfileError(false);
                } catch {
                  e.target.setCustomValidity(
                    "请填写有效的字符串键值 JSON 对象",
                  );
                  e.target.reportValidity();
                  setProfileError(true);
                }
              }}
            />
          </label>
          <label>
            风险（每行一项，默认中等）
            <textarea
              value={facts.risks.map((r) => r.description).join("\n")}
              onChange={(e) =>
                setFacts({
                  ...facts,
                  risks: e.target.value
                    .split("\n")
                    .filter(Boolean)
                    .map((description) => ({
                      description,
                      severity: "medium",
                    })),
                })
              }
            />
          </label>
          <h3>待办建议</h3>
          {facts.tasks.map((t, i) => (
            <div className="form-row" key={i}>
              <input
                aria-label="任务标题"
                value={t.title}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    tasks: facts.tasks.map((x, j) =>
                      j === i ? { ...x, title: e.target.value } : x,
                    ),
                  })
                }
              />
              <input
                aria-label="任务日期"
                type="date"
                value={t.due_date || ""}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    tasks: facts.tasks.map((x, j) =>
                      j === i ? { ...x, due_date: e.target.value || null } : x,
                    ),
                  })
                }
              />
              <input
                aria-label="负责人"
                value={t.owner_role || ""}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    tasks: facts.tasks.map((x, j) =>
                      j === i ? { ...x, owner_role: e.target.value } : x,
                    ),
                  })
                }
              />
              <button
                className="icon-button"
                aria-label="移除任务"
                onClick={() =>
                  setFacts({
                    ...facts,
                    tasks: facts.tasks.filter((_, j) => i !== j),
                  })
                }
              >
                <X size={16} />
              </button>
            </div>
          ))}
          <button
            className="secondary"
            onClick={() =>
              setFacts({
                ...facts,
                tasks: [
                  ...facts.tasks,
                  { title: "", owner_role: "设计师", due_date: null },
                ],
              })
            }
          >
            添加任务
          </button>
          <h3>变更建议</h3>
          {facts.changes.map((c, i) => (
            <div className="form" key={i}>
              <input
                aria-label="变更标题"
                value={c.title}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    changes: facts.changes.map((x, j) =>
                      i === j ? { ...x, title: e.target.value } : x,
                    ),
                  })
                }
              />
              <textarea
                aria-label="变更描述"
                value={c.description}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    changes: facts.changes.map((x, j) =>
                      i === j ? { ...x, description: e.target.value } : x,
                    ),
                  })
                }
              />
              <textarea
                aria-label="变更影响"
                value={c.impact || ""}
                onChange={(e) =>
                  setFacts({
                    ...facts,
                    changes: facts.changes.map((x, j) =>
                      i === j ? { ...x, impact: e.target.value } : x,
                    ),
                  })
                }
              />
              <button
                className="text-button"
                onClick={() =>
                  setFacts({
                    ...facts,
                    changes: facts.changes.filter((_, j) => i !== j),
                  })
                }
              >
                移除变更
              </button>
            </div>
          ))}
          <button
            className="secondary"
            onClick={() =>
              setFacts({
                ...facts,
                changes: [
                  ...facts.changes,
                  { title: "", description: "", impact: null },
                ],
              })
            }
          >
            添加变更
          </button>
        </div>
      ) : (
        <>
          <p className="prewrap summary">
            {data.summary || "请补充人工分析结果。"}
          </p>
          {data.requirements?.length ? (
            <>
              <h3>客户需求</h3>
              <Lines items={data.requirements} />
            </>
          ) : null}
          {data.tasks?.length ? (
            <>
              <h3>下一步</h3>
              {data.tasks.map((t, i) => (
                <div className="suggestion" key={i}>
                  <ClipboardList size={16} />
                  <div>
                    {t.title}
                    <small>{t.owner_role || "待分配"}</small>
                  </div>
                </div>
              ))}
            </>
          ) : null}
          {data.risks?.map((r, i) => (
            <div className="note" key={i}>
              {r.description}
            </div>
          ))}
          {data.changes?.length ? (
            <>
              <h3>变更建议</h3>
              <Lines items={data.changes.map((c) => c.title)} />
            </>
          ) : null}
          {data.questions?.length ? (
            <>
              <h3>待确认问题</h3>
              <Lines items={data.questions} />
            </>
          ) : null}
        </>
      )}
      {a.status !== "approved" && (
        <div className="actions top-space">
          <button className="secondary" onClick={() => setEdit(!edit)}>
            {edit ? "返回预览" : "修改结果"}
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              profileError ||
              (!edit && a.status === "needs_review") ||
              !facts.summary.trim()
            }
            onClick={() =>
              perform(
                () =>
                  post(
                    "/analyses/" + a.id + "/approve",
                    token,
                    edit ? { result: facts } : {},
                  ),
                "已确认资料；关联项目的任务和变更草稿已保存",
              )
            }
          >
            <Check size={17} />
            确认并保存
          </button>
        </div>
      )}
    </section>
  );
}

function ProjectPage({
  id,
  token,
  version,
  perform,
  busy,
  customer,
  back,
}: {
  id: string;
  token: string;
  version: number;
  perform: Perform;
  busy: boolean;
  customer: boolean;
  back: () => void;
}) {
  const [d, setD] = useState<Detail | null>(null),
    [error, setError] = useState(""),
    [importing, setImporting] = useState(false);
  const [changeTitle, setChangeTitle] = useState(""),
    [changeText, setChangeText] = useState("");
  const [section, setSection] = useState("overview");
  const projectTabs = [
    ["overview", "项目概览"],
    ["materials", "沟通与资料"],
    ["tasks", "任务与变更"],
    ["reports", "客户汇报"],
    ["marketing", "营销草稿"],
  ];
  useEffect(() => {
    let live = true;
    api<Detail>("/projects/" + id, token)
      .then((data) => {
        if (live) setD(data);
      })
      .catch((e) => setError(e.message));
    return () => {
      live = false;
    };
  }, [id, token, version]);
  if (!d) return <p>{error || "正在加载…"}</p>;
  const activeTasks = d.tasks.filter((t) => t.status !== "cancelled");
  const done = activeTasks.filter((t) => t.status === "done").length;
  const percent = activeTasks.length
    ? Math.round((done / activeTasks.length) * 100)
    : 0;
  const waiting = d.changes.filter(
    (c) => c.status === "awaiting_customer",
  ).length;
  const review = d.analyses.filter((a) => a.status !== "approved").length;
  const risks = d.analyses
    .filter((a) => a.status === "approved")
    .flatMap((a) => a.result_json.risks || []);
  return (
    <>
      <button className="back" onClick={back}>
        <ArrowLeft size={16} />
        返回项目
      </button>
      <section className="detail-header panel">
        <div>
          <Badge value={d.project.status} />
          <h2>{d.project.name}</h2>
          <p className="muted">{d.project.address || "地址待双方确认"}</p>
        </div>
        <button className="primary" onClick={() => setImporting(true)}>
          <Plus size={17} />
          导入项目沟通
        </button>
      </section>
      {!customer && (
        <nav className="project-tabs" aria-label="项目内导航">
          {projectTabs.map(([key, text]) => (
            <button
              key={key}
              aria-current={section === key ? "page" : undefined}
              className={section === key ? "active" : ""}
              onClick={() => setSection(key)}
            >
              {text}
              {key === "materials" && review > 0 && <span>{review}</span>}
              {key === "tasks" && waiting > 0 && <span>{waiting}</span>}
            </button>
          ))}
        </nav>
      )}
      {!customer && section === "overview" && (
        <div className="project-overview">
          <section className="panel project-progress">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PROJECT SNAPSHOT</p>
                <h2>每一步，都有进展</h2>
              </div>
              <span className="badge">{label(d.project.status)}</span>
            </div>
            <div className="progress-summary">
              <strong>
                {percent}
                <span>%</span>
              </strong>
              <div>
                已完成任务
                <small>
                  {done} / {activeTasks.length} 项 · 不含已取消任务
                </small>
              </div>
            </div>
            <progress max={100} value={percent} aria-label="已完成任务比例" />
            <div className="project-metrics">
              <button onClick={() => setSection("materials")}>
                <strong>{review}</strong>
                <span>
                  待核对资料 <ArrowUpRight size={14} />
                </span>
              </button>
              <button onClick={() => setSection("tasks")}>
                <strong>{waiting}</strong>
                <span>
                  待客户确认 <ArrowUpRight size={14} />
                </span>
              </button>
              <button onClick={() => setSection("reports")}>
                <strong>
                  {d.updates.filter((u) => u.status === "published").length}
                </strong>
                <span>
                  已发布汇报 <ArrowUpRight size={14} />
                </span>
              </button>
            </div>
          </section>
          <section className="panel project-next">
            <div className="section-heading">
              <h2>项目下一步</h2>
              <Clock3 size={18} />
            </div>
            {activeTasks
              .filter((t) => t.status !== "done")
              .slice(0, 3)
              .map((t) => (
                <button
                  className="next-task"
                  key={t.id}
                  onClick={() => setSection("tasks")}
                >
                  <CircleDot size={17} />
                  <span>
                    <strong>{t.title}</strong>
                    <small>
                      {t.owner_role || "待分配"} · {t.due_date || "日期待安排"}
                    </small>
                  </span>
                  <Badge value={t.status} />
                </button>
              ))}
            {!activeTasks.some((t) => t.status !== "done") && (
              <p className="muted">
                {activeTasks.length
                  ? "当前任务已完成，可核对资料或发布进度汇报。"
                  : "尚无已确认任务，先核对客户需求。"}
              </p>
            )}
            <button className="text-button" onClick={() => setSection("tasks")}>
              查看全部任务与变更 <ArrowRight size={16} />
            </button>
          </section>
          <section className="panel project-recent">
            <div className="section-heading">
              <h2>最近沟通</h2>
              <button
                className="text-button"
                onClick={() => setSection("materials")}
              >
                查看全部 <ChevronRight size={15} />
              </button>
            </div>
            {d.intakes.slice(0, 2).map((i) => (
              <div className="recent-intake" key={i.id}>
                <span className="attention-icon sand">
                  <FileText size={18} />
                </span>
                <div>
                  <small>{date(i.created_at)}</small>
                  <p>
                    {i.text || "附件资料"}
                    {i.asset_ids.length > 0 && (
                      <span className="muted">
                        {" "}
                        · {i.asset_ids.length} 个附件
                      </span>
                    )}
                  </p>
                </div>
              </div>
            ))}
            {!d.intakes.length && (
              <p className="muted">暂无项目沟通，点击上方导入资料。</p>
            )}
          </section>
          <section className="panel project-risk">
            <div className="section-heading">
              <h2>已核对的风险</h2>
              <ShieldCheck size={18} />
            </div>
            {risks.length ? (
              <Lines items={risks.map((r) => r.description)} />
            ) : (
              <p className="muted">
                暂无已核对的风险记录。待核对信息请到沟通与资料查看。
              </p>
            )}
            <button
              className="text-button"
              onClick={() => setSection("materials")}
            >
              核对项目资料 <ArrowRight size={16} />
            </button>
          </section>
        </div>
      )}
      <div
        className="detail-grid project-workspace"
        data-section={customer ? "customer" : section}
        hidden={!customer && section === "overview"}
      >
        <div hidden={!customer && !["tasks", "reports"].includes(section)}>
          <section className="panel" hidden={!customer && section !== "tasks"}>
            <div className="section-heading">
              <h2>项目待办</h2>
              <span className="count">
                {d.tasks.filter((t) => t.status === "done").length} /{" "}
                {d.tasks.length}
              </span>
            </div>
            {d.tasks.length ? (
              d.tasks.map((t) => (
                <div className="task-row" key={t.id}>
                  <span className={"task-dot " + t.status}>
                    <Check size={13} />
                  </span>
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.owner_role || "待分配"}
                      {t.due_date ? " · " + t.due_date : ""}
                    </small>
                  </div>
                  {!customer && (
                    <TaskEditor
                      task={t}
                      token={token}
                      perform={perform}
                      busy={busy}
                    />
                  )}{" "}
                  {customer ? (
                    <Badge value={t.status} />
                  ) : (
                    <select
                      aria-label={"状态：" + t.title}
                      disabled={busy}
                      value={t.status}
                      onChange={(e) =>
                        perform(() =>
                          patch("/tasks/" + t.id, token, {
                            status: e.target.value,
                          }),
                        )
                      }
                    >
                      {["todo", "doing", "done", "cancelled"].map((x) => (
                        <option key={x} value={x}>
                          {label(x)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))
            ) : (
              <Empty>工作人员确认资料后，待办会出现在这里。</Empty>
            )}
          </section>
          <section className="panel" hidden={!customer && section !== "tasks"}>
            <div className="section-heading">
              <h2>变更与确认</h2>
              <ClipboardList size={18} />
            </div>
            {d.changes.map((c) => (
              <div className="change-item" key={c.id}>
                <Badge value={c.status} />
                <h3>{c.title}</h3>
                <p>{c.description}</p>
                <p className="note">{c.impact || "费用和工期影响待核对"}</p>
                {customer && c.status === "awaiting_customer" && (
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        perform(
                          () =>
                            patch("/change-requests/" + c.id, token, {
                              status: "confirmed",
                            }),
                          "已确认变更",
                        )
                      }
                    >
                      <Check size={16} />
                      确认
                    </button>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        perform(() =>
                          patch("/change-requests/" + c.id, token, {
                            status: "rejected",
                          }),
                        )
                      }
                    >
                      暂不同意
                    </button>
                  </div>
                )}
                {!customer && ["draft", "requested"].includes(c.status) && (
                  <ChangeReview
                    change={c}
                    token={token}
                    perform={perform}
                    busy={busy}
                  />
                )}
              </div>
            ))}
            <form
              className="form top-space"
              onSubmit={(e) => {
                e.preventDefault();
                perform(async () => {
                  await post("/projects/" + id + "/change-requests", token, {
                    title: changeTitle,
                    description: changeText,
                  });
                  setChangeTitle("");
                  setChangeText("");
                }, "变更申请已保存");
              }}
            >
              <label>
                提出新的变更
                <input
                  required
                  value={changeTitle}
                  maxLength={240}
                  onChange={(e) => setChangeTitle(e.target.value)}
                  placeholder="例如：厨房台面更换材质"
                />
              </label>
              <textarea
                aria-label="变更说明"
                value={changeText}
                maxLength={3000}
                onChange={(e) => setChangeText(e.target.value)}
                placeholder="说明想法、原因或需要确认的内容"
              />
              <button
                className="secondary"
                disabled={busy || !changeTitle.trim()}
              >
                提交变更申请
              </button>
            </form>
          </section>
          <section
            className="panel"
            hidden={!customer && section !== "reports"}
          >
            <div className="section-heading">
              <h2>进度汇报</h2>
              {!customer && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    perform(
                      () => post("/projects/" + id + "/client-updates", token),
                      "进度汇报草稿已生成",
                    )
                  }
                >
                  <FileText size={16} />
                  生成汇报
                </button>
              )}
            </div>
            {d.updates.map((u) => (
              <Report
                key={u.id + version}
                report={u}
                token={token}
                customer={customer}
                perform={perform}
                busy={busy}
              />
            ))}
            {!d.updates.length && (
              <p className="muted">暂无已发布的进度汇报。</p>
            )}
          </section>
        </div>
        <div
          hidden={!customer && !["materials", "marketing"].includes(section)}
        >
          <div hidden={!customer && section !== "materials"}>
            {!customer && (
              <section className="panel project-intakes">
                <h2>项目沟通原文</h2>
                {d.intakes.map((i) => (
                  <div className="intake-item" key={i.id}>
                    <p className="prewrap">{i.text || "附件资料"}</p>
                    {d.assets
                      .filter((a) => i.asset_ids.includes(a.id))
                      .map((a) => (
                        <div key={a.id}>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() =>
                              perform(() => downloadAsset(a, token))
                            }
                          >
                            {a.filename} · 下载原件
                          </button>
                          {a.parse_note && (
                            <p className="note">{a.parse_note}</p>
                          )}
                        </div>
                      ))}
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        perform(
                          () => post("/intakes/" + i.id + "/analyze", token),
                          "沟通已整理，等待人工确认",
                        )
                      }
                    >
                      整理这条沟通 / 重试
                    </button>
                  </div>
                ))}
              </section>
            )}
            {!customer &&
              d.analyses.map((a) => (
                <AnalysisCard
                  key={a.id + version}
                  analysis={a}
                  token={token}
                  perform={perform}
                  busy={busy}
                />
              ))}
          </div>
          <div hidden={!customer && section !== "marketing"}>
            <section className="panel">
              <h2>
                <ShieldCheck size={18} />
                资料与授权
              </h2>
              <p className="muted">
                {d.lead.marketing_consent
                  ? "已授权使用脱敏的已确认资料生成营销草稿。"
                  : "营销用途尚未授权。项目服务不受影响。"}
              </p>
              {customer ? (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    perform(
                      () =>
                        patch("/leads/" + d.lead.id + "/consent", token, {
                          marketing_consent: !d.lead.marketing_consent,
                        }),
                      "授权状态已更新",
                    )
                  }
                >
                  {d.lead.marketing_consent
                    ? "撤回营销授权"
                    : "授权生成营销草稿"}
                </button>
              ) : (
                <>
                  <div className="stack-actions">
                    {["moments", "case_study", "follow_up"].map((type) => (
                      <button
                        className="secondary"
                        disabled={busy || !d.lead.marketing_consent}
                        key={type}
                        onClick={() =>
                          perform(
                            () =>
                              post(
                                "/projects/" + id + "/marketing-drafts",
                                token,
                                { draft_type: type },
                              ),
                            "营销草稿已生成",
                          )
                        }
                      >
                        <Sparkles size={16} />
                        生成{label(type)}
                      </button>
                    ))}
                  </div>
                  <p className="fine">
                    仅使用已确认事实，生成后请核对再复制发布。
                  </p>
                </>
              )}
            </section>
            {!customer &&
              d.marketing_drafts.map((draft) => (
                <DraftCard
                  key={draft.id}
                  draft={draft}
                  token={token}
                  perform={perform}
                  busy={busy}
                />
              ))}
          </div>
        </div>
      </div>
      {importing && (
        <Modal title="导入项目沟通" close={() => setImporting(false)}>
          <IntakeForm
            token={token}
            customer={customer}
            projectId={id}
            perform={perform}
            busy={busy}
            onDone={() => {
              setImporting(false);
              setSection("materials");
            }}
          />
        </Modal>
      )}
    </>
  );
}
function ChangeReview({
  change,
  token,
  perform,
  busy,
}: {
  change: Detail["changes"][0];
  token: string;
  perform: Perform;
  busy: boolean;
}) {
  const [impact, setImpact] = useState(change.impact || "");
  return (
    <div className="form">
      <label>
        核对费用及工期影响
        <textarea
          value={impact}
          onChange={(e) => setImpact(e.target.value)}
          maxLength={1000}
        />
      </label>
      <button
        className="secondary"
        disabled={busy || !impact.trim()}
        onClick={() =>
          perform(
            () =>
              patch("/change-requests/" + change.id, token, {
                status: "awaiting_customer",
                impact,
              }),
            "已提交客户确认",
          )
        }
      >
        提交客户确认
      </button>
    </div>
  );
}
function Report({
  report,
  token,
  customer,
  perform,
  busy,
}: {
  report: Update;
  token: string;
  customer: boolean;
  perform: Perform;
  busy: boolean;
}) {
  const [body, setBody] = useState(report.body);
  return (
    <div className="report">
      <Badge value={report.status} />
      {customer ? (
        <p className="prewrap">{body}</p>
      ) : (
        <>
          <textarea
            aria-label="进度汇报内容"
            rows={9}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <button
            className="secondary"
            disabled={busy || !body.trim()}
            onClick={() =>
              perform(
                () =>
                  patch("/client-updates/" + report.id, token, {
                    body,
                    status: "published",
                  }),
                "汇报已发布到客户项目",
              )
            }
          >
            确认并发布给客户
          </button>
        </>
      )}
    </div>
  );
}
function DraftCard({
  draft,
  token,
  perform,
  busy,
}: {
  draft: Draft;
  token: string;
  perform: Perform;
  busy: boolean;
}) {
  const [title, setTitle] = useState(draft.title),
    [body, setBody] = useState(draft.body),
    [editing, setEditing] = useState(false);
  return (
    <section className="panel draft-card">
      <div className="section-heading">
        <span className="badge">{label(draft.draft_type)}</span>
        <Sparkles size={18} />
      </div>
      {editing ? (
        <div className="form">
          <input
            aria-label="文案标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            aria-label="文案正文"
            rows={9}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      ) : (
        <>
          <h2>{title}</h2>
          <p className="prewrap">{body}</p>
        </>
      )}
      <p className="tags">{draft.tags_json.map((t) => "#" + t).join(" ")}</p>
      <div className="actions">
        <button className="secondary" onClick={() => setEditing(!editing)}>
          {editing ? "返回预览" : "修改文案"}
        </button>
        {editing ? (
          <button
            className="primary"
            disabled={busy || !body.trim() || !title.trim()}
            onClick={() =>
              perform(async () => {
                const saved = await patch<Draft>(
                  "/marketing-drafts/" + draft.id,
                  token,
                  { title, body },
                );
                setTitle(saved.title);
                setBody(saved.body);
                setEditing(false);
              }, "文案已保存")
            }
          >
            保存
          </button>
        ) : (
          <button
            className="primary"
            onClick={() =>
              perform(
                () => navigator.clipboard.writeText(title + "\n\n" + body),
                "已复制，请核对后发布",
              )
            }
          >
            复制草稿
          </button>
        )}
      </div>
    </section>
  );
}
function CustomerPrivacy({
  token,
  perform,
}: {
  token: string;
  perform: Perform;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <section className="panel privacy-card">
      <ShieldCheck size={20} />
      <div>
        <h3>你的资料，由你掌握</h3>
        <p className="muted">
          只处理你主动提交的内容；不会读取微信聊天记录。项目资料用于整理需求和提供装修服务，营销用途单独授权。AI
          服务由部署方配置，正式使用前请确认服务商和存储方式。
        </p>
        <button className="text-button" onClick={() => setConfirm(!confirm)}>
          删除我提交的全部资料
        </button>
        {confirm && (
          <div className="note">
            <p>会删除你的需求、附件及关联项目，无法恢复。</p>
            <button
              className="secondary"
              onClick={() =>
                perform(async () => {
                  await api("/me/data", token, "DELETE");
                  setConfirm(false);
                }, "已删除你的项目资料")
              }
            >
              确认删除全部资料
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

async function downloadAsset(asset: Asset, token: string) {
  const response = await fetch(
    API + "/api/v1/assets/" + asset.id + "/download",
    { headers: { Authorization: "Bearer " + token } },
  );
  if (!response.ok) throw new Error("附件下载失败，请刷新后重试");
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = asset.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function TaskEditor({
  task,
  token,
  perform,
  busy,
}: {
  task: Detail["tasks"][0];
  token: string;
  perform: Perform;
  busy: boolean;
}) {
  const [owner, setOwner] = useState(task.owner_role || ""),
    [due, setDue] = useState(task.due_date || "");
  return (
    <div className="task-editor">
      <input
        aria-label={"负责人：" + task.title}
        maxLength={80}
        value={owner}
        onChange={(e) => setOwner(e.target.value)}
        placeholder="负责人"
      />
      <input
        aria-label={"日期：" + task.title}
        type="date"
        value={due}
        onChange={(e) => setDue(e.target.value)}
      />
      <button
        className="text-button"
        disabled={busy}
        onClick={() =>
          perform(
            () =>
              patch("/tasks/" + task.id, token, {
                owner_role: owner || null,
                due_date: due || null,
              }),
            "任务安排已保存",
          )
        }
      >
        保存安排
      </button>
    </div>
  );
}
function CustomerIntakes({
  token,
  version,
  perform,
  busy,
}: {
  token: string;
  version: number;
  perform: Perform;
  busy: boolean;
}) {
  const [intakes, setIntakes] = useState<Intake[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<{
      lead: Lead;
      analyses: Analysis[];
      assets: Asset[];
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    api<Intake[]>("/me/intakes", token)
      .then(setIntakes)
      .catch((e) => setError(e.message));
  }, [token, version]);
  useEffect(() => {
    if (selected)
      api<typeof detail>("/intakes/" + selected, token)
        .then(setDetail)
        .catch((e) => setError(e.message));
  }, [selected, token, version]);
  return (
    <section className="panel">
      <h2>我提交的需求</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!intakes.length && (
        <p className="muted">暂无需求，可点击上方“提交装修需求”。</p>
      )}
      {intakes.map((i) => (
        <div className="intake-item" key={i.id}>
          <p className="prewrap">{i.text || "附件需求"}</p>
          <small className="muted">
            编号 {i.id} · {date(i.created_at)}
          </small>
          <div className="actions">
            <button
              className="secondary"
              onClick={() => {
                setSelected(i.id);
                setDetail(null);
              }}
            >
              查看结果与授权
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  await post("/intakes/" + i.id + "/analyze", token);
                  setSelected(i.id);
                }, "整理已完成，结果等待工作人员核对")
              }
            >
              AI 整理 / 重试
            </button>
          </div>
        </div>
      ))}
      {selected && detail && (
        <div className="note">
          <h3>需求整理结果</h3>
          {detail.analyses.map((a) => (
            <div key={a.id}>
              <Badge value={a.status} />
              <p className="prewrap">{a.result_json.summary || a.error}</p>
              <Lines items={a.result_json.questions || []} />
            </div>
          ))}
          {detail.assets.map((a) => (
            <p key={a.id}>
              {a.filename}：{a.parse_note || "文字解析完成"}
            </p>
          ))}
          <p>
            {detail.lead.marketing_consent
              ? "你已授权使用脱敏已确认资料生成营销草稿。"
              : "你尚未授权营销，项目服务不受影响。"}
          </p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              perform(
                () =>
                  patch("/leads/" + detail.lead.id + "/consent", token, {
                    marketing_consent: !detail.lead.marketing_consent,
                  }),
                "营销授权已更新",
              )
            }
          >
            {detail.lead.marketing_consent ? "撤回营销授权" : "授权营销草稿"}
          </button>
        </div>
      )}
    </section>
  );
}
