import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getSiteHistorySummary, type SiteHistorySummary } from "@/lib/rca/siteHistory.functions";

type Props = { siteIds: string[] };

export function SiteHistoryPanel({ siteIds }: Props) {
  const callHistory = useServerFn(getSiteHistorySummary);
  const [data, setData] = useState<Record<string, SiteHistorySummary>>({});
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!open || !siteIds.length) return;
    setLoading(true);
    callHistory({ data: { siteIds, monthsBack: 6 } })
      .then(setData)
      .catch(() => setData({}))
      .finally(() => setLoading(false));
  }, [open, siteIds, callHistory]);

  const entries = Object.values(data).sort((a, b) => b.total - a.total);
  const filtered = filter
    ? entries.filter((e) => e.site_id.includes(filter.toUpperCase()))
    : entries;
  const withHistory = entries.length;

  return (
    <div className="rounded-xl border border-border bg-card/50">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div>
          <div className="text-sm font-semibold">📅 Site history (last 6 months)</div>
          <div className="text-xs text-muted-foreground">
            {open
              ? `${withHistory}/${siteIds.length} sites have prior RCA records`
              : "Click to load recurring fault patterns"}
          </div>
        </div>
        <span className="text-muted-foreground">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="border-t border-border p-4">
          {loading && <div className="text-sm text-muted-foreground">Loading history…</div>}
          {!loading && !entries.length && (
            <div className="text-sm text-muted-foreground">
              No prior history for the sites in this report. After you export, these classifications
              will be saved for next time.
            </div>
          )}
          {!loading && entries.length > 0 && (
            <>
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter by site id…"
                className="mb-3 w-full rounded-md border border-border bg-input px-3 py-1.5 text-sm outline-none focus:border-primary"
              />
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted text-[10px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 text-left">Site</th>
                      <th className="px-2 py-2 text-left">Suggested category</th>
                      <th className="px-2 py-2 text-left">Bucket</th>
                      <th className="px-2 py-2 text-right">Conf.</th>
                      <th className="px-2 py-2 text-right">Records</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((h) => (
                      <tr key={h.site_id} className="hover:bg-muted/40">
                        <td className="px-2 py-1 font-mono">{h.site_id}</td>
                        <td className="px-2 py-1">{h.top_category}</td>
                        <td className="px-2 py-1 text-muted-foreground">{h.top_bucket}</td>
                        <td className="px-2 py-1 text-right font-mono">
                          <span
                            className={
                              h.confidence >= 0.7
                                ? "text-success"
                                : h.confidence >= 0.4
                                  ? "text-accent"
                                  : "text-muted-foreground"
                            }
                          >
                            {Math.round(h.confidence * 100)}%
                          </span>
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{h.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
