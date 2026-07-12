import { useEffect, useMemo, useRef, useState } from "react";
import type { Network, SiteRow } from "@/lib/rca/types";
import type { RnaSource } from "./Step1Upload";
import type { WorkerRequest, WorkerResponse } from "@/lib/rca/rna.worker";
import { cn } from "@/lib/utils";

type Props = {
  rnaSource: RnaSource;
  networks: Network[];
  states: string[];
  threshold: number;
  onReady: (filtered: Record<Network, SiteRow[]>, flat: SiteRow[]) => void;
  onBack: () => void;
  onNext: () => void;
};

// Stable cache key — only changes when actual file content changes
function sourceKey(rnaSource: RnaSource): string {
  if (rnaSource.mode === "single") return `single:${rnaSource.name}`;
  return "split:" + (["2G", "3G", "4G"] as Network[])
    .map((n) => rnaSource.files[n]?.name ?? "")
    .join("|");
}

export function Step3Preview({ rnaSource, networks, states, threshold, onReady, onBack, onNext }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<Network, SiteRow[]> | null>(null);
  const [tab, setTab] = useState<Network>(networks[0] ?? "2G");
  const workerRef = useRef<Worker | null>(null);

  const key = useMemo(() => sourceKey(rnaSource), [rnaSource]);

  useEffect(() => {
    let cancelled = false;

    // Terminate any previous worker
    workerRef.current?.terminate();

    setLoading(true);
    setError(null);

    // Load the worker — Vite bundles this as a separate chunk automatically
    const worker = new Worker(
      new URL("../../lib/rca/rna.worker.ts", import.meta.url),
      { type: "module" }
    );
    workerRef.current = worker;

    // Build the message — transfer ArrayBuffers for zero-copy transfer
    const req: WorkerRequest = {
      id: "parse",
      mode: rnaSource.mode,
      networks,
      states,
      threshold,
    };

    const transferables: ArrayBuffer[] = [];

    if (rnaSource.mode === "single") {
      // Clone the buffer so the main thread keeps its copy
      const clone = rnaSource.buf.slice(0);
      req.singleBuf = clone;
      transferables.push(clone);
    } else {
      req.splitBufs = {};
      for (const net of ["2G", "3G", "4G"] as Network[]) {
        const slot = rnaSource.files[net];
        if (slot) {
          const clone = slot.buf.slice(0);
          req.splitBufs[net] = clone;
          transferables.push(clone);
        }
      }
    }

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (cancelled) return;
      worker.terminate();
      workerRef.current = null;

      if (!e.data.ok) {
        setError(e.data.error);
        setLoading(false);
        return;
      }

      const filtered = e.data.result as Record<Network, SiteRow[]>;
      setResult(filtered);
      const flat = networks.flatMap((n) => filtered[n] ?? []);
      onReady(filtered, flat);
      if (!networks.includes(tab)) setTab(networks[0] ?? "2G");
      setLoading(false);
    };

    worker.onerror = (e) => {
      if (cancelled) return;
      setError(e.message ?? "Worker error");
      setLoading(false);
    };

    // Transfer buffers to worker (zero-copy — no main thread freeze)
    worker.postMessage(req, transferables);

    return () => {
      cancelled = true;
      worker.terminate();
      workerRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, networks.join(","), states.join(","), threshold]);

  const totals = useMemo(() => {
    if (!result) return { total: 0, per: {} as Record<string, number> };
    const per: Record<string, number> = {};
    let total = 0;
    for (const n of networks) {
      per[n] = result[n]?.length ?? 0;
      total += per[n];
    }
    return { total, per };
  }, [result, networks]);

  const rowsForTab = result?.[tab] ?? [];
  const sourceLabel = rnaSource.mode === "single" ? "RNA Tracker" : "Hourly RNA files";

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Filter preview</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {loading
            ? `Parsing ${sourceLabel} in background…`
            : `Source: ${sourceLabel} · Verify counts before classifying.`}
        </p>
      </div>

      {/* Loading spinner */}
      {loading && (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
          <span className="text-sm">Parsing {sourceLabel}… this runs in the background</span>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive-foreground">
          {error}
        </div>
      )}

      {result && !loading && (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat label="Total sites" value={totals.total} highlight />
            {networks.map((n) => (
              <Stat key={n} label={`${n} sites`} value={totals.per[n] ?? 0} />
            ))}
          </div>

          <div className="flex gap-2 border-b border-border">
            {networks.map((n) => (
              <button
                key={n}
                onClick={() => setTab(n)}
                className={cn(
                  "-mb-px border-b-2 px-4 py-2 text-sm font-semibold transition",
                  tab === n
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {n} <span className="ml-1 text-xs opacity-70">({totals.per[n] ?? 0})</span>
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Site ID</th>
                  <th className="px-3 py-2 text-left">Cell ID</th>
                  <th className="px-3 py-2 text-left">State</th>
                  <th className="px-3 py-2 text-left">Partner</th>
                  <th className="px-3 py-2 text-right">Avail %</th>
                  <th className="px-3 py-2 text-right">Downtime (min)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rowsForTab.slice(0, 200).map((r, i) => (
                  <tr key={`${r["Site ID"]}-${i}`} className="hover:bg-muted/50">
                    <td className="px-3 py-1.5 font-mono">{r["Site ID"]}</td>
                    <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">{r["Cell ID"]}</td>
                    <td className="px-3 py-1.5">{r.State}</td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">{r["Tower Partner"]}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{r.availability.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-warning">{r.DOWNTIME.toFixed(2)}</td>
                  </tr>
                ))}
                {!rowsForTab.length && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                      No {tab} sites match filters
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {rowsForTab.length > 200 && (
              <div className="border-t border-border bg-muted/30 px-3 py-2 text-center text-xs text-muted-foreground">
                Showing first 200 of {rowsForTab.length} rows
              </div>
            )}
          </div>
        </>
      )}

      <div className="flex justify-between">
        <button
          onClick={onBack}
          className="rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
        >
          ← Back
        </button>
        <button
          disabled={loading || !totals.total}
          onClick={onNext}
          className="rounded-lg bg-primary px-6 py-2.5 font-semibold text-primary-foreground hover:bg-primary-glow disabled:cursor-not-allowed disabled:opacity-40"
        >
          Add RCA Input →
        </button>
      </div>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-4", highlight
      ? "border-primary/40 bg-gradient-to-br from-primary/10 to-transparent"
      : "border-border bg-card")}>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums">{value}</div>
    </div>
  );
}