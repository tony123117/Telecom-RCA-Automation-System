import { useState } from "react";
import { RCA_BUCKETS, highLevel } from "@/lib/rca/seeds";
import type { ReviewRow } from "@/lib/rca/types";

type Props = {
  rows: ReviewRow[];
  onApply: (rows: ReviewRow[]) => void;
  onClose: () => void;
};

export function UnmatchedFillModal({ rows, onApply, onClose }: Props) {
  const cats = Object.keys(RCA_BUCKETS);
  const [category, setCategory] = useState(cats[0]);
  const [bucket, setBucket] = useState(RCA_BUCKETS[cats[0]][0]);
  const [details, setDetails] = useState("");
  const [scope, setScope] = useState<"all" | "empty">("all");

  const unmatched = rows.filter((r) => !r["RCA CATEGORY"]);
  const noDetails = unmatched.filter((r) => !r.DETAILS?.trim());
  const target = scope === "all" ? unmatched : noDetails;

  function apply() {
    const targetIds = new Set(target.map((r) => String(r["Site ID"])));
    const next = rows.map((r) => {
      if (!targetIds.has(String(r["Site ID"]))) return r;
      return {
        ...r,
        "RCA CATEGORY": category,
        "RCA BUCKET": bucket,
        "High Level Bucket": highLevel(category),
        DETAILS: details.trim() || r.DETAILS || "Bulk-filled from review",
        _source: "bulk-fill",
        _reason: "manual bulk fill",
      } as ReviewRow;
    });
    onApply(next);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
        <div>
          <h3 className="text-lg font-semibold">Bulk-fill unmatched sites</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {unmatched.length} unmatched · {noDetails.length} have no details at all
          </p>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium uppercase text-muted-foreground">Scope</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setScope("all")}
                className={`rounded-lg border px-3 py-2 text-xs ${scope === "all" ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
              >
                All unmatched ({unmatched.length})
              </button>
              <button
                onClick={() => setScope("empty")}
                className={`rounded-lg border px-3 py-2 text-xs ${scope === "empty" ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
              >
                Only empty ({noDetails.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium uppercase text-muted-foreground">
                Category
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
              Default DETAILS (optional)
            </label>
            <input
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="e.g. Under investigation"
              className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <button
            disabled={!target.length}
            onClick={apply}
            className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          >
            Apply to {target.length} site{target.length === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}
