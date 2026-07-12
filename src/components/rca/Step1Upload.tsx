import { useRef, useState } from "react";
import { saveFmeMappings, getFmeMap } from "@/lib/rca/storage";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

type NetworkSlot = {
  name: string;
  size: number;
  buf: ArrayBuffer;
};

type NetworkFiles = {
  "2G": NetworkSlot | null;
  "3G": NetworkSlot | null;
  "4G": NetworkSlot | null;
};

export type RnaSource =
  | { mode: "single"; buf: ArrayBuffer; name: string }
  | { mode: "split"; files: NetworkFiles };

type Props = {
  onLoaded: (source: RnaSource) => void;
  onNext: () => void;
  current: RnaSource | null;
};

function detectNetwork(filename: string): "2G" | "3G" | "4G" | null {
  const upper = filename.toUpperCase();
  if (upper.includes("4G") || upper.includes("4_G") || upper.includes("LTE")) return "4G";
  if (
    upper.includes("3G") ||
    upper.includes("3_G") ||
    upper.includes("WCDMA") ||
    upper.includes("UMTS")
  )
    return "3G";
  if (upper.includes("2G") || upper.includes("2_G") || upper.includes("GSM")) return "2G";
  return null;
}

const NETWORKS = ["2G", "3G", "4G"] as const;
type Network = (typeof NETWORKS)[number];

const NETWORK_COLOR: Record<Network, string> = {
  "2G": "text-emerald-400 border-emerald-500/50 bg-emerald-500/10",
  "3G": "text-blue-400 border-blue-500/50 bg-blue-500/10",
  "4G": "text-violet-400 border-violet-500/50 bg-violet-500/10",
};

export function Step1Upload({ onLoaded, onNext, current }: Props) {
  const { user } = useAuth();
  const fmeRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"single" | "split">(
    current?.mode === "split" ? "split" : "single",
  );
  const [singleFile, setSingleFile] = useState<{
    name: string;
    size: number;
    buf: ArrayBuffer;
  } | null>(
    current?.mode === "single"
      ? { name: current.name, size: current.buf.byteLength, buf: current.buf }
      : null,
  );
  const [splitFiles, setSplitFiles] = useState<NetworkFiles>(
    current?.mode === "split" ? current.files : { "2G": null, "3G": null, "4G": null },
  );
  const splitFilesRef = useRef(splitFiles);
  splitFilesRef.current = splitFiles;

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fmeCount, setFmeCount] = useState(() => Object.keys(getFmeMap()).length);

  // ── single-file handler (RNA Tracker) ────────────────────────────────────

  async function handleSingleFile(file: File) {
    setError(null);
    setLoading(true);
    try {
      if (!file.name.toLowerCase().endsWith(".xlsb"))
        throw new Error("RNA Tracker must be a .xlsb file");
      const buf = await file.arrayBuffer();
      setSingleFile({ name: file.name, size: file.size, buf });
      onLoaded({ mode: "single", buf, name: file.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  // ── split-file handler (Hourly per-network files) ─────────────────────────

  async function handleSplitFile(file: File, forceNetwork?: Network) {
    setError(null);
    if (!file.name.toLowerCase().endsWith(".xlsb")) {
      setError("Each network file must be a .xlsb file");
      return;
    }
    const detected = forceNetwork ?? detectNetwork(file.name);
    if (!detected) {
      setError(
        `Could not detect network (2G/3G/4G) from filename "${file.name}". ` +
          "Rename the file to include 2G, 3G or 4G, or use the individual slot buttons.",
      );
      return;
    }
    const buf = await file.arrayBuffer();
    const updated: NetworkFiles = {
      ...splitFilesRef.current,
      [detected]: { name: file.name, size: file.size, buf },
    };
    setSplitFiles(updated);
    if (NETWORKS.some((n) => updated[n] !== null)) {
      onLoaded({ mode: "split", files: updated });
    }
  }

  async function handleMultiDrop(files: FileList) {
    for (const file of Array.from(files)) await handleSplitFile(file);
  }

  async function handleFme(file: File) {
    setError(null);
    try {
      const { parseFmeUpload } = await import("@/lib/rca/exporter");
      const map = await parseFmeUpload(file);
      saveFmeMappings(map, user?.id);
      setFmeCount(Object.keys(getFmeMap()).length);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const canContinue =
    mode === "single" ? singleFile !== null : NETWORKS.some((n) => splitFiles[n] !== null);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Upload source files</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use the <strong>RNA Tracker</strong> when available — it has all networks in one
          file. If you only have the daily hourly reports, switch to <strong>Hourly files</strong>{" "}
          mode.
        </p>
      </div>

      {/* Mode toggle */}
      <div className="inline-flex rounded-lg border border-border bg-card p-1 gap-1">
        {(["single", "split"] as const).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={cn(
              "rounded-md px-4 py-1.5 text-sm font-medium transition-all",
              mode === m
                ? "bg-primary text-primary-foreground shadow"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m === "single" ? "📡 RNA Tracker" : "📁 Hourly files (2G / 3G / 4G)"}
          </button>
        ))}
      </div>

      {/* ── SINGLE MODE — RNA Tracker ── */}
      {mode === "single" && (
        <button
          type="button"
          onClick={() => {
            const inp = document.createElement("input");
            inp.type = "file";
            inp.accept = ".xlsb";
            inp.onchange = (e) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (f) handleSingleFile(f);
            };
            inp.click();
          }}
          className="group w-full rounded-xl border border-dashed border-border bg-card p-6 text-left transition-all hover:border-primary hover:bg-card/80"
        >
          <div className="text-xs font-medium uppercase tracking-wider text-primary">Required</div>
          <div className="mt-2 text-lg font-semibold">Airtel RNA Tracker</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Single .xlsb file — contains 2G CA, 3G CA and 4G CA sheets
          </div>
          {singleFile && (
            <div className="mt-3 rounded-md bg-muted px-3 py-2 text-xs font-mono">
              📄 {singleFile.name}{" "}
              <span className="text-muted-foreground">
                ({(singleFile.size / 1024).toFixed(0)} KB)
              </span>
            </div>
          )}
        </button>
      )}

      {/* ── SPLIT MODE — Hourly per-network files ── */}
      {mode === "split" && (
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
            Upload the daily <strong>2G / 3G / 4G Hourly RNA</strong> files. Each is parsed using
            its <code>Global-2G</code> / <code>Global-3G</code> / <code>Global-4G</code> sheet,
            which has the same columns as the RNA Tracker. The app will process them identically.
          </div>

          {/* Drop-all zone */}
          <div
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/50 px-6 py-5 text-center text-sm text-muted-foreground transition-all hover:border-primary hover:bg-card/80"
            onClick={() => {
              const inp = document.createElement("input");
              inp.type = "file";
              inp.accept = ".xlsb";
              inp.multiple = true;
              inp.onchange = (ev) => {
                const files = (ev.target as HTMLInputElement).files;
                if (files) handleMultiDrop(files);
              };
              inp.click();
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files) handleMultiDrop(e.dataTransfer.files);
            }}
          >
            <span className="text-2xl">📁</span>
            <span>
              <strong className="text-foreground">Drop all 3 files here</strong> or click to browse
            </span>
            <span className="text-xs">
              Network detected automatically from filename (2G / 3G / 4G)
            </span>
          </div>

          {/* Per-network slots */}
          <div className="grid gap-3 md:grid-cols-3">
            {NETWORKS.map((net) => {
              const slot = splitFiles[net];
              return (
                <button
                  key={net}
                  type="button"
                  onClick={() => {
                    const inp = document.createElement("input");
                    inp.type = "file";
                    inp.accept = ".xlsb";
                    inp.onchange = (ev) => {
                      const f = (ev.target as HTMLInputElement).files?.[0];
                      if (f) handleSplitFile(f, net);
                    };
                    inp.click();
                  }}
                  className={cn(
                    "rounded-xl border border-dashed p-4 text-left transition-all hover:bg-card/80",
                    slot
                      ? NETWORK_COLOR[net]
                      : "border-border bg-card text-muted-foreground hover:border-primary",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold">{net}</span>
                    {slot ? (
                      <span className="text-xs rounded-full bg-white/10 px-2 py-0.5">
                        ✓  loaded
                      </span>
                    ) : (
                      <span className="text-xs opacity-60">click to upload</span>
                    )}
                  </div>
                  {slot ? (
                    <div className="mt-2 truncate text-xs font-mono opacity-80">
                      {slot.name} ({(slot.size / 1024).toFixed(0)} KB)
                    </div>
                  ) : (
                    <div className="mt-2 text-xs opacity-50">{net} Hourly RNA .xlsb</div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Remove buttons */}
          {NETWORKS.some((n) => splitFiles[n]) && (
            <div className="flex flex-wrap gap-2 pt-1">
              {NETWORKS.filter((n) => splitFiles[n]).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    const updated: NetworkFiles = { ...splitFiles, [n]: null };
                    setSplitFiles(updated);
                    if (NETWORKS.some((x) => updated[x] !== null))
                      onLoaded({ mode: "split", files: updated });
                  }}
                  className="rounded-full border border-destructive/30 bg-destructive/10 px-3 py-0.5 text-xs text-destructive-foreground hover:bg-destructive/20"
                >
                  ✕ Remove {n}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FME */}
      <button
        type="button"
        onClick={() => fmeRef.current?.click()}
        className="group w-full rounded-xl border border-dashed border-border bg-card p-5 text-left transition-all hover:border-accent hover:bg-card/80"
      >
        <div className="text-xs font-medium uppercase tracking-wider text-accent">Optional</div>
        <div className="mt-1 text-base font-semibold">FME Assignment Sheet</div>
        <div className="mt-0.5 text-sm text-muted-foreground">
          .xlsx with Site ID + FME Name columns
        </div>
        <div className="mt-2 rounded-md bg-muted px-3 py-1.5 text-xs">
          <span className="font-mono text-success">{fmeCount}</span>{" "}
          <span className="text-muted-foreground">site mappings stored</span>
        </div>
        <input
          ref={fmeRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFme(f);
          }}
        />
      </button>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive-foreground">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <button
          disabled={!canContinue || loading}
          onClick={onNext}
          className="rounded-lg bg-primary px-6 py-2.5 font-semibold text-primary-foreground transition hover:bg-primary-glow disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? "Reading file..." : "Continue →"}
        </button>
      </div>
    </div>
  );
}
