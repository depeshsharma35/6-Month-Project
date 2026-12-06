import { trpc } from "@/lib/trpc";
import { startLogin } from "@/const";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Download, LockKeyhole, LogOut, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "wouter";

function downloadCsv(rows: Array<{ email: string; name: string | null; source: string; createdAt: Date }>) {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const content = ["Email,Name,Source,Signed up at", ...rows.map(row => [row.email, row.name || "", row.source, new Date(row.createdAt).toISOString()].map(escape).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = "demandiq-waitlist.csv"; link.click(); URL.revokeObjectURL(url);
}

export default function Admin() {
  const auth = useAuth();
  const [filter, setFilter] = useState("");
  const waitlist = trpc.admin.waitlist.useQuery(undefined, { enabled: auth.user?.role === "admin", retry: false });
  const rows = useMemo(() => (waitlist.data || []).filter(row => `${row.email} ${row.name || ""}`.toLowerCase().includes(filter.toLowerCase())), [waitlist.data, filter]);

  return <div className="admin-shell">
    <header className="admin-topbar"><Link href="/" className="brand-mark"><span className="brand-symbol"><i/><i/><i/><i/></span><span>Demand<span className="brand-iq">IQ</span></span></Link><Link href="/" className="back-link"><ArrowLeft size={16}/> Back to workspace</Link></header>
    {auth.loading ? <div className="admin-state">Checking account access…</div> : !auth.user ? <div className="admin-state"><LockKeyhole size={25}/><h1>Sign in to continue</h1><p>The waitlist is visible to DemandIQ administrators only.</p><button className="button button-primary" onClick={() => startLogin()}>Log in / Create account</button></div> : auth.user.role !== "admin" ? <div className="admin-state"><LockKeyhole size={25}/><h1>Admin access only</h1><p>Your account does not have permission to view signups.</p><Link href="/" className="button button-quiet">Return to DemandIQ</Link></div> : <main className="admin-main">
      <div className="admin-heading"><div><div className="eyebrow"><ShieldCheck size={14}/> PRIVATE ADMIN</div><h1>Waitlist signups</h1><p>Submissions are recorded as they arrive. This list is only available to administrators.</p></div><button className="button button-primary" onClick={() => downloadCsv(rows)} disabled={!rows.length}><Download size={16}/> Export CSV</button></div>
      <div className="admin-stats"><div><span>Total signups</span><strong>{waitlist.data?.length ?? (waitlist.isLoading ? "—" : "0")}</strong></div><div><span>Showing</span><strong>{rows.length}</strong></div><div><span>Latest signup</span><strong className="admin-latest">{waitlist.data?.length ? new Date(waitlist.data[waitlist.data.length - 1].createdAt).toLocaleDateString() : "—"}</strong></div></div>
      <section className="admin-table-card"><div className="table-toolbar"><div><h2>All submissions</h2><p>Newest entries appear at the bottom.</p></div><label className="search-box"><Search size={16}/><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Search email or name"/></label></div>
        {waitlist.isLoading ? <div className="table-empty">Loading signup records…</div> : waitlist.error ? <div className="table-empty error-text">Could not load signup records. Check database setup and administrator permissions.</div> : rows.length ? <div className="table-scroll"><table><thead><tr><th>EMAIL</th><th>NAME</th><th>SOURCE</th><th>DATE ADDED</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td className="email-cell">{row.email}</td><td>{row.name || "—"}</td><td><span className="source-pill">{row.source}</span></td><td>{new Date(row.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="table-empty">{filter ? "No matching signups." : "No one has joined the waitlist yet."}</div>}
      </section>
    </main>}
    {auth.user?.role === "admin" && <button className="admin-logout" onClick={() => void auth.logout()}><LogOut size={15}/> Log out</button>}
  </div>;
}
