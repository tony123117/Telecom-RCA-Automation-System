import { useState, useMemo, useRef } from "react";
import { exportReport } from "@/lib/rca/exporter";
import { ExportPreview } from "./ExportPreview";
import { saveLearned, saveExportHistory, reconcileExportEdits, type ReconcileDiff } from "@/lib/rca/storage";
import { useAuth } from "@/lib/auth-context";
import { buildWhatsAppSummary } from "@/lib/rca/whatsapp";
import type { ReviewRow } from "@/lib/rca/types";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

type Props = {
  rows: ReviewRow[];
  reportDate: string;
  onBack: () => void;
  onRestart: () => void;
};

export function Step6Export({ rows, reportDate, onBack, onRestart }: Props) {
  const [done, setDone] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whatsapp, setWhatsapp] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [whatsappTab, setWhatsappTab] = useState<"preview" | "raw">("preview");
  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<{ diffs: ReconcileDiff[]; learned: number; corrected: number } | null>(null);
  const reconcileInputRef = useRef<HTMLInputElement>(null);
  const { user, isAuthenticated } = useAuth();

  // â•â¬ Stats â•••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
  const stats = useMemo(() => {
    const total = rows.length;
    const matched = rows.filter((r) => r["RCA CATEGORY"]).length;
    const unmatched = total - matched;

    const catMap: Record<string, number> = {};
    for (const r of rows) {
      if (r["RCA CATEGORY"]) catMap[r["RCA CATEGORY"]] = (catMap[r["RCA CATEGORY"]] ?? 0) + 1;
    }
    const categories = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    const partnerMap: Record<string, number> = {};
    for (const r of rows) {
      const p = String(r["Tower Partner"] || "UNKNOWN").trim();
      partnerMap[p] = (partnerMap[p] ?? 0) + 1;
    }
    const partners = Object.entries(partnerMap).sort((a, b) => b[1] - a[1]);

    const unmatchedSites = rows.filter((r) => !r["RCA CATEGORY"]).map((r) => r["Site ID"]);

    return { total, matched, unmatched, categories, partners, unmatchedSites };
  }, [rows]);

  // â•â¬ Download + auto-learn + save history â•••••••••••••••••••••••••••••••••â¬
  async function download() {
    setExporting(true);
    setError(null);
    try {
      // Preflight — block Supabase writes when signed-out (RLS would 401
      // for every row and no learning happens). Local xlsx still downloads.
      if (!isAuthenticated || !user?.id) {
        setSaveMsg("⚠ Not signed in — Excel downloaded but nothing was saved to the cloud (no learning, no history).");
      } else {
        const toLearn = rows.filter(
          (r) => r.DETAILS?.trim() && r["RCA CATEGORY"] && r["RCA BUCKET"],
        );
        await Promise.all(
          toLearn.map((r) => saveLearned(r.DETAILS, r["RCA CATEGORY"], r["RCA BUCKET"], r.DETAILS, user.id)),
        );
        const hist = await saveExportHistory(rows, reportDate, user.id);
        setSaveMsg(
          `✓ Auto-learned ${toLearn.length} mapping${toLearn.length === 1 ? "" : "s"} · history saved (${hist?.saved ?? 0} rows)`,
        );
      }

      exportReport(rows, reportDate);
      setWhatsapp(buildWhatsAppSummary(rows, reportDate));
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  // ─── Reconcile edited export ────────────────────────────────────────
  // The user re-uploads the xlsx after editing it externally. We parse
  // every network sheet, match by Site ID (+ Cell ID / Network fallback),
  // diff against the in-memory rows, and turn every change into a
  // correction/learned entry so the model absorbs external edits.
  async function reconcileFile(file: File) {
    setReconciling(true);
    setError(null);
    setReconcileResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const edited: Array<{
        site_id: string; cell_id?: string; network?: string;
        category?: string; bucket?: string; details?: string;
      }> = [];
      for (const sheetName of wb.SheetNames) {
        if (/summary|chronic/i.test(sheetName)) continue;
        const sheet = wb.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
        const netGuess = /^(2G|3G|4G)$/i.test(sheetName) ? sheetName.toUpperCase() : "";
        for (const r of json) {
          const sid = String((r as Record<string, unknown>)["Site ID"] ?? "").trim();
          if (!sid) continue;
          edited.push({
            site_id: sid,
            cell_id: String((r as Record<string, unknown>)["Cell ID"] ?? "").trim(),
            network: netGuess,
            category: String((r as Record<string, unknown>)["RCA CATEGORY"] ?? "").trim(),
            bucket:   String((r as Record<string, unknown>)["RCA BUCKET"]   ?? "").trim(),
            details:  String((r as Record<string, unknown>)["DETAILS"]      ?? "").trim(),
          });
        }
      }
      const result = await reconcileExportEdits(rows, edited, user?.id);
      setReconcileResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReconciling(false);
      if (reconcileInputRef.current) reconcileInputRef.current.value = "";
    }
  }


  async function copyWhatsApp() {
    if (!whatsapp) return;
    await navigator.clipboard.writeText(whatsapp);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  // â•â¬ Render â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Export report</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Formatted .xlsx · one sheet per network · sorted by State + Site ID.
          Every matched row is auto-learned on export.
        </p>
      </div>

      {/* Stats cards */}
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Total rows" value={rows.length} />
        <StatCard label="Networks" value={new Set(rows.map((r) => r.Network)).size} />
        <StatCard label="Matched" value={stats.matched} color="success" />
        <StatCard
          label="Unmatched"
          value={stats.unmatched}
          color={stats.unmatched > 0 ? "warning" : "success"}
        />
      </div>

      {/* Unmatched warning */}
      {stats.unmatched > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-5 py-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-warning">
            ⚠ {stats.unmatched} site{stats.unmatched > 1 ? "s" : ""} have no RCA category
          </div>
          <p className="text-xs text-muted-foreground">
            These will export with empty category/bucket. Go back to fill them or export anyway.
          </p>
          <div className="flex flex-wrap gap-1">
            {stats.unmatchedSites.slice(0, 20).map((s) => (
              <span key={s} className="rounded bg-warning/20 px-2 py-0.5 text-xs font-mono text-warning">
                {s}
              </span>
            ))}
            {stats.unmatchedSites.length > 20 && (
              <span className="text-xs text-muted-foreground">
                +{stats.unmatchedSites.length - 20} more
              </span>
            )}
          </div>
        </div>
      )}

      {/* Category breakdown */}
      {stats.categories.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Category breakdown</h3>
          <div className="space-y-2">
            {stats.categories.map(([cat, count]) => (
              <div key={cat} className="flex items-center gap-3">
                <div className="w-48 truncate text-xs text-muted-foreground" title={cat}>{cat}</div>
                <div className="flex-1 rounded-full bg-muted h-2 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.round((count / stats.total) * 100)}%` }}
                  />
                </div>
                <div className="w-8 text-right text-xs font-mono font-semibold">{count}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Partner breakdown */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h3 className="text-sm font-semibold">Partner breakdown</h3>
        <div className="flex flex-wrap gap-2">
          {stats.partners.map(([partner, count]) => (
            <span key={partner} className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium">
              {partner}: <span className="font-mono font-bold">{count}</span>
            </span>
          ))}
        </div>
      </div>

      {/* FME performance */}
      <FmePerformance rows={rows} />

      {/* Live preview */}
      <div>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Live preview • exact export
        </h3>
        <ExportPreview rows={rows} reportDate={reportDate} />
      </div>

      {/* Errors */}
      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Export button / done state */}
      {!done ? (
        <button
          onClick={download}
          disabled={exporting}
          className="w-full rounded-xl bg-[image:var(--gradient-primary)] px-6 py-6 text-lg font-bold text-primary-foreground shadow-[var(--shadow-glow)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting
            ? "Exporting & learning…"
            : `⬇ Download RCA_Report_${reportDate.replace(/-/g, "")}.xlsx`}
        </button>
      ) : (
        <div className="space-y-4 rounded-xl border border-success/40 bg-success/10 p-6 text-center">
          <div className="text-2xl">✓ ¦ Report downloaded</div>
          {saveMsg && <p className="text-xs text-success">{saveMsg}</p>}
          <p className="text-sm text-muted-foreground">
            Check your Downloads folder. You can re-download or start a new report.
          </p>
          <div className="flex justify-center gap-3">
            <button
              onClick={download}
              className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
            >
              Re-download
            </button>
            <button
              onClick={onRestart}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
            >
              Start new report
            </button>
          </div>
        </div>
      )}

      {/* Reconcile edited export — cross-reference an externally-edited xlsx */}
      {done && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">🔄 Edited the export outside the app?</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Re-upload the .xlsx you edited. Every change to <strong>RCA CATEGORY</strong>, <strong>RCA BUCKET</strong>, or <strong>DETAILS</strong> is
            matched by Site ID and taught back to the classifier as a correction.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={reconcileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => e.target.files?.[0] && reconcileFile(e.target.files[0])}
              disabled={reconciling || !isAuthenticated}
              className="text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground disabled:opacity-40"
            />
            {reconciling && <span className="text-xs text-muted-foreground">Reconciling…</span>}
            {!isAuthenticated && (
              <span className="text-xs text-warning">Sign in to reconcile — corrections need a user account.</span>
            )}
          </div>
          {reconcileResult && (
            <div className="space-y-2 rounded-lg border border-border bg-card/60 p-3 text-xs">
              <div className="font-semibold text-success">
                ✓ {reconcileResult.diffs.length} row(s) changed —
                {" "}{reconcileResult.corrected} correction(s) + {reconcileResult.learned} learned
              </div>
              {reconcileResult.diffs.length > 0 && (
                <div className="max-h-40 overflow-y-auto space-y-1 pt-1">
                  {reconcileResult.diffs.slice(0, 30).map((d, i) => (
                    <div key={i} className="font-mono text-[11px]">
                      <span className="text-primary">{d.site_id}</span>
                      {d.cell_id && <span className="text-muted-foreground">/{d.cell_id}</span>}{" "}
                      <span className="text-muted-foreground">[{d.changed_field}]</span>{" "}
                      <span className="text-destructive">{d.before.category || "—"}/{d.before.bucket || "—"}</span>
                      {" → "}
                      <span className="text-success">{d.after.category || "—"}/{d.after.bucket || "—"}</span>
                    </div>
                  ))}
                  {reconcileResult.diffs.length > 30 && (
                    <div className="text-muted-foreground">+{reconcileResult.diffs.length - 30} more…</div>
                  )}
                </div>
              )}
              {reconcileResult.diffs.length === 0 && (
                <div className="text-muted-foreground">No differences found — the uploaded file matches what we exported.</div>
              )}
            </div>
          )}
        </div>
      )}


      {/* WhatsApp summary • shown after export */}
      {whatsapp && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 className="text-sm font-semibold">📋 WhatsApp summary</h3>
            <div className="flex items-center gap-2">
              {/* Preview / Raw tabs */}
              <div className="flex rounded-lg border border-border overflow-hidden text-xs">
                {(["preview", "raw"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setWhatsappTab(t)}
                    className={cn(
                      "px-3 py-1 capitalize transition",
                      whatsappTab === t
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <button
                onClick={copyWhatsApp}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
              >
                {copied ? "✓  Copied!" : "Copy"}
              </button>
            </div>
          </div>

          {whatsappTab === "preview" ? (
            // Rendered preview • bold and formatting visible
            <div className="max-h-96 overflow-y-auto rounded-lg border border-border bg-muted/20 p-4 space-y-0.5 text-xs leading-relaxed font-mono">
              {whatsapp.split("\n").map((line, i) => {
                // Bold: *text*
                const rendered = line
                  .replace(/\*([^*]+)\*/g, "<strong>$1</strong>")
                  .replace(/_(.*?)_/g, "<em>$1</em>");
                return (
                  <div
                    key={i}
                    className={cn(
                      line.startsWith("━") && "text-border my-1",
                      line.startsWith("- ") && "pl-2",
                    )}
                    dangerouslySetInnerHTML={{ __html: rendered || "&nbsp;" }}
                  />
                );
              })}
            </div>
          ) : (
            // Raw text • copy-paste ready
            <pre className="max-h-96 overflow-y-auto rounded-lg border border-border bg-muted/40 p-4 text-xs leading-relaxed whitespace-pre-wrap font-mono">
              {whatsapp}
            </pre>
          )}

          <p className="text-[11px] text-muted-foreground">
            Sites grouped by network → partner · sorted by Site ID ·
            🔴 = chronic (3+ reports)
          </p>
        </div>
      )}

      <button
        onClick={onBack}
        className="w-full rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
      >
        ← Back to review
      </button>
    </div>
  );
}

// â•â¬ FME Performance â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
function FmePerformance({ rows }: { rows: ReviewRow[] }) {
  const fmeData = useMemo(() => {
    const map: Record<string, { sites: number; totalAvail: number; unresolved: number }> = {};
    for (const r of rows) {
      const fme = r.FME?.trim() || "Unassigned";
      if (!map[fme]) map[fme] = { sites: 0, totalAvail: 0, unresolved: 0 };
      map[fme].sites++;
      map[fme].totalAvail += Number(r.availability) || 0;
      if (!r["RCA CATEGORY"]) map[fme].unresolved++;
    }
    return Object.entries(map)
      .map(([fme, d]) => ({ fme, sites: d.sites, avgAvail: d.totalAvail / d.sites, unresolved: d.unresolved }))
      .sort((a, b) => b.sites - a.sites);
  }, [rows]);

  if (!fmeData.length || (fmeData.length === 1 && fmeData[0].fme === "Unassigned")) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-3">
      <h3 className="text-sm font-semibold">FME performance</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase text-muted-foreground">
            <tr>
              <th className="pb-2 text-left">FME</th>
              <th className="pb-2 text-right">Sites</th>
              <th className="pb-2 text-right">Avg Avail</th>
              <th className="pb-2 text-right">Unresolved</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {fmeData.map(({ fme, sites, avgAvail, unresolved }) => (
              <tr key={fme} className="hover:bg-muted/30">
                <td className="py-1.5 font-medium">{fme}</td>
                <td className="py-1.5 text-right font-mono">{sites}</td>
                <td className={cn("py-1.5 text-right font-mono",
                  avgAvail < 95 ? "text-destructive" : avgAvail < 98 ? "text-warning" : "text-success"
                )}>
                  {avgAvail.toFixed(2)}%
                </td>
                <td className={cn("py-1.5 text-right font-mono",
                  unresolved > 0 ? "text-warning" : "text-success"
                )}>
                  {unresolved}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatCard({ label, value, color }: { label: string; value: number | string; color?: string }) {
  const colors: Record<string, string> = {
    success: "border-success/30 bg-success/10 text-success",
    warning: "border-warning/30 bg-warning/10 text-warning",
  };
  return (
    <div className={cn("rounded-xl border border-border bg-card p-4", color && colors[color])}>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
    </div>
  );
}