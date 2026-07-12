import { useState, useMemo } from "react";
import { RCA_BUCKETS, highLevel } from "@/lib/rca/seeds";
import type { ReviewRow } from "@/lib/rca/types";

type Props = {
  rows: ReviewRow[];
  onApply: (rows: ReviewRow[]) => void;
  onClose: () => void;
};

function baseSiteId(s: string): string {
  return s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function SmartFillModal({ rows, onApply, onClose }: Props) {
  const cats = Object.keys(RCA_BUCKETS);
  const [category, setCategory] = useState(cats[0]);
  const [bucket, setBucket] = useState(RCA_BUCKETS[cats[0]][0]);
  const [details, setDetails] = useState("");
  const [selectedSite, setSelectedSite] = useState<string>("");

  const unmatched = useMemo(
    () => rows.filter((r) => !r["RCA CATEGORY"]),
    [rows],
  );

  // Find sites similar to the selected one
  const similarSites = useMemo(() => {
    if (!selectedSite) return [];
    const pivot = rows.find((r) => baseSiteId(String(r["Site ID"])) === baseSiteId(selectedSite));
    if (!pivot) return [];
    const pivotDowntime = pivot.DOWNTIME;
    const pivotPartner = String(pivot["Tower Partner"] ?? "").trim().toUpperCase();
    const pivotZone = pivot.Zone || pivot.Region || "";

    return unmatched.filter((r) => {
      const sid = String(r["Site ID"]);
      if (baseSiteId(sid) === baseSiteId(selectedSite)) return false; // exclude pivot itself
      // Same Tower Partner
      const partner = String(r["Tower Partner"] ?? "").trim().toUpperCase();
      if (partner && pivotPartner && partner === pivotPartner) return true;
      // DOWNTIME within ±5 min
      if (r.DOWNTIME > 0 && pivotDowntime > 0 && Math.abs(r.DOWNTIME - pivotDowntime) <= 5) return true;
      // Same Zone/Region
      const zone = r.Zone || r.Region || "";
      if (zone && pivotZone && zone === pivotZone) return true;
      return false;
    });
  }, [selectedSite, rows, unmatched]);

  const totalTarget =
    selectedSite && similarSites.length > 0
      ? [selectedSite, ...similarSites.map((s) => String(s["Site ID"]))]
      : selectedSite
        ? [selectedSite]
        : [];

  function apply() {
    const targetSet = new Set(totalTarget.map((id) => baseSiteId(id)));
    const next = rows.map((r) => {
      if (!targetSet.has(baseSiteId(String(r["Site ID"])))) return r;
      return {
        ...r,
        "RCA CATEGORY": category,
        "RCA BUCKET": bucket,
        "High Level Bucket": highLevel(category),
        DETAILS: details.trim() || r.DETAILS || "Bulk-filled from review",
        _source: "smart-fill",
        _reason: selectedSite !== baseSiteId(String(r["Site ID"]))
          ? `matched to ${selectedSite} (same partner/zone/downtime)`
          : "manual smart fill",
      } as ReviewRow;
    });
    onApply(next);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
        <div>
          <h3 className="text-lg font-semibold">Smart fill unmatched sites</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {unmatched.length} unmatched sites — pick one to find similar sites and fill them together
          </p>
        </div>

        {/* Pick a site */}
        <div className="space-y-1">
          <label className="text-xs font-medium uppercase text-muted-foreground">
            1. Pick a reference site
          </label>
          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm"
          >
            <option value="">— Select an unmatched site —</option>
            {unmatched.map((r) => (
              <option key={String(r["Site ID"])} value={String(r["Site ID"])}>
                {r["Site ID"]} │ {r.DOWNTIME}min │ {r["Tower Partner"] || "—"} │ {r.Zone || r.Region || "—"}
              </option>
            ))}
          </select>
        </div>

        {/* Matched group */}
        {selectedSite && (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              2. Sites matched to <strong className="text-foreground">{selectedSite}</strong>
              {similarSites.length > 0
                ? ` — ${similarSites.length + 1} total (1 selected + ${similarSites.length} similar)`
                : " — no similar sites found (fill just this one)"}
            </p>
            {similarSites.length > 0 && (
              <div className="max-h-32 overflow-y-auto space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground bg-primary/10 rounded px-2 py-1">
                  <span className="w-20 shrink-0">★ {selectedSite}</span>
                  <span className="w-16 shrink-0 text-muted-foreground">
                    {rows.find((r) => baseSiteId(String(r["Site ID"])) === baseSiteId(selectedSite))?.DOWNTIME ?? "—"}min
                  </span>
                  <span className="text-muted-foreground truncate">
                    {rows.find((r) => baseSiteId(String(r["Site ID"])) === baseSiteId(selectedSite))?.["Tower Partner"] || "—"}
                  </span>
                </div>
                {similarSites.map((r) => (
                  <div key={String(r["Site ID"])} className="flex items-center gap-2 text-xs text-muted-foreground rounded px-2 py-1">
                    <span className="w-20 shrink-0">{r["Site ID"]}</span>
                    <span className="w-16 shrink-0">{r.DOWNTIME}min</span>
                    <span className="truncate">{r["Tower Partner"] || "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Fill fields */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium uppercase text-muted-foreground">
              3. Category
            </label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setBucket(RCA_BUCKETS[e.target.value][0]);
              }}
              className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm"
            >
              {cats.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium uppercase text-muted-foreground">Bucket</label>
            <select
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
              className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm"
            >
              {(RCA_BUCKETS[category] ?? []).map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium uppercase text-muted-foreground">
            DETAILS
          </label>
          <input
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="e.g. Under investigation"
            className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <button
            disabled={!selectedSite || !totalTarget.length}
            onClick={apply}
            className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          >
            Apply to {totalTarget.length} site{totalTarget.length === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}
