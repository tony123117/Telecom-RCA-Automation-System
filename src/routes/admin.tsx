import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin" }] }),
  component: AdminPage,
});

const PAGE_SIZE = 20;

type AuditRow = {
  id: string;
  created_at: string;
  site_id: string;
  action: string;
  before_category: string;
  before_bucket: string;
  after_category: string;
  after_bucket: string;
  method: string;
  description: string;
  user_id: string;
};

function AdminPage() {
  const { isAuthenticated, loading, user, logout } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState("stats");
  const [learnedCount, setLearnedCount] = useState(0);
  const [correctionsCount, setCorrectionsCount] = useState(0);
  const [exportCount, setExportCount] = useState(0);

  // Audit trail state
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [auditSiteFilter, setAuditSiteFilter] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);

  useEffect(() => {
    if (!loading && !isAuthenticated) navigate({ to: "/login" });
  }, [loading, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    supabase.from("rca_learned_mappings").select("*", { count: "exact", head: true })
      .then(({ count }) => setLearnedCount(count ?? 0));
    supabase.from("rca_corrections").select("*", { count: "exact", head: true })
      .then(({ count }) => setCorrectionsCount(count ?? 0));
    supabase.from("rca_export_history").select("*", { count: "exact", head: true })
      .then(({ count }) => setExportCount(count ?? 0));
  }, [isAuthenticated]);

  function loadAuditTrail(page: number, siteFilter: string) {
    setAuditLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const q: any = supabase
      .from("rca_audit_trail" as never)
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);
    if (siteFilter.trim()) {
      q.ilike("site_id", `%${siteFilter.trim()}%`);
    }
    q.then(({ data, count, error }: any) => {
      if (!error) {
        setAuditRows((data ?? []) as AuditRow[]);
        setAuditTotal(count ?? 0);
      }
      setAuditLoading(false);
    });
  }

  useEffect(() => {
    if (tab === "audit" && isAuthenticated) {
      loadAuditTrail(auditPage, auditSiteFilter);
    }
  }, [tab, auditPage, isAuthenticated]);

  if (loading) return <div className="flex min-h-[60vh] items-center justify-center">Loading...</div>;
  if (!isAuthenticated) return null;

  const totalPages = Math.ceil(auditTotal / PAGE_SIZE);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:py-8">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold">Admin Panel</h1>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-sm text-muted-foreground">{user?.email}</span>
          <button onClick={logout}
            className="rounded-md border border-input bg-background px-3 py-1 text-sm hover:bg-accent">Logout</button>
        </div>
      </div>

      <div className="mb-6 flex gap-2 border-b pb-2 overflow-x-auto">
        {["stats", "users", "audit"].map((t) => (
          <button key={t} onClick={() => { setTab(t); setAuditPage(0); }}
            className={`shrink-0 px-3 py-1 text-sm rounded-t-md ${tab === t ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>
            {t === "stats" ? "Statistics" : t === "users" ? "Users" : "Audit Trail"}
          </button>
        ))}
      </div>

      {tab === "stats" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Learned Mappings" value={learnedCount} />
          <StatCard label="Corrections" value={correctionsCount} />
          <StatCard label="Export History" value={exportCount} />
        </div>
      )}

      {tab === "users" && (
        <div className="text-sm text-muted-foreground">
          <p>User management requires Supabase Auth admin API access. Configure in Supabase dashboard.</p>
          <p className="mt-2">Logged in as: <strong>{user?.email}</strong> (ID: {user?.id})</p>
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              placeholder="Filter by Site ID…"
              value={auditSiteFilter}
              onChange={(e) => setAuditSiteFilter(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { setAuditPage(0); loadAuditTrail(0, auditSiteFilter); } }}
              className="rounded-md border border-border bg-input px-3 py-1.5 text-sm outline-none focus:border-primary w-48"
            />
            <button onClick={() => { setAuditPage(0); loadAuditTrail(0, auditSiteFilter); }}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
              Search
            </button>
            <button onClick={() => { setAuditSiteFilter(""); setAuditPage(0); loadAuditTrail(0, ""); }}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
              Clear
            </button>
            <span className="text-xs text-muted-foreground">
              {auditTotal} entries
            </span>
          </div>

          {auditLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : auditRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit entries found.</p>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Time</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Site</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Action</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Before</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">After</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Method</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditRows.map((r) => (
                      <tr key={r.id} className="border-t border-border hover:bg-muted/20">
                        <td className="px-2 py-1.5 text-muted-foreground whitespace-nowrap">
                          {new Date(r.created_at).toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 font-medium">{r.site_id}</td>
                        <td className="px-2 py-1.5">
                          <span className={`rounded-full px-1.5 py-0.5 font-medium ${
                            r.action === "correction" ? "bg-warning/15 text-warning" :
                            r.action === "classification" ? "bg-primary/15 text-primary" :
                            r.action === "export" ? "bg-success/15 text-success" :
                            "bg-muted text-muted-foreground"
                          }`}>
                            {r.action}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-muted-foreground max-w-40 truncate">
                          {r.before_category || "—"}{r.before_bucket ? ` / ${r.before_bucket}` : ""}
                        </td>
                        <td className="px-2 py-1.5 max-w-40 truncate">
                          {r.after_category || "—"}{r.after_bucket ? ` / ${r.after_bucket}` : ""}
                        </td>
                        <td className="px-2 py-1.5 text-muted-foreground">{r.method}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-2">
                  <button disabled={auditPage === 0} onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                    className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40">Prev</button>
                  <span className="text-xs text-muted-foreground">
                    Page {auditPage + 1} of {totalPages}
                  </span>
                  <button disabled={auditPage >= totalPages - 1} onClick={() => setAuditPage((p) => p + 1)}
                    className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40">Next</button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-3xl font-bold">{value}</p>
    </div>
  );
}
