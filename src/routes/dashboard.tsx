import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, CartesianGrid } from "recharts";

export const Route = createFileRoute("/dashboard")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "RCA Dashboard" }] }),
  component: DashboardPage,
});

type HistoryRow = {
  report_date: string;
  site_id: string;
  network: string;
  category: string;
  bucket: string;
  high_level: string;
  state: string;
  fme: string;
  availability: number;
  source: string;
};
type ChronicSite = {
  site_id: string;
  appearances: number;
  top_category: string;
  top_bucket: string;
};

function DashboardPage() {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [chronic, setChronic] = useState<ChronicSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(thirtyAgo);
  const [dateTo, setDateTo] = useState(today);
  const [netFilter, setNetFilter] = useState<"ALL" | "2G" | "3G" | "4G">("ALL");
  const [stateFilter, setStateFilter] = useState("ALL");

  // Quick preset
  function setPreset(days: number) {
    setDateFrom(new Date(Date.now() - days * 86400000).toISOString().slice(0, 10));
    setDateTo(today);
  }

  useEffect(() => {
    load();
  }, [dateFrom, dateTo]);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await supabase
        .from("rca_export_history")
        .select(
          "report_date,site_id,network,category,bucket,high_level,state,fme,availability,source",
        )
        .gte("report_date", dateFrom)
        .lte("report_date", dateTo)
        .order("report_date", { ascending: false });
      if (err) throw err;
      setRows((data as HistoryRow[]) ?? []);

      const siteMap: Record<string, { dates: Set<string>; cats: string[]; buckets: string[] }> = {};
      for (const r of (data ?? []) as HistoryRow[]) {
        if (!siteMap[r.site_id]) siteMap[r.site_id] = { dates: new Set(), cats: [], buckets: [] };
        siteMap[r.site_id].dates.add(r.report_date);
        if (r.category) siteMap[r.site_id].cats.push(r.category);
        if (r.bucket) siteMap[r.site_id].buckets.push(r.bucket);
      }
      setChronic(
        Object.entries(siteMap)
          .filter(([, v]) => v.dates.size >= 3)
          .map(([site_id, v]) => {
            const freq = (arr: string[]) => {
              const m: Record<string, number> = {};
              for (const x of arr) m[x] = (m[x] ?? 0) + 1;
              return Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
            };
            return {
              site_id,
              appearances: v.dates.size,
              top_category: freq(v.cats),
              top_bucket: freq(v.buckets),
            };
          })
          .sort((a, b) => b.appearances - a.appearances),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  // Available states from data
  const allStates = useMemo(() => {
    const s = new Set(rows.map((r) => r.state).filter(Boolean));
    return ["ALL", ...Array.from(s).sort()];
  }, [rows]);

  // Apply filters
  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (netFilter !== "ALL" && r.network !== netFilter) return false;
        if (stateFilter !== "ALL" && r.state !== stateFilter) return false;
        return true;
      }),
    [rows, netFilter, stateFilter],
  );

  const stats = useMemo(() => {
    const uniqueSites = new Set(filtered.map((r) => r.site_id)).size;
    const uniqueDates = new Set(filtered.map((r) => r.report_date)).size;
    const matched = filtered.filter((r) => r.category).length;
    const total = filtered.length;

    const catMap: Record<string, number> = {};
    for (const r of filtered) if (r.category) catMap[r.category] = (catMap[r.category] ?? 0) + 1;
    const categories = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    const bucketMap: Record<string, number> = {};
    for (const r of filtered) if (r.bucket) bucketMap[r.bucket] = (bucketMap[r.bucket] ?? 0) + 1;
    const topBuckets = Object.entries(bucketMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    const dateMap: Record<string, { total: number; matched: number }> = {};
    for (const r of filtered) {
      if (!dateMap[r.report_date]) dateMap[r.report_date] = { total: 0, matched: 0 };
      dateMap[r.report_date].total++;
      if (r.category) dateMap[r.report_date].matched++;
    }
    const trend = Object.entries(dateMap)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14);

    const hlMap: Record<string, number> = { Active: 0, Passive: 0, Others: 0 };
    for (const r of filtered)
      if (r.high_level) hlMap[r.high_level] = (hlMap[r.high_level] ?? 0) + 1;

    // FME performance
    const fmeMap: Record<string, { sites: number; totalAvail: number; unresolved: number }> = {};
    for (const r of filtered) {
      const fme = r.fme?.trim() || "Unassigned";
      if (!fmeMap[fme]) fmeMap[fme] = { sites: 0, totalAvail: 0, unresolved: 0 };
      fmeMap[fme].sites++;
      fmeMap[fme].totalAvail += Number(r.availability) || 0;
      if (!r.category) fmeMap[fme].unresolved++;
    }
    const fmeStats = Object.entries(fmeMap)
      .map(([fme, d]) => ({
        fme,
        sites: d.sites,
        avgAvail: d.totalAvail / d.sites,
        unresolved: d.unresolved,
      }))
      .sort((a, b) => b.sites - a.sites);

    return {
      uniqueSites,
      uniqueDates,
      matched,
      total,
      categories,
      topBuckets,
      trend,
      hlMap,
      fmeStats,
    };
  }, [filtered]);

  function exportCSV() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filtered), "Export History");
    XLSX.writeFile(wb, `RCA_Dashboard_${dateFrom}_to_${dateTo}.xlsx`);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 md:px-6 py-6 md:py-10 space-y-6 md:space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold">RCA Dashboard</h1>
          <p className="text-sm text-muted-foreground">Analytics from your export history</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/" className="text-sm text-primary hover:underline">
            ← Wizard
          </Link>
          <button
            onClick={exportCSV}
            className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
          >
            ⬇ Export CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Quick presets */}
          <div className="flex gap-1">
            {[30, 60, 90].map((d) => (
              <button
                key={d}
                onClick={() => setPreset(d)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
              >
                {d}d
              </button>
            ))}
          </div>
          {/* Date range */}
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-md border border-border bg-input px-2 py-1 text-xs"
            />
            <label className="text-xs text-muted-foreground">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-md border border-border bg-input px-2 py-1 text-xs"
            />
          </div>
          {/* Network filter */}
          <div className="flex gap-1">
            {(["ALL", "2G", "3G", "4G"] as const).map((n) => (
              <button
                key={n}
                onClick={() => setNetFilter(n)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition border",
                  netFilter === n
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {n}
              </button>
            ))}
          </div>
          {/* State filter */}
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="rounded-md border border-border bg-input px-2 py-1.5 text-xs"
          >
            {allStates.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {filtered.length !== rows.length && (
          <p className="text-xs text-muted-foreground">
            Showing {filtered.length} of {rows.length} rows
          </p>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center text-muted-foreground animate-pulse">Loading data…</div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center text-muted-foreground">No data for selected filters.</div>
      ) : (
        <>
          {/* Top stats */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total rows" value={stats.total} />
            <StatCard label="Unique sites" value={stats.uniqueSites} />
            <StatCard label="Reports run" value={stats.uniqueDates} />
            <StatCard
              label="Match rate"
              value={`${stats.total ? Math.round((stats.matched / stats.total) * 100) : 0}%`}
            />
          </div>

          {/* High level split */}
          <div className="grid gap-4 sm:grid-cols-3">
            {Object.entries(stats.hlMap).map(([hl, count]) => {
              const colors: Record<string, string> = {
                Active: "border-destructive/30 bg-destructive/10 text-destructive",
                Passive: "border-warning/30 bg-warning/10 text-warning",
                Others: "border-muted bg-muted/40 text-muted-foreground",
              };
              return (
                <div key={hl} className={cn("rounded-xl border p-4 text-center", colors[hl])}>
                  <div className="text-3xl font-bold tabular-nums">{count}</div>
                  <div className="mt-1 text-xs uppercase tracking-wider opacity-80">{hl}</div>
                </div>
              );
            })}
          </div>

          {/* Category breakdown */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Category breakdown</h2>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={stats.categories.map(([name, count]) => ({ name, count }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Top buckets */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Top recurring fault buckets</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {stats.topBuckets.map(([bucket, count]) => (
                <div
                  key={bucket}
                  className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2"
                >
                  <span className="text-xs font-medium">{bucket}</span>
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-mono font-bold text-primary">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Trend */}
          {stats.trend.length > 1 && (
            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Trend  -  sites per report</h2>
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={stats.trend.map(([date, d]) => ({ date, total: d.total, matched: d.matched }))}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis />
                  <Tooltip />
                  <Area type="monotone" dataKey="total" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.2)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* FME Performance */}
          {stats.fmeStats.length > 0 &&
            !(stats.fmeStats.length === 1 && stats.fmeStats[0].fme === "Unassigned") && (
              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold">FME performance</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-[10px] uppercase text-muted-foreground">
                      <tr>
                        <th className="pb-2 text-left">FME</th>
                        <th className="pb-2 text-right">Sites</th>
                        <th className="pb-2 text-right">Avg Availability</th>
                        <th className="pb-2 text-right">Unresolved</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {stats.fmeStats.map(({ fme, sites, avgAvail, unresolved }) => (
                        <tr key={fme} className="hover:bg-muted/30">
                          <td className="py-1.5 font-medium">{fme}</td>
                          <td className="py-1.5 text-right font-mono">{sites}</td>
                          <td
                            className={cn(
                              "py-1.5 text-right font-mono",
                              avgAvail < 95
                                ? "text-destructive"
                                : avgAvail < 98
                                  ? "text-warning"
                                  : "text-success",
                            )}
                          >
                            {avgAvail.toFixed(2)}%
                          </td>
                          <td
                            className={cn(
                              "py-1.5 text-right font-mono",
                              unresolved > 0 ? "text-warning" : "text-success",
                            )}
                          >
                            {unresolved}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          {/* Chronic sites */}
          {chronic.length > 0 && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-lg">🔴</span>
                <h2 className="text-sm font-semibold text-destructive">
                  Chronic sites ({chronic.length}) • appeared in 3+ reports
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-[10px] uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-2 text-left">Site ID</th>
                      <th className="pb-2 text-right">Reports</th>
                      <th className="pb-2 text-left">Top Category</th>
                      <th className="pb-2 text-left">Top Bucket</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {chronic.map((c) => (
                      <tr key={c.site_id} className="hover:bg-destructive/5">
                        <td className="py-1.5 font-mono font-bold text-destructive">{c.site_id}</td>
                        <td className="py-1.5 text-right font-mono">{c.appearances}</td>
                        <td className="py-1.5 text-muted-foreground">{c.top_category}</td>
                        <td className="py-1.5 text-muted-foreground">{c.top_bucket}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 text-center">
      <div className="text-3xl font-bold tabular-nums">{value}</div>
      <div className="mt-1 text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
    </div>
  );
}
