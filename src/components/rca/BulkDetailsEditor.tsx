import { memo, useMemo, useState } from "react";
import type { ReviewRow } from "@/lib/rca/types";

type Props = {
  rows: ReviewRow[];
  selectedIndices: Set<number>;
  onApply: (updates: Array<{ idx: number; details: string }>) => void;
  onClose: () => void;
};

export const BulkDetailsEditor = memo(function BulkDetailsEditor({ rows, selectedIndices, onApply, onClose }: Props) {
  const selected = [...selectedIndices].map((idx) => ({ idx, row: rows[idx] }));
  const [mode, setMode] = useState<"unify" | "per-site">("unify");
  const [unifiedText, setUnifiedText] = useState("");
  // NEW: also apply to every OTHER row that shares the same Site ID
  //      (e.g. selecting one EN0024 row will patch every EN0024 cell/network row).
  const [propagateSameSiteId, setPropagateSameSiteId] = useState(true);
  const [perSite, setPerSite] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (const { idx, row } of selected) map[idx] = row.DETAILS ?? "";
    return map;
  });

  // Build a Site-ID → indices index once for propagation.
  const siteIndex = useMemo(() => {
    const m = new Map<string, number[]>();
    rows.forEach((r, i) => {
      const sid = String(r["Site ID"] ?? "").toUpperCase().trim();
      if (!sid) return;
      const arr = m.get(sid) ?? [];
      arr.push(i);
      m.set(sid, arr);
    });
    return m;
  }, [rows]);

  const propagatedCount = useMemo(() => {
    if (!propagateSameSiteId) return selected.length;
    const set = new Set<number>();
    for (const { row } of selected) {
      const sid = String(row["Site ID"] ?? "").toUpperCase().trim();
      for (const i of siteIndex.get(sid) ?? []) set.add(i);
    }
    return set.size;
  }, [propagateSameSiteId, selected, siteIndex]);

  function expandToSameSite(pairs: Array<{ idx: number; details: string }>) {
    if (!propagateSameSiteId) return pairs;
    const byIdx = new Map<number, string>();
    for (const { idx, details } of pairs) {
      const sid = String(rows[idx]?.["Site ID"] ?? "").toUpperCase().trim();
      const targets = siteIndex.get(sid) ?? [idx];
      for (const i of targets) {
        if (!byIdx.has(i)) byIdx.set(i, details);
      }
    }
    return [...byIdx.entries()].map(([idx, details]) => ({ idx, details }));
  }

  function handleApply() {
    const base: Array<{ idx: number; details: string }> = [];
    if (mode === "unify") {
      for (const { idx } of selected) base.push({ idx, details: unifiedText });
    } else {
      for (const [idxStr, details] of Object.entries(perSite)) {
        base.push({ idx: Number(idxStr), details });
      }
    }
    onApply(expandToSameSite(base));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="mx-4 w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">
            Edit DETAILS — {selected.length} selected · will patch {propagatedCount} row{propagatedCount === 1 ? "" : "s"}
          </h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-lg">✕</button>
        </div>

        <div className="mt-4 flex flex-wrap gap-3 border-b border-border pb-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "unify"} onChange={() => setMode("unify")} />
            Same text for all
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "per-site"} onChange={() => setMode("per-site")} />
            Per-site
          </label>
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={propagateSameSiteId}
              onChange={(e) => setPropagateSameSiteId(e.target.checked)}
            />
            Also apply to every row with the same Site&nbsp;ID
          </label>
        </div>

        {mode === "unify" ? (
          <div className="mt-4 space-y-2">
            <textarea
              value={unifiedText}
              onChange={(e) => setUnifiedText(e.target.value)}
              placeholder="Enter DETAILS text to apply to all selected sites…"
              rows={4}
              className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary resize-y"
            />
            <p className="text-xs text-muted-foreground">
              {propagateSameSiteId
                ? `Replaces DETAILS on ${propagatedCount} row(s) — every row sharing a Site ID with the ${selected.length} you selected.`
                : `Replaces DETAILS on the ${selected.length} selected row(s) only.`}
              {" "}Leave blank to clear a row's category and bucket (empty DETAILS ⇒ no classification).
            </p>
          </div>
        ) : (
          <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
            {selected.map(({ idx, row }) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate font-mono text-xs text-muted-foreground">
                  {row["Site ID"]}
                </span>
                <textarea
                  value={perSite[idx] ?? ""}
                  onChange={(e) => setPerSite((prev) => ({ ...prev, [idx]: e.target.value }))}
                  rows={1}
                  className="flex-1 rounded border border-border bg-input px-2 py-1 text-xs outline-none focus:border-primary resize-y"
                />
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <button
            onClick={handleApply}
            disabled={mode === "unify" && !unifiedText && !propagateSameSiteId}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          >
            Apply to {propagatedCount} row{propagatedCount === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
});
