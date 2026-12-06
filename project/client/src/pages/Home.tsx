import { useAuth } from "@/hooks/useAuth";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { AnalysisResponse, analyzeFile, askFile, ColumnMapping, DemandData, evaluateFile, inspectFile, ModelEvaluation, reportFile } from "@/lib/demandApi";
import { Link } from "wouter";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Boxes, BrainCircuit, Check,
  ChevronDown, CircleHelp, Database, Download, FileBarChart2, FileText, Gauge, Layers3,
  LogOut, Menu, PackageCheck, PanelLeftClose, Search, ShieldCheck, Sparkles, TrendingUp,
  Upload, X, Zap,
} from "lucide-react";
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip,
  XAxis, YAxis,
} from "recharts";

type View = "overview" | "dataset" | "trends" | "forecast" | "inventory" | "models" | "assistant" | "reports";
type PendingCsv = { file: File; headers: string[]; preview: string[][]; mapping: ColumnMapping };
const navItems: Array<{ id: View; label: string; icon: typeof BarChart3 }> = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "dataset", label: "Dataset & quality", icon: Database },
  { id: "trends", label: "Sales trends", icon: TrendingUp },
  { id: "forecast", label: "Forecasting", icon: Activity },
  { id: "inventory", label: "Inventory planning", icon: Boxes },
  { id: "models", label: "Model lab", icon: BrainCircuit },
  { id: "assistant", label: "Demand assistant", icon: Sparkles },
  { id: "reports", label: "Reports", icon: FileBarChart2 },
];
const formatCount = (num: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(num);
const dateShort = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;

function Brand() { return <div className="brand-mark"><span className="brand-symbol"><i/><i/><i/><i/></span><span>Demand<span className="brand-iq">IQ</span></span></div>; }

function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const join = trpc.waitlist.join.useMutation({
    onSuccess: () => { setSuccess(true); setMessage("You're on the list. We'll be in touch when DemandIQ is ready."); setEmail(""); },
    onError: error => { setSuccess(false); setMessage(error.message || "Couldn't save your signup. Please try again."); },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault(); setMessage("");
    join.mutate({ email, name: name || undefined });
  };
  return <form className="waitlist-form" onSubmit={submit}>
    <div className="form-fields"><input type="text" maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="Your name (optional)" aria-label="Your name, optional"/><input required type="email" maxLength={320} value={email} onChange={event => setEmail(event.target.value)} placeholder="Work email address" aria-label="Email address"/></div>
    <button className="button button-lime waitlist-submit" type="submit" disabled={join.isPending}>{join.isPending ? "Saving…" : <>Join the waitlist <ArrowRight size={16}/></>}</button>
    {message && <div className={`form-message ${success ? "form-success" : "form-error"}`} role="status">{success && <Check size={15}/>} {message}</div>}
  </form>;
}

function PublicHome({ onOpen }: { onOpen: () => void }) {
  return <div className="landing-page">
    <header className="landing-nav"><Brand/><div className="landing-nav-links"><a href="#platform">Platform</a><a href="#how">How it works</a><a href="#waitlist">Early access</a></div><button className="button button-outline nav-login" onClick={() => startLogin()}>Log in / Sign up <ArrowRight size={15}/></button><button className="button button-icon mobile-only" aria-label="Log in" onClick={() => startLogin()}><ArrowRight size={17}/></button></header>
    <main>
      <section className="hero" id="platform"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot"/> INVENTORY, WITH A CLEARER SIGNAL</div><h1>Know what to order.<br/><span>Before you need it.</span></h1><p className="hero-lede">Turn your sales history into a more confident inventory plan. Explore demand patterns, build forecasts, and bring the next order into focus.</p><div className="hero-actions"><a href="#waitlist" className="button button-lime">Get early access <ArrowRight size={16}/></a><button className="text-button" onClick={onOpen}>Explore the workspace <ArrowRight size={15}/></button></div><div className="hero-proof"><div className="proof-avatars"><span>D</span><span>O</span><span>+</span></div><p>Built for operators who want a signal,<br/>not another spreadsheet.</p></div></div>
        <div className="hero-art" aria-label="Abstract demand trend illustration"><div className="art-topline"><span><i/> DEMAND SIGNAL</span><span>ILLUSTRATIVE PREVIEW</span></div><div className="art-grid"><div className="art-axis"><span>HIGH</span><span>MED</span><span>LOW</span></div><svg viewBox="0 0 570 290" preserveAspectRatio="none" role="img" aria-label="Decorative upward trend line"><defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#c7f36b" stopOpacity=".22"/><stop offset="100%" stopColor="#c7f36b" stopOpacity="0"/></linearGradient></defs><path d="M0 236 C34 222 39 218 68 227 S106 198 133 207 S170 214 201 170 S248 179 272 146 S307 167 336 127 S376 139 403 91 S445 101 476 77 S525 55 570 27 L570 290 L0 290Z" fill="url(#wash)"/><path d="M0 236 C34 222 39 218 68 227 S106 198 133 207 S170 214 201 170 S248 179 272 146 S307 167 336 127 S376 139 403 91 S445 101 476 77 S525 55 570 27" fill="none" stroke="#c7f36b" strokeWidth="3"/></svg><div className="art-label"><span>Signal improving</span><ArrowUpRight size={15}/></div></div><div className="art-footer"><span>PAST DEMAND</span><span>SEASONALITY</span><span>PLANNING HORIZON</span><span>01 — 08</span></div><div className="hero-art-stamp"><Zap size={14}/> PLAN WITH CONTEXT</div></div>
      </section>
      <section className="ticker-strip"><span>DEMAND ISN'T A GUESS</span><i/><span>IT'S A SIGNAL</span><i/><span>READ IT EARLIER</span><i/><span>PLAN WITH CONFIDENCE</span></section>
      <section className="value-section" id="how"><div className="section-intro"><span className="eyebrow">A BETTER KIND OF PLANNING</span><h2>Clarity, from the<br/><em>data you already have.</em></h2></div><div className="value-grid"><article><span className="value-number">01</span><div className="value-icon"><Database size={20}/></div><h3>Start with your history</h3><p>Bring a simple sales CSV. See what is in the file, what needs attention, and where demand is moving.</p></article><article><span className="value-number">02</span><div className="value-icon"><TrendingUp size={20}/></div><h3>Find the useful signal</h3><p>Compare historical demand patterns and use transparent baselines before trusting a forecast.</p></article><article><span className="value-number">03</span><div className="value-icon"><PackageCheck size={20}/></div><h3>Make the next move</h3><p>Translate a demand estimate into a reorder point with your own stock, lead time, and service target.</p></article></div></section>
      <section className="cta-section" id="waitlist"><div><span className="eyebrow"><span className="eyebrow-dot"/> EARLY ACCESS</span><h2>Make the next order<br/>a little less uncertain.</h2><p>Join the early access list and help shape a more grounded way to plan inventory.</p></div><div className="cta-form-wrap"><WaitlistForm/><span className="privacy-note"><ShieldCheck size={14}/> Your signup is stored securely. No spam, just product updates.</span></div></section>
    </main><footer className="landing-footer"><Brand/><span>Forecast thoughtfully. Restock confidently.</span><span>© DemandIQ</span></footer>
  </div>;
}

function EmptyData({ onUpload }: { onUpload: () => void }) { return <div className="empty-data"><div className="empty-icon"><Database size={23}/></div><span className="eyebrow">NO DATASET CONNECTED</span><h3>Your demand story starts with your sales history.</h3><p>Upload a CSV or TSV with a date column and a numeric sales, revenue, or quantity column. Store and product columns are optional; if needed, you can map columns after upload.</p><button className="button button-primary" onClick={onUpload}><Upload size={16}/> Upload a sales file</button><small>Your file is sent securely for analysis and removed after each request.</small></div>; }

function MetricCard({ label, value, note, icon: Icon }: { label: string; value: string; note: string; icon: typeof BarChart3 }) { return <article className="metric-card"><div className="metric-head"><span>{label}</span><span className="metric-icon"><Icon size={17}/></span></div><strong>{value}</strong><small>{note}</small></article>; }

function LandingUpload({ onFile }: { onFile: (event: ChangeEvent<HTMLInputElement>) => void }) { return <label className="upload-empty"><Upload size={16}/> Upload CSV<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={onFile}/></label>; }

function CsvMappingPanel({ pending, onChange, onAnalyze, onCancel }: { pending: PendingCsv; onChange: (mapping: ColumnMapping) => void; onAnalyze: () => void; onCancel: () => void }) {
  const select = (label: string, value: number, key: "date" | "sales" | "store" | "item", optional = false) => <label className="mapping-field">{label}<select value={value} onChange={event => onChange({ ...pending.mapping, [key]: Number(event.target.value) })}>
    {optional && <option value={-1}>Not present</option>}{pending.headers.map((header, index) => <option key={`${key}-${index}`} value={index}>{header}</option>)}
  </select></label>;
  return <section className="panel mapping-panel"><div className="mapping-head"><div><span className="eyebrow">COLUMN MAPPING</span><h2>Match your file to the analysis</h2><p>We couldn’t confidently read the detected columns automatically. Choose the date and numeric demand/sales columns below; store and product are optional.</p></div><button className="button button-icon" onClick={onCancel} aria-label="Close column mapping"><X size={16}/></button></div>
    <div className="mapping-fields">{select("DATE / TIME", pending.mapping.date, "date")}{select("SALES / QUANTITY", pending.mapping.sales, "sales")}<label className="mapping-field">DATE FORMAT<select value={pending.mapping.dateFormat} onChange={event => onChange({ ...pending.mapping, dateFormat: event.target.value as ColumnMapping["dateFormat"] })}><option value="auto">Auto / ISO</option><option value="ymd">YYYY-MM-DD</option><option value="mdy">MM/DD/YYYY</option><option value="dmy">DD/MM/YYYY</option></select></label>{select("STORE (OPTIONAL)", pending.mapping.store, "store", true)}{select("PRODUCT (OPTIONAL)", pending.mapping.item, "item", true)}</div>
    <div className="mapping-preview"><strong>FILE PREVIEW</strong><div className="mapping-table-scroll"><table><thead><tr>{pending.headers.map((header, i) => <th key={i}>{header}</th>)}</tr></thead><tbody>{pending.preview.map((row, ri) => <tr key={ri}>{pending.headers.map((_, ci) => <td key={ci}>{row[ci] || "—"}</td>)}</tr>)}</tbody></table></div></div>
    <div className="mapping-actions"><button className="button button-quiet" onClick={onCancel}>Cancel</button><button className="button button-primary" onClick={onAnalyze}><Activity size={15}/> Analyze mapped data</button></div>
  </section>;
}

export default function Home() {
  const auth = useAuth();
  const saved = trpc.progress.get.useQuery(undefined, { enabled: auth.isAuthenticated, retry: false });
  const saveProgress = trpc.progress.save.useMutation();
  const hydrated = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [modelRun, setModelRun] = useState<(ModelEvaluation & { store: string; item: string; forecast: AnalysisResponse["analysis"]["forecast"] }) | null>(null);
  const [modelRunError, setModelRunError] = useState("");
  const [pendingCsv, setPendingCsv] = useState<PendingCsv | null>(null);
  const [view, setView] = useState<View>("overview");
  const [store, setStore] = useState("");
  const [item, setItem] = useState("");
  const [horizon, setHorizon] = useState(7);
  const [stock, setStock] = useState(0);
  const [leadDays, setLeadDays] = useState(7);
  const [service, setService] = useState(1.65);
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantAnswer, setAssistantAnswer] = useState("");
  const [fileError, setFileError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [savedAt, setSavedAt] = useState("");

  useEffect(() => {
    if (!auth.isAuthenticated) { hydrated.current = false; return; }
    if (!saved.isSuccess || hydrated.current) return;
    const state = saved.data;
    if (state) {
      const nextView = state.view;
      if (typeof nextView === "string" && navItems.some(entry => entry.id === nextView)) setView(nextView as View);
      if (typeof state.store === "string") setStore(state.store);
      if (typeof state.item === "string") setItem(state.item);
      if (typeof state.horizon === "number" && [7, 14, 30].includes(state.horizon)) setHorizon(state.horizon);
      if (typeof state.stock === "number") setStock(Math.max(0, state.stock));
      if (typeof state.leadDays === "number") setLeadDays(Math.min(365, Math.max(1, state.leadDays)));
      if (typeof state.service === "number" && [1.28, 1.65, 2.33].includes(state.service)) setService(state.service);
    }
    hydrated.current = true;
  }, [auth.isAuthenticated, saved.data, saved.isSuccess]);

  useEffect(() => {
    if (!auth.isAuthenticated || !hydrated.current) return;
    const timer = window.setTimeout(() => {
      saveProgress.mutate({ view, store, item, horizon, stock, leadDays, service });
      setSavedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [auth.isAuthenticated, view, store, item, horizon, stock, leadDays, service]);

  const analyzeUpload = async (file: File, nextMapping: ColumnMapping, headers: string[]) => {
    setForecastLoading(true); setFileError("");
    try {
      const result = await analyzeFile(file, nextMapping, headers, { horizon, stock, leadDays, service });
      setData(result); setSourceFile(file); setMapping(nextMapping); setModelRun(null); setPendingCsv(null);
      setStore(result.stores[0] || "All stores"); setItem(result.items[0] || "All products"); setView("overview");
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Could not analyze this file.");
      if (error instanceof Error && /column|mapping|date|sales/i.test(error.message)) setPendingCsv({ file, headers, preview: [], mapping: nextMapping });
    } finally { setForecastLoading(false); }
  };
  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
    setFileError(""); setSourceFile(file);
    try {
      const scan = await inspectFile(file);
      await analyzeUpload(file, scan.suggested, scan.headers);
      if (scan.suggested.date < 0 || scan.suggested.sales < 0) setPendingCsv({ file, headers: scan.headers, preview: scan.preview, mapping: scan.suggested });
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "This file could not be read.");
      try { const scan = await inspectFile(file); setPendingCsv({ file, headers: scan.headers, preview: scan.preview, mapping: scan.suggested }); }
      catch { setPendingCsv(null); }
    }
  };
  const applyColumnMapping = () => {
    if (!pendingCsv) return;
    setMapping(pendingCsv.mapping);
    void analyzeUpload(pendingCsv.file, pendingCsv.mapping, pendingCsv.headers);
  };
  const uploadClick = () => fileInput.current?.click();
  const activeStore = data ? (data.stores.includes(store) ? store : data.stores[0]) : "";
  const activeItem = data ? (data.items.includes(item) ? item : data.items[0]) : "";
  const storeLabel = activeStore === "All stores" ? activeStore : `Store ${activeStore}`;
  const itemLabel = activeItem === "All products" ? activeItem : `Item ${activeItem}`;
  const series = data?.series || [];
  const fullSeries = series;
  const currentModelRun = modelRun && modelRun.store === activeStore && modelRun.item === activeItem ? modelRun : null;
  const forecast = currentModelRun?.forecast || data?.analysis.forecast || { mean: 0, deviation: 0, points: [] };
  useEffect(() => {
    if (!data || !sourceFile || !mapping) return;
    const a = data.analysis;
    const mismatch = a.selection.store !== activeStore || a.selection.item !== activeItem || a.forecast.horizon_days !== horizon ||
      Boolean(a.inventory && (a.inventory.current_stock !== stock || a.inventory.lead_days !== leadDays || a.inventory.service_level_z !== service));
    if (!mismatch) return;
    const timer = window.setTimeout(() => {
      setForecastLoading(true);
      analyzeFile(sourceFile, mapping, data.headers, { store: activeStore, item: activeItem, horizon, stock, leadDays, service })
        .then(setData).catch(error => setFileError(error instanceof Error ? error.message : "Could not refresh analysis."))
        .finally(() => setForecastLoading(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [data, sourceFile, mapping, activeStore, activeItem, horizon, stock, leadDays, service]);
  const runModelEvaluation = async () => {
    if (!sourceFile || !mapping) return;
    setModelRunError("");
    try {
      const result = await evaluateFile(sourceFile, mapping, data!.headers, activeStore, activeItem, horizon);
      setModelRun({ ...result.evaluation, store: activeStore, item: activeItem, forecast: result.forecast });
    } catch (error) { setModelRun(null); setModelRunError(error instanceof Error ? error.message : "Model evaluation failed."); }
  };
  const totalInHorizon = forecast.points.reduce((sum, point) => sum + point.sales, 0);
  const inventoryResult = data?.analysis.inventory;
  const safetyStock = inventoryResult?.safety_stock ?? 0;
  const reorderPoint = inventoryResult?.reorder_point ?? 0;
  const recommendedOrder = inventoryResult?.recommended_order ?? 0;
  const stockRisk = inventoryResult?.status ?? "Low";
  const topStore = data?.analysis.dataset.top_stores?.[0];
  const topItem = data?.analysis.dataset.top_products?.[0];
  const topItems: Array<{ name: string; sales: number }> = data?.analysis.dataset.top_products || [];
  const chartRows = data?.daily.slice(-90) || [];
  const chartForecast = [...series.slice(-28).map(point => ({ date: point.date, actual: point.sales, forecast: undefined as number | undefined })), ...forecast.points.map(point => ({ date: point.date, actual: undefined as number | undefined, forecast: point.sales }))];

  const askAssistant = async (event: FormEvent) => {
    event.preventDefault();
    if (!assistantQuestion.trim() || !sourceFile || !mapping || !data) return;
    setAssistantLoading(true);
    try {
      const answer = await askFile(sourceFile, mapping, data.headers, assistantQuestion, activeStore, activeItem, horizon, stock, leadDays, service);
      setAssistantAnswer(answer.answer);
    } catch (error) { setAssistantAnswer(error instanceof Error ? error.message : "Assistant request failed."); }
    finally { setAssistantLoading(false); }
  };
  const exportReport = async () => {
    if (!sourceFile || !mapping || !data) return;
    try {
      const report = await reportFile(sourceFile, mapping, data.headers, { store: activeStore, item: activeItem, horizon, stock, leadDays, service, model: currentModelRun?.bestModel });
      const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = "demandiq-demand-report.json"; link.click(); URL.revokeObjectURL(url);
    } catch (error) { setFileError(error instanceof Error ? error.message : "Report export failed."); }
  };

  if (!auth.loading && !auth.user) return <PublicHome onOpen={() => startLogin()}/>;

  const title = navItems.find(entry => entry.id === view)?.label || "Overview";
  return <div className="app-shell">
    <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}><div className="sidebar-brand"><Brand/><button className="button button-icon sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={18}/></button></div><div className="workspace-label">WORKSPACE <ChevronDown size={13}/></div><nav className="side-nav" aria-label="Workspace navigation">{navItems.map(entry => <button key={entry.id} className={`side-nav-item ${view === entry.id ? "active" : ""}`} onClick={() => { setView(entry.id); setSidebarOpen(false); }}><entry.icon size={17}/><span>{entry.label}</span>{entry.id === "overview" && data && <span className="nav-live-dot"/>}</button>)}</nav><div className="sidebar-bottom"><div className={`data-status ${data ? "data-status-ready" : ""}`}><span className="status-dot"/><span>{data ? "Dataset connected" : "No dataset loaded"}</span></div>{auth.user?.role === "admin" && <Link href="/admin" className="side-nav-item admin-link"><ShieldCheck size={17}/><span>Waitlist admin</span></Link>}<button className="user-card" onClick={() => void auth.logout()}><span className="user-avatar">{(auth.user?.name || auth.user?.email || "D").slice(0, 1).toUpperCase()}</span><span className="user-meta"><strong>{auth.user?.name || "Account"}</strong><small>{auth.user?.email || "Signed in"}</small></span><LogOut size={15}/></button></div></aside>
    {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"/>}
    <main className="workspace-main"><header className="workspace-topbar"><button className="button button-icon menu-trigger" aria-label="Open menu" onClick={() => setSidebarOpen(true)}><Menu size={19}/></button><div className="breadcrumb"><span>WORKSPACE</span><span>/</span><strong>{title}</strong></div><div className="topbar-right"><span className="saved-indicator"><span className="saved-dot"/>{saveProgress.isPending ? "Saving" : savedAt ? `Saved ${savedAt}` : saved.isLoading ? "Loading account" : "Account synced"}</span><label className="upload-empty top-upload"><Upload size={15}/> Load data<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={chooseFile}/></label><button className="button button-icon" title="Help" aria-label="Help" onClick={() => setView("assistant")}><CircleHelp size={18}/></button></div></header>
      <div className="workspace-content"><div className="page-title-row"><div><span className="eyebrow">{data ? `DATA · ${data.filename}` : "DEMAND INTELLIGENCE"}</span><h1>{view === "overview" ? "Demand overview" : title}</h1><p>{data ? `Actual sales history from ${dateShort(data.minDate)} to ${dateShort(data.maxDate)} · ${formatCount(data.rowCount)} valid rows` : "A grounded workspace for understanding demand and planning inventory."}</p></div>{data && <button className="button button-outline change-data" onClick={uploadClick}><Upload size={15}/> Replace dataset</button>}</div>
      <input className="hidden-input" ref={fileInput} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={chooseFile}/>
      {fileError && <div className="inline-error"><X size={15}/>{fileError}<button aria-label="Dismiss" onClick={() => setFileError("")}><X size={14}/></button></div>}
      {pendingCsv && <CsvMappingPanel pending={pendingCsv} onChange={mapping => setPendingCsv(current => current ? { ...current, mapping } : current)} onAnalyze={applyColumnMapping} onCancel={() => { setPendingCsv(null); setFileError(""); }}/ >}
      {!data ? <><EmptyData onUpload={uploadClick}/><div className="workspace-note"><span className="note-icon"><FileText size={15}/></span><p><strong>Dataset-first, by design.</strong> DemandIQ does not invent business metrics. Upload a sales file to unlock data-backed views. A date and numeric sales/quantity column are required; store and product fields are optional.</p></div><WorkspacePreview /></> : <>
      {view === "overview" && <div className="view-stack"><div className="metric-grid"><MetricCard label="VALID SALES ROWS" value={formatCount(data.rowCount)} note={`${formatCount(data.skippedRows)} rows skipped during validation`} icon={Database}/><MetricCard label={`RECORDED ${data.measureLabel.toUpperCase()}`} value={formatCount(data.totalSales)} note="Sum of uploaded sales values" icon={Boxes}/><MetricCard label="STORES · PRODUCTS" value={`${data.stores.length} · ${data.items.length}`} note="Distinct values found in this file" icon={Layers3}/><MetricCard label="DATA COVERAGE" value={`${dateShort(data.minDate)} — ${dateShort(data.maxDate)}`} note="Earliest to latest valid date" icon={Activity}/></div><div className="dashboard-grid"><section className="panel sales-panel"><div className="panel-heading"><div><span className="eyebrow">ACTUAL SALES</span><h2>Daily demand, at a glance</h2></div><span className="panel-badge"><i/> Uploaded data</span></div><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartRows}><defs><linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#b9e86c" stopOpacity={0.32}/><stop offset="95%" stopColor="#b9e86c" stopOpacity={0.02}/></linearGradient></defs><CartesianGrid vertical={false} stroke="#e8ebe6" strokeDasharray="3 4"/><XAxis dataKey="date" tickFormatter={dateShort} tickLine={false} axisLine={false} minTickGap={45} tick={{ fill: "#859087", fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} width={42} tick={{ fill: "#859087", fontSize: 11 }}/><ChartTooltip labelFormatter={value => dateShort(String(value))} formatter={value => [`${formatCount(Number(value))} ${data.measureLabel}`, "Recorded sales"]}/><Area type="monotone" dataKey="sales" stroke="#779c3c" strokeWidth={2.4} fill="url(#salesFill)"/></AreaChart></ResponsiveContainer></div><div className="chart-footnote"><span>Showing the latest {chartRows.length} dates with recorded sales</span><span>Actuals only</span></div></section><section className="panel leaders-panel"><div className="panel-heading"><div><span className="eyebrow">HISTORICAL RANKING</span><h2>Top products</h2></div><button className="mini-link" onClick={() => setView("trends")}>Explore <ArrowRight size={14}/></button></div>{topItems.slice(0, 5).map((entry, index) => { const pct = topItems[0]?.sales ? entry.sales / topItems[0].sales * 100 : 0; return <div className="leader-row" key={entry.name}><span className="leader-rank">0{index + 1}</span><div className="leader-name"><span>Item {entry.name}</span><div className="leader-bar"><i style={{ width: `${pct}%` }}/></div></div><strong>{formatCount(entry.sales)}</strong></div>; })}<p className="panel-caption">Sorted by total recorded sales. Not a forecast.</p></section></div><div className="workspace-note"><span className="note-icon"><Zap size={15}/></span><p><strong>Next step:</strong> choose a store and product in Model Lab, then run the chronological evaluation to compare methods and carry the validation-selected method into Forecasting.</p><button className="mini-link" onClick={() => setView("forecast")}>Open forecast <ArrowRight size={14}/></button></div></div>}
      {view === "dataset" && <div className="view-stack"><div className="dataset-hero panel"><div className="dataset-file-icon"><FileText size={23}/></div><div><span className="eyebrow">SOURCE FILE</span><h2>{data.filename}</h2><p>Processed by the Python demand-analysis service; source files are not retained after each request.</p></div><span className="data-quality-pill"><Check size={14}/> Parsed</span></div><div className="metric-grid"><MetricCard label="VALID ROWS" value={formatCount(data.rowCount)} note="Rows used in summaries" icon={Database}/><MetricCard label="SKIPPED ROWS" value={formatCount(data.skippedRows)} note="Invalid or incomplete values" icon={Search}/><MetricCard label="REPEATED KEYS" value={formatCount(data.duplicateKeys)} note="Repeated date · store · item keys; summed" icon={Layers3}/><MetricCard label="DATE RANGE" value={`${data.minDate} — ${data.maxDate}`} note="From valid records" icon={Activity}/></div><section className="panel data-details"><div className="panel-heading"><div><span className="eyebrow">VALIDATION SUMMARY</span><h2>What we found</h2></div></div><div className="detail-grid"><div><span>Stores</span><strong>{data.stores.length}</strong><small>{data.stores.slice(0, 12).join(", ")}{data.stores.length > 12 ? "…" : ""}</small></div><div><span>Products</span><strong>{data.items.length}</strong><small>{data.items.slice(0, 12).join(", ")}{data.items.length > 12 ? "…" : ""}</small></div><div><span>Total sales</span><strong>{formatCount(data.totalSales)}</strong><small>Non-negative sales values only</small></div><div><span>Data source</span><strong>CSV upload</strong><small>Mapped fields: {data.dateColumn} · {data.salesColumn}</small></div></div><div className="data-honesty"><Database size={16}/><p>This summary validates mapped dates, optional store/product fields, and numeric non-negative values. Repeated date/store/product keys are surfaced and summed, not silently deduplicated.</p></div></section></div>}
      {view === "trends" && <div className="view-stack"><section className="panel trend-panel"><div className="panel-heading"><div><span className="eyebrow">MONTHLY ACTUALS</span><h2>Recorded demand by month</h2></div><span className="panel-badge"><i/> {data.monthly.length} periods</span></div><div className="chart-area chart-tall"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.monthly}><CartesianGrid vertical={false} stroke="#e8ebe6" strokeDasharray="3 4"/><XAxis dataKey="month" tickLine={false} axisLine={false} minTickGap={30} tick={{ fill: "#859087", fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} width={42} tick={{ fill: "#859087", fontSize: 11 }}/><ChartTooltip formatter={value => [`${formatCount(Number(value))} ${data.measureLabel}`, "Recorded sales"]}/><Line type="monotone" dataKey="sales" stroke="#76983f" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }}/></LineChart></ResponsiveContainer></div><p className="panel-caption">Monthly totals are computed from valid uploaded rows. A rise or fall is descriptive, not causal.</p></section><section className="panel"><div className="panel-heading"><div><span className="eyebrow">STORE COMPARISON</span><h2>Recorded sales by store</h2></div></div><div className="bar-list">{Object.entries(data.storeTotals).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, sales], index, array) => <div className="bar-list-row" key={name}><span>{name === "All stores" ? name : `Store ${name}`}</span><div className="bar-track"><i style={{ width: `${array[0]?.[1] ? sales / array[0][1] * 100 : 0}%` }}/></div><strong>{formatCount(sales)}</strong></div>)}</div></section></div>}
      {view === "forecast" && <div className="view-stack"><div className="filter-bar panel"><label>Store<select value={activeStore} onChange={event => setStore(event.target.value)}>{data.stores.map(value => <option key={value} value={value}>{value === "All stores" ? value : `Store ${value}`}</option>)}</select></label><label>Product<select value={activeItem} onChange={event => setItem(event.target.value)}>{data.items.map(value => <option key={value} value={value}>{value === "All products" ? value : `Item ${value}`}</option>)}</select></label><label>Horizon<select value={horizon} onChange={event => setHorizon(Number(event.target.value))}><option value={7}>Next 7 days</option><option value={14}>Next 14 days</option><option value={30}>Next 30 days</option></select></label></div><div className="forecast-summary"><div><span className="eyebrow">{currentModelRun ? "VALIDATION-SELECTED MODEL" : "TRANSPARENT BASELINE"}</span><strong>{formatCount(totalInHorizon)} <small>{data.measureLabel}</small></strong><p>{currentModelRun ? currentModelRun.scores[0].label : "up to 7 latest valid observations"} × {horizon} forecast days</p></div><div><span className="eyebrow">DAILY AVERAGE</span><strong>{formatCount(forecast.mean)} <small>{data.measureLabel} / day</small></strong><p>{currentModelRun ? "Average of selected method's projected values" : "From up to 7 latest valid observations; gaps are not assumed to be zero"}</p></div><div className="baseline-tag"><Activity size={16}/> {currentModelRun ? "EVALUATED METHOD" : "SIMPLE BASELINE"}<br/><small>{currentModelRun ? currentModelRun.scores[0].label : "7-observation baseline"}</small></div></div><section className="panel"><div className="panel-heading"><div><span className="eyebrow">HISTORICAL + FORECAST</span><h2>{storeLabel} · {itemLabel}</h2></div><span className="panel-badge">{horizon}-day horizon</span></div><div className="chart-area chart-tall"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartForecast}><CartesianGrid vertical={false} stroke="#e8ebe6" strokeDasharray="3 4"/><XAxis dataKey="date" tickFormatter={dateShort} tickLine={false} axisLine={false} minTickGap={36} tick={{ fill: "#859087", fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} width={42} tick={{ fill: "#859087", fontSize: 11 }}/><ChartTooltip labelFormatter={v => dateShort(String(v))} formatter={(value, name) => [`${formatCount(Number(value))} ${data.measureLabel}`, name === "actual" ? "Historical actual" : currentModelRun ? "Evaluated-method estimate" : "Baseline estimate"]}/><Line connectNulls={false} dataKey="actual" stroke="#718e49" strokeWidth={2.3} dot={false}/><Line connectNulls dataKey="forecast" stroke="#c58a43" strokeWidth={2.3} strokeDasharray="6 5" dot={false}/></LineChart></ResponsiveContainer></div><div className="legend-row"><span><i className="legend-actual"/>Historical actual</span><span><i className="legend-forecast"/>{currentModelRun ? currentModelRun.scores[0].label : "7-observation-mean baseline"}</span></div></section><div className="method-note"><Zap size={16}/><p><strong>Method:</strong> {currentModelRun ? `${currentModelRun.scores[0].label} was selected by chronological holdout for this store/product.` : "The daily estimate repeats the mean of up to the latest seven valid observations."} Missing dates are not assumed to be zero. This forecast does not model promotions, stockouts, or uncertainty, and is not a guarantee of future demand.</p></div></div>}
      {view === "inventory" && (data.measureLabel !== "units" ? <div className="method-note"><Zap size={16}/><p><strong>Inventory planning needs a quantity measure.</strong> The selected target is “{data.measureLabel}”, not stock units. Upload again and map a units/quantity column before using reorder recommendations.</p></div> : <div className="view-stack"><div className="filter-bar panel"><label>Store<select value={activeStore} onChange={event => setStore(event.target.value)}>{data.stores.map(value => <option key={value} value={value}>{value === "All stores" ? value : `Store ${value}`}</option>)}</select></label><label>Product<select value={activeItem} onChange={event => setItem(event.target.value)}>{data.items.map(value => <option key={value} value={value}>{value === "All products" ? value : `Item ${value}`}</option>)}</select></label><label>Forecast horizon<select value={horizon} onChange={event => setHorizon(Number(event.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select></label></div><section className="panel inventory-panel"><div className="panel-heading"><div><span className="eyebrow">YOUR OPERATING INPUTS</span><h2>Build a reorder signal</h2><p>Stock and supplier details come from you, not the sales file.</p></div><span className={`risk-pill risk-${stockRisk.toLowerCase()}`}>{stockRisk === "Low" ? "IN RANGE" : stockRisk === "Watch" ? "NEAR REORDER" : "REORDER SIGNAL"}</span></div><div className="inventory-inputs"><label>Current stock<input type="number" min="0" value={stock} onChange={event => setStock(Math.max(0, Number(event.target.value)))}/><small>Units currently available</small></label><label>Lead time<input type="number" min="1" max="365" value={leadDays} onChange={event => setLeadDays(Math.min(365, Math.max(1, Number(event.target.value))))}/><small>Days between order and delivery</small></label><label>Service level<select value={service} onChange={event => setService(Number(event.target.value))}><option value={1.28}>90% · balanced</option><option value={1.65}>95% · standard</option><option value={2.33}>99% · high coverage</option></select><small>Z-score safety factor</small></label></div><div className="inventory-results"><div><span>FORECAST DAILY MEAN</span><strong>{formatCount(forecast.mean)} <small>units</small></strong></div><div><span>SAFETY STOCK</span><strong>{formatCount(safetyStock)} <small>units</small></strong></div><div><span>REORDER POINT</span><strong>{formatCount(reorderPoint)} <small>units</small></strong></div><div className="order-result"><span>RECOMMENDED ORDER</span><strong>{recommendedOrder} <small>units</small></strong></div></div><p className="inventory-formula">Planning formula: reorder point = daily baseline × lead time + z × recent daily standard deviation × √lead time. Order quantity here only raises stock to the reorder point; it excludes open purchase orders, pack sizes, budget, and supplier constraints.</p></section></div>)}
      {view === "models" && <div className="view-stack"><div className="filter-bar panel"><label>Store<select value={activeStore} onChange={event => setStore(event.target.value)}>{data.stores.map(value => <option key={value} value={value}>{value === "All stores" ? value : `Store ${value}`}</option>)}</select></label><label>Product<select value={activeItem} onChange={event => setItem(event.target.value)}>{data.items.map(value => <option key={value} value={value}>{value === "All products" ? value : `Item ${value}`}</option>)}</select></label></div><section className="panel model-run-panel"><div className="model-run-head"><div><span className="eyebrow">MODEL LAB · CHRONOLOGICAL VALIDATION + TEST</span><h2>Compare forecasts against unseen observations.</h2><p>Uses {storeLabel} · {itemLabel} from {data.filename}. Earlier observations train each method, validation selects the method, and a later untouched test window reports performance.</p></div><button className="button button-primary" onClick={() => void runModelEvaluation()}><Activity size={15}/> Run evaluation</button></div>{modelRunError && <div className="inline-error"><X size={15}/>{modelRunError}</div>}{currentModelRun ? <><div className="model-eval-summary"><div><span>TRAIN OBSERVATIONS</span><strong>{currentModelRun.trainCount.toLocaleString()}</strong></div><div><span>VALIDATION OBSERVATIONS</span><strong>{currentModelRun.validationCount.toLocaleString()}</strong></div><div><span>TEST OBSERVATIONS</span><strong>{currentModelRun.testCount.toLocaleString()}</strong></div><div><span>SELECTED ON VALIDATION</span><strong>{currentModelRun.scores[0].label}</strong></div></div><div className="mapping-table-scroll model-score-scroll"><table><thead><tr><th>FORECAST METHOD</th><th>VALIDATION WAPE ↓</th><th>TEST MAE ↓</th><th>TEST RMSE ↓</th><th>TEST WAPE ↓</th><th>TEST BIAS</th></tr></thead><tbody>{currentModelRun.scores.map((score, index) => <tr key={score.name} className={index === 0 ? "model-score-best" : ""}><td>{score.label}{index === 0 && <strong className="model-best-pill">VALIDATION WINNER</strong>}</td><td>{score.validationWape === null ? "—" : `${score.validationWape.toFixed(1)}%`}</td><td>{formatCount(score.mae)}</td><td>{formatCount(score.rmse)}</td><td>{score.wape === null ? "—" : `${score.wape.toFixed(1)}%`}</td><td>{formatCount(score.bias)}</td></tr>)}</tbody></table></div><p className="panel-caption">Validation window: {currentModelRun.validationStart} — {currentModelRun.validationEnd}; untouched test window: {currentModelRun.testStart} — {currentModelRun.testEnd}. Validation WAPE chooses the method (RMSE when actual totals are zero); MAE/RMSE/WAPE/bias are measured only on the later test window. Positive bias means over-forecasting.</p></> : <div className="model-run-empty"><BrainCircuit size={22}/><p>Run the evaluation to compare implemented methods: Random Forest, Ridge regression, and XGBoost.</p></div>}</section><div className="method-note"><Database size={16}/><p><strong>How to interpret this:</strong> this is an honest rolling one-step holdout, not a guarantee of future accuracy. It evaluates valid observed dates only; missing dates are never filled with zero. The three compared methods are Random Forest, Ridge regression, and XGBoost; validation chooses among them for this series. The validation-selected method is used in Forecasting for this same store/product selection.</p></div></div>}
      {view === "assistant" && <div className="assistant-layout"><section className="panel assistant-panel"><div className="assistant-head"><div className="assistant-badge"><Sparkles size={20}/></div><div><span className="eyebrow">GROUNDED IN YOUR FILE</span><h2>Demand assistant</h2><p>Answers are calculated from your uploaded records and current settings.</p></div><span className="rule-based">LIVE DATA · RULE-BASED</span></div><div className="assistant-examples"><span>TRY ASKING</span><button onClick={() => setAssistantQuestion("Which product has the highest demand?")}>Which product has the highest demand?</button><button onClick={() => setAssistantQuestion("Show monthly sales trends")}>Show monthly sales trends</button><button onClick={() => setAssistantQuestion("Forecast this item for next days")}>Forecast this item</button></div><form className="assistant-form" onSubmit={askAssistant}><input value={assistantQuestion} onChange={event => setAssistantQuestion(event.target.value)} placeholder="Ask about demand, stores, or inventory…" aria-label="Ask the demand assistant"/><button className="button button-primary" type="submit"><ArrowRight size={17}/><span className="sr-only">Ask</span></button></form>{assistantLoading && <p>Analyzing uploaded data…</p>}{assistantAnswer && <div className="assistant-answer"><span className="assistant-answer-label"><Sparkles size={14}/> ANSWER</span><p>{assistantAnswer}</p></div>}<div className="assistant-disclaimer"><ShieldCheck size={14}/> Responses use uploaded data and transparent rules. Not an external AI-generated prediction.</div></section><aside className="panel assistant-context"><span className="eyebrow">CURRENT CONTEXT</span><h3>Analysis scope</h3><div><span>Dataset</span><strong>{data.filename}</strong></div><div><span>Store / item</span><strong>{activeStore} / {activeItem}</strong></div><div><span>History</span><strong>{data.rowCount.toLocaleString()} rows</strong></div><div><span>Forecast method</span><strong>{currentModelRun?.scores[0].label || "7-observation mean"}</strong></div></aside></div>}
      {view === "reports" && <div className="view-stack"><section className="panel report-card"><div className="report-icon"><FileBarChart2 size={23}/></div><div className="report-copy"><span className="eyebrow">DEMAND SNAPSHOT</span><h2>Export a clear record of this analysis.</h2><p>Download a JSON summary of the uploaded data profile, selected forecast method, and inventory inputs. No model results are included unless evaluated.</p><button className="button button-primary" onClick={exportReport}><Download size={16}/> Download report</button></div><div className="report-meta"><span>INCLUDES</span><small>File provenance</small><small>Data quality counts</small><small>Forecast assumptions</small><small>Inventory formula inputs</small></div></section></div>}
      </>}
      <footer className="workspace-footer"><span>DEMANDIQ <i/> DATA-INFORMED, NOT DATA-INVENTED</span><span>{auth.user?.email || "Signed in"}</span></footer></div>
    </main>
  </div>;
}

function WorkspacePreview() {
  return <div className="preview-teaser"><div><span className="eyebrow">YOUR WORKSPACE</span><h2>One place to follow the signal.</h2><p>Upload data to unlock real demand summaries, trend views, a baseline forecast, and inventory planning tools.</p></div><div className="preview-modules"><div><BarChart3 size={16}/><span>Demand overview</span><ArrowRight size={14}/></div><div><Activity size={16}/><span>Time-series baseline</span><ArrowRight size={14}/></div><div><Boxes size={16}/><span>Reorder planning</span><ArrowRight size={14}/></div></div></div>;
}
