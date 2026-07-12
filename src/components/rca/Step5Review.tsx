import { memo, useMemo, useState, useCallback, useRef, useEffect } from "react";
import { RCA_BUCKETS, highLevel } from "@/lib/rca/seeds";
import { saveLearned, saveCorrection, classifyFromLearned } from "@/lib/rca/storage";
import { useAuth } from "@/lib/auth-context";
import { detectChronicSites } from "@/lib/rca/chronicDetection";
import { classifyByPartner, detectContradiction } from "@/lib/rca/partnerClassify";
import { getDetailsSuggestions } from "@/lib/rca/suggestions";
import { recordAuditEntry, recordBatchAudit, type AuditEntry } from "@/lib/rca/auditTrail";
import type { ReviewRow } from "@/lib/rca/types";
import { cn } from "@/lib/utils";
import { ChronicSiteBadge } from "./ChronicSiteBadge";
import { SiteHistoryPanel } from "./SiteHistoryPanel";
import { UnmatchedFillModal } from "./UnmatchedFillModal";
import { SmartFillModal } from "./SmartFillModal";
import { BulkDetailsEditor } from "./BulkDetailsEditor";
import { FaultTemplates } from "./FaultTemplates";
import { KeywordChips } from "./KeywordChips";
import { applyTemplateToRow, type FaultTemplate } from "@/lib/rca/templates";
import { AlertTriangle } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";


type Props = {
  rows: ReviewRow[];
  onChange: (rows: ReviewRow[]) => void;
  onBack: () => void;
  onNext: () => void;
  voiceFilter?: string;
  onVoiceFilterChange?: (v: string) => void;
};

type ExtendedRow = ReviewRow & { _confidence?: number };
type SortKey = "Site ID" | "State" | "availability" | "RCA CATEGORY" | "Confidence" | null;

const LOW_CONFIDENCE_THRESHOLD = 0.6;

function confidenceColor(c?: number): string {
  if (!c || c === 0) return "bg-muted text-muted-foreground border-border";
  if (c >= 0.8) return "bg-success/15 text-success border-success/30";
  if (c >= 0.5) return "bg-warning/15 text-warning border-warning/30";
  return "bg-destructive/15 text-destructive border-destructive/30";
}

function confidenceLabel(source: string, c?: number): string {
  if (!c && c !== 0) return source;
  return `${source} ${Math.round(c * 100)}%`;
}

// â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
// Re-classify a single row using the now-updated learned mappings
// Used after an engineer correction to propagate to similar rows
// â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
function reclassifyRow(row: ExtendedRow): Partial<ReviewRow> | null {
  if (!row.DETAILS) return null;

  const partner = String(row["Tower Partner"] ?? "").trim();

  // Try learned first (now includes the just-saved correction)
  const learned = classifyFromLearned(row.DETAILS, partner);
  if (learned) {
    return {
      "RCA CATEGORY":      learned.category,
      "RCA BUCKET":        learned.bucket,
      "High Level Bucket": learned.high_level,
      _source:             "learned",
      _confidence:         (learned as any).confidence ?? 0.9,
    };
  }

  // Try partner classify
  const partnerCls = classifyByPartner(row.DETAILS, partner);
  if (partnerCls) {
    return {
      "RCA CATEGORY":      partnerCls.category,
      "RCA BUCKET":        partnerCls.bucket,
      "High Level Bucket": partnerCls.high_level,
      _source:             "seed",
      _confidence:         0.88,
    };
  }

  return null;
}

const SortIcon = memo(function SortIcon({ k, sortKey, sortAsc }: { k: SortKey; sortKey: SortKey; sortAsc: boolean }) {
  return sortKey === k ? (
    <span className="ml-1">{sortAsc ? "↑" : "↓"}</span>
  ) : (
    <span className="ml-1 opacity-30">⇕</span>
  );
});

export const Step5Review = memo(function Step5Review({ rows, onChange, onBack, onNext, voiceFilter, onVoiceFilterChange }: Props) {
  const { user } = useAuth();
  const [filter, setFilter]           = useState("");
  const [onlyUnmatched, setOnlyUnmatched] = useState(false);
  const [showFillModal, setShowFillModal] = useState(false);
  const [showSmartFill, setShowSmartFill] = useState(false);
  const [showBulkDetails, setShowBulkDetails] = useState(false);

  const [selected, setSelected]       = useState<Set<number>>(new Set());
  const [sortKey, setSortKey]         = useState<SortKey>(null);
  const [sortAsc, setSortAsc]         = useState(true);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [activeDetailIdx, setActiveDetailIdx] = useState<number | null>(null);
  const [propagated, setPropagated]   = useState<number>(0);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 100;

  const chronicSites = useMemo(() => detectChronicSites(rows), [rows]);

  useEffect(() => {
    if (voiceFilter !== undefined) setFilter(voiceFilter);
  }, [voiceFilter]);

  // Enforce project rule: empty DETAILS ⇒ empty category / bucket / HL.
  // Runs once per rows-identity; if any row has a category with no details,
  // clear it and push the sanitized rows back up.
  useEffect(() => {
    let dirty = false;
    const clean = rows.map((r) => {
      const noDetails = !String(r.DETAILS ?? "").trim();
      const hasClassification = !!(r["RCA CATEGORY"] || r["RCA BUCKET"] || r["High Level Bucket"]);
      if (noDetails && hasClassification) {
        dirty = true;
        return {
          ...r,
          "RCA CATEGORY": "",
          "RCA BUCKET": "",
          "High Level Bucket": "",
          _source: "",
          _confidence: 0,
        } as ReviewRow;
      }
      return r;
    });
    if (dirty) onChange(clean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  // Expose toggleUnmatched via window for VoiceController
  useEffect(() => {
    (window as any).__voiceSetOnlyUnmatched = setOnlyUnmatched;
    (window as any).__voiceGetOnlyUnmatched = () => onlyUnmatched;
    return () => {
      delete (window as any).__voiceSetOnlyUnmatched;
      delete (window as any).__voiceGetOnlyUnmatched;
    };
  }, [onlyUnmatched]);

  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkBucket, setBulkBucket]     = useState("");

  const undoStack = useRef<{ rows: ReviewRow[]; description: string }[]>([]);
  const [toast, setToast] = useState<{ msg: string; key: number } | null>(null);

  const networks = useMemo(() => {
    const set = new Set(rows.map((r) => r.Network));
    return (["2G", "3G", "4G"] as const).filter((n) => set.has(n));
  }, [rows]);
  const [tab, setTab] = useState<"2G" | "3G" | "4G">(networks[0] ?? "2G");

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((a) => !a);
    else { setSortKey(key); setSortAsc(true); }
  }

  const visible = useMemo(() => {
    const f = filter.toUpperCase();
    let items = rows
      .map((r, idx) => ({ row: r as ExtendedRow, idx }))
      .filter(({ row }) => {
        if (row.Network !== tab) return false;
        if (onlyUnmatched && row["RCA CATEGORY"]) return false;
        if (!f) return true;
        return (
          String(row["Site ID"]).includes(f) ||
          String(row.State).includes(f) ||
          String(row["RCA CATEGORY"]).toUpperCase().includes(f) ||
          String(row.DETAILS).toUpperCase().includes(f)
        );
      });

    if (sortKey) {
      items = [...items].sort((a, b) => {
        const cmp =
          sortKey === "availability"
            ? Number(a.row.availability) - Number(b.row.availability)
            : sortKey === "Confidence"
              ? ((a.row as ExtendedRow)._confidence ?? 0) - ((b.row as ExtendedRow)._confidence ?? 0)
              : String((a.row as Record<string, unknown>)[sortKey] ?? "").localeCompare(
                  String((b.row as Record<string, unknown>)[sortKey] ?? "")
                );
        return sortAsc ? cmp : -cmp;
      });
    }
    return items;
  }, [rows, filter, onlyUnmatched, tab, sortKey, sortAsc]);

  // Reset page when filter/tab/sort changes
  useEffect(() => { setPage(0); }, [filter, onlyUnmatched, tab, sortKey, sortAsc]);

  const totalPages = Math.ceil(visible.length / PAGE_SIZE);
  const clampedPage = Math.min(page, Math.max(0, totalPages - 1));
  const pageVisible = visible.slice(clampedPage * PAGE_SIZE, (clampedPage + 1) * PAGE_SIZE);

  // â•• Keyboard shortcuts â••••••••••••••••••••••••••••••••••••••••••••••••â¬
  const pageVisibleRef = useRef(pageVisible);
  pageVisibleRef.current = pageVisible;
  const confirmRowRef = useRef(confirmRow);
  confirmRowRef.current = confirmRow;
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === "f") {
        e.preventDefault();
        filterRef.current?.focus();
        return;
      }
      if (ctrl && e.key === "b") {
        e.preventDefault();
        setShowFillModal(true);
        return;
      }
      if (ctrl && e.key === "Enter") {
        e.preventDefault();
        const pv = pageVisibleRef.current;
        const target = pv.find((r) => r.row.DETAILS && r.row["RCA CATEGORY"] && r.row["RCA BUCKET"]);
        if (target) confirmRowRef.current(target.row);
        return;
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
  // update • patches a single row, triggers correction + feedback loop
  // â••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••â¬
  function update(idx: number, patch: Partial<ReviewRow>) {
    const next = rows.slice();
    const prev = next[idx];

    // ─── Rule: DETAILS is the source of truth ────────────────────────
    // If the user clears DETAILS, wipe category / bucket / high-level
    // so the row shows as empty (no AI/keyword guess allowed).
    const detailsCleared =
      "DETAILS" in patch && !String(patch.DETAILS ?? "").trim();

    if (detailsCleared) {
      next[idx] = {
        ...prev,
        DETAILS: "",
        "RCA CATEGORY": "",
        "RCA BUCKET": "",
        "High Level Bucket": "",
        _source: "",
        _confidence: 0,
      } as ExtendedRow;
      onChange(next);
      return;
    }

    // Detect a category correction
    const categoryChanged =
      patch["RCA CATEGORY"] &&
      prev["RCA CATEGORY"] &&
      patch["RCA CATEGORY"] !== prev["RCA CATEGORY"];

    if (categoryChanged) {
      saveCorrection(
        prev.DETAILS,
        prev["RCA CATEGORY"],
        patch["RCA CATEGORY"] as string,
        prev["RCA BUCKET"],
        (patch["RCA BUCKET"] as string) ?? prev["RCA BUCKET"],
        user?.id,
      );

      recordAuditEntry({
        site_id: String(prev["Site ID"]),
        action: "correction",
        before_category: prev["RCA CATEGORY"],
        before_bucket: prev["RCA BUCKET"],
        after_category: patch["RCA CATEGORY"] as string,
        after_bucket: (patch["RCA BUCKET"] as string) ?? prev["RCA BUCKET"],
        method: "manual",
        description: prev.DETAILS,
      });

      const pNorm = prev.DETAILS ? prev.DETAILS.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim() : "";
      const pTokens = new Set(pNorm ? pNorm.split(/\s+/).filter((t) => t.length > 2) : []);
      let propagateCount = 0;
      for (let i = 0; i < next.length; i++) {
        if (i === idx) continue;
        const r = next[i] as ExtendedRow;
        if (!r.DETAILS) continue;

        const isUnmatched = !r["RCA CATEGORY"];
        const isLowConf   = (r._confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD;
        const rNorm = r.DETAILS ? r.DETAILS.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim() : "";
        const rTokens = new Set(rNorm ? rNorm.split(/\s+/).filter((t) => t.length > 2) : []);
        let descMatch = false;
        if (pTokens.size > 0 && rTokens.size > 0) {
          let inter = 0;
          for (const t of pTokens) if (rTokens.has(t)) inter++;
          const union = pTokens.size + rTokens.size - inter;
          descMatch = union > 0 && inter / union >= 0.4;
        }

        if (!isUnmatched && !isLowConf && !descMatch) continue;

        const reclassified = reclassifyRow(r);
        if (reclassified) {
          next[i] = { ...r, ...reclassified };
          propagateCount++;
        }
      }

      if (propagateCount > 0) {
        setPropagated(propagateCount);
        setTimeout(() => setPropagated(0), 4000);
      }
    }
    const updated: ExtendedRow = { ...prev, ...patch };
    if (patch["RCA CATEGORY"]) {
      updated._confidence = 0.9;
      updated["High Level Bucket"] = highLevel(String(patch["RCA CATEGORY"]));
    }
    next[idx] = updated;

    if (
      ("DETAILS" in patch || "RCA CATEGORY" in patch || "RCA BUCKET" in patch) &&
      updated.DETAILS && updated["RCA CATEGORY"] && updated["RCA BUCKET"]
    ) {
      saveLearned(updated.DETAILS, updated["RCA CATEGORY"], updated["RCA BUCKET"], updated.DETAILS, user?.id);
    }
    onChange(next);
  }

  function confirmRow(row: ReviewRow) {
    if (row.DETAILS && row["RCA CATEGORY"] && row["RCA BUCKET"]) {
      saveLearned(row.DETAILS, row["RCA CATEGORY"], row["RCA BUCKET"], row.DETAILS, user?.id);

      // Also propagate to similar low-confidence/unmatched rows
      const next = rows.slice();
      let propagateCount = 0;
      for (let i = 0; i < next.length; i++) {
        const r = next[i] as ExtendedRow;
        const isUnmatched = !r["RCA CATEGORY"];
        const isLowConf   = (r._confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD;
        if (!isUnmatched && !isLowConf) continue;
        const reclassified = reclassifyRow(r);
        if (reclassified) {
          next[i] = { ...r, ...reclassified };
          propagateCount++;
        }
      }
      if (propagateCount > 0) {
        onChange(next);
        setPropagated(propagateCount);
        setTimeout(() => setPropagated(0), 4000);
      }
    }
  }

  function toggleSelect(idx: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });
  }

  function toggleSelectAll() {
    const pageIdxs = pageVisible.map((v) => v.idx);
    const allSelected = pageIdxs.every((i) => selected.has(i));
    if (allSelected) {
      setSelected((prev) => {
        const next = new Set(prev);
        pageIdxs.forEach((i) => next.delete(i));
        return next;
      });
    } else {
      setSelected((prev) => {
        const next = new Set(prev);
        pageIdxs.forEach((i) => next.add(i));
        return next;
      });
    }
  }

  function applyBulk() {
    if (!bulkCategory || !selected.size) return;
    const next = rows.slice();
    const auditEntries: Omit<AuditEntry, "id" | "timestamp">[] = [];
    for (const idx of selected) {
      const before = next[idx];
      auditEntries.push({
        site_id: String(before["Site ID"]),
        action: "bulk-edit",
        before_category: before["RCA CATEGORY"],
        before_bucket: before["RCA BUCKET"],
        after_category: bulkCategory,
        after_bucket: (bulkBucket || RCA_BUCKETS[bulkCategory]?.[0]) ?? "",
        method: "bulk-edit",
        description: before.DETAILS,
      });
      next[idx] = {
        ...before,
        "RCA CATEGORY":      bulkCategory,
        "RCA BUCKET":        (bulkBucket || RCA_BUCKETS[bulkCategory]?.[0]) ?? "",
        "High Level Bucket": highLevel(bulkCategory),
        _source:             "bulk-edit",
        _confidence:         0.9,
      };
    }
    recordBatchAudit(auditEntries);
    onChange(next);
    setSelected(new Set());
    setBulkCategory("");
    setBulkBucket("");
  }

  function bulkAutoCorrect() {
    if (!selected.size) return;
    const saved = rows.slice();
    const next = rows.slice();
    let corrected = 0;
    for (const idx of selected) {
      const r = next[idx] as ExtendedRow;
      if (!r.DETAILS) continue;
      const reclassified = reclassifyRow(r);
      if (reclassified) {
        next[idx] = { ...r, ...reclassified, _confidence: 0.9, _source: "bulk-edit" };
        corrected++;
      }
    }
    if (corrected === 0) return;
    undoStack.current.push({ rows: saved, description: `${corrected} row${corrected > 1 ? "s" : ""} auto-corrected` });
    onChange(next);
    setSelected(new Set());
    setToast({ msg: undoStack.current[undoStack.current.length - 1].description, key: Date.now() });
  }

  function undoBulk() {
    const entry = undoStack.current.pop();
    if (!entry) return;
    onChange(entry.rows);
    setToast(null);
  }

  function handleTemplateApply(t: FaultTemplate) {
    if (selected.size === 0) return;
    const next = rows.slice();
    for (const idx of selected) {
      applyTemplateToRow(next[idx], t, highLevel);
    }
    onChange(next);
    setSelected(new Set());
  }

  function handleChipApply(category: string, bucket: string) {
    if (selected.size === 0) return;
    const next = rows.slice();
    const hl = highLevel(category);
    for (const idx of selected) {
      next[idx]["RCA CATEGORY"] = category;
      next[idx]["RCA BUCKET"] = bucket;
      next[idx]["High Level Bucket"] = hl;
      next[idx]._source = "chip";
      next[idx]._confidence = 0.8;
      next[idx]._reason = `keyword chip "${category}/${bucket}"`;
    }
    onChange(next);
    setSelected(new Set());
  }

  function handleBulkDetailsApply(updates: Array<{ idx: number; details: string }>) {
    const next = rows.slice();
    for (const { idx, details } of updates) {
      const cleaned = String(details ?? "").trim();
      if (!cleaned) {
        // Empty DETAILS ⇒ empty classification (per project rule).
        next[idx] = {
          ...next[idx],
          DETAILS: "",
          "RCA CATEGORY": "",
          "RCA BUCKET": "",
          "High Level Bucket": "",
          _source: "",
          _confidence: 0,
        } as ExtendedRow;
      } else {
        next[idx] = { ...next[idx], DETAILS: cleaned };
        // Teach the classifier immediately if this row is fully populated.
        const r = next[idx];
        if (r["RCA CATEGORY"] && r["RCA BUCKET"]) {
          saveLearned(cleaned, r["RCA CATEGORY"], r["RCA BUCKET"], cleaned, user?.id);
        }
      }
    }
    onChange(next);
    setShowBulkDetails(false);
  }

  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const filterRef = useRef<HTMLInputElement>(null);
  const loadSuggestions = useCallback(
    async (idx: number, row: ExtendedRow) => {
      setActiveDetailIdx(idx);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        const s = await getDetailsSuggestions({
          category:    row["RCA CATEGORY"] ?? "",
          bucket:      row["RCA BUCKET"]   ?? "",
          siteId:      String(row["Site ID"]),
          currentRows: rows.map((r) => ({
            "Site ID":      r["Site ID"],
            "RCA CATEGORY": r["RCA CATEGORY"],
            "RCA BUCKET":   r["RCA BUCKET"],
            DETAILS:        r.DETAILS,
          })),
        });
        setSuggestions(s);
      }, 250);
    },
    [rows],
  );

  const stats = useMemo(() => {
    const total     = rows.length;
    const matched   = rows.filter((r) => r["RCA CATEGORY"]).length;
    const ai        = rows.filter((r) => r._source === "ai").length;
    const learned   = rows.filter((r) => r._source === "learned").length;
    const history   = rows.filter((r) => r._source === "history").length;
    const unmatched = rows.filter((r) => !r["RCA CATEGORY"]).length;
    const lowConf   = rows.filter(
      (r) => r["RCA CATEGORY"] && ((r as ExtendedRow)._confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD
    ).length;
    return { total, matched, ai, learned, history, unmatched, lowConf };
  }, [rows]);

  const visibleAllSelected =
    pageVisible.length > 0 && pageVisible.every((v) => selected.has(v.idx));

  const cats = Object.keys(RCA_BUCKETS);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Review & edit</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Tweak any value inline. Confirming a row teaches the AI. Changing a category
            auto-corrects and propagates to similar rows.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Pill label={`${stats.matched}/${stats.total} matched`}  tone="primary"  />
          <Pill label={`${stats.ai} AI`}                           tone="accent"   />
          <Pill label={`${stats.learned} learned`}                 tone="success"  />
          {stats.history   > 0 && <Pill label={`${stats.history} history`}  tone="warning" />}
          {stats.lowConf   > 0 && <Pill label={`${stats.lowConf} low conf`} tone="warning" />}
          {stats.unmatched > 0 && <Pill label={`${stats.unmatched} unmatched`} tone="danger" />}
        </div>
      </div>

      {/* Propagation toast */}
      {propagated > 0 && (
        <div className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm font-medium text-success animate-in fade-in">
          ✓  Correction applied • {propagated} similar row{propagated > 1 ? "s" : ""} automatically updated
        </div>
      )}

      {stats.unmatched > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <span className="text-sm font-medium text-warning">
            ⚠ {stats.unmatched} site{stats.unmatched > 1 ? "s" : ""} still have no RCA category
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setShowSmartFill(true)}
              className="rounded-lg bg-warning/20 px-3 py-1.5 text-xs font-semibold text-warning hover:bg-warning/30"
            >
              Smart fill →
            </button>
            <button
              onClick={() => setShowFillModal(true)}
              className="rounded-lg bg-warning/20 px-3 py-1.5 text-xs font-semibold text-warning hover:bg-warning/30"
            >
              Bulk fill →
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={filterRef}
          placeholder="Filter by site / state / category / details…"
          value={filter}
          onChange={(e) => { setFilter(e.target.value); onVoiceFilterChange?.(e.target.value); }}
          className="flex-1 rounded-md border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
          aria-label="Filter review table"
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={onlyUnmatched}
            onChange={(e) => setOnlyUnmatched(e.target.checked)}
            className="accent-[var(--color-primary)]"
          />
          Only unmatched
        </label>
      </div>

      <div className="flex gap-2 border-b border-border">
        {networks.map((n) => {
          const count     = rows.filter((r) => r.Network === n).length;
          const unmatched = rows.filter((r) => r.Network === n && !r["RCA CATEGORY"]).length;
          return (
            <button
              key={n}
              onClick={() => { setTab(n); setSelected(new Set()); }}
              className={cn(
                "-mb-px border-b-2 px-4 py-2 text-sm font-semibold transition",
                tab === n
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {n} <span className="ml-1 text-xs opacity-70">({count})</span>
              {unmatched > 0 && (
                <span className="ml-1 text-xs text-warning">·{unmatched} todo</span>
              )}
            </button>
          );
        })}
      </div>

      <SiteHistoryPanel
        siteIds={[...new Set(rows.map((r) => String(r["Site ID"]).toUpperCase().trim()))]}
      />

      <FaultTemplates
        onApply={handleTemplateApply}
        currentCategory={selected.size === 1 ? rows[[...selected][0]]?.["RCA CATEGORY"] : undefined}
        currentBucket={selected.size === 1 ? rows[[...selected][0]]?.["RCA BUCKET"] : undefined}
        currentDetails={selected.size === 1 ? rows[[...selected][0]]?.DETAILS : undefined}
      />

      {selected.size > 0 && (
        <div className="space-y-2 rounded-xl border border-border/60 bg-card/50 px-4 py-3">
          <div className="text-xs font-semibold text-muted-foreground">
            Quick-fill {selected.size} selected row{selected.size > 1 ? "s" : ""}
          </div>
          <KeywordChips
            detailsText={
              selected.size === 1 ? rows[[...selected][0]]?.DETAILS : undefined
            }
            onApply={handleChipApply}
          />
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-2 py-2">
                <input
                  type="checkbox"
                  checked={visibleAllSelected}
                  onChange={toggleSelectAll}
                  className="accent-[var(--color-primary)]"
                />
              </th>
              <th className="px-2 py-2 text-left">Net</th>
              <th className="px-2 py-2 text-left cursor-pointer select-none" onClick={() => toggleSort("Site ID")}>
                Site <SortIcon k="Site ID" sortKey={sortKey} sortAsc={sortAsc} />
              </th>
              <th className="px-2 py-2 text-left cursor-pointer select-none" onClick={() => toggleSort("State")}>
                State <SortIcon k="State" sortKey={sortKey} sortAsc={sortAsc} />
              </th>
              <th className="px-2 py-2 text-left">Partner</th>
              <th className="px-2 py-2 text-left cursor-pointer select-none" onClick={() => toggleSort("RCA CATEGORY")}>
                RCA Category <SortIcon k="RCA CATEGORY" sortKey={sortKey} sortAsc={sortAsc} />
              </th>
              <th className="px-2 py-2 text-left">Bucket</th>
              <th className="px-2 py-2 text-left">Details</th>
              <th className="px-2 py-2 text-left">FME</th>
              <th className="px-2 py-2 text-left cursor-pointer select-none" onClick={() => toggleSort("Confidence")}>
                Confidence <SortIcon k="Confidence" sortKey={sortKey} sortAsc={sortAsc} />
              </th>
              <th className="px-2 py-2 text-right cursor-pointer select-none" onClick={() => toggleSort("availability")}>
                Avail <SortIcon k="availability" sortKey={sortKey} sortAsc={sortAsc} />
              </th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pageVisible.map(({ row, idx }) => {
              const buckets    = RCA_BUCKETS[row["RCA CATEGORY"]] ?? [];
              const conf       = (row as ExtendedRow)._confidence;
              const isSelected = selected.has(idx);
              const isLowConf  = (conf ?? 1) < LOW_CONFIDENCE_THRESHOLD && !!row["RCA CATEGORY"];
              const datalistId = `dl-${idx}`;
              const contradiction = detectContradiction(row.DETAILS, row["Tower Partner"] || row.State || "");

              return (
                <tr
                  key={idx}
                  className={cn(
                    "hover:bg-muted/40",
                    !row["RCA CATEGORY"] && "bg-warning/5",
                    isLowConf && row["RCA CATEGORY"] && "bg-amber-500/5",
                    isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/20",
                  )}
                >
                  <td className="px-2 py-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(idx)}
                      className="accent-[var(--color-primary)]"
                    />
                  </td>
                  <td className="px-2 py-1 font-mono text-accent">{row.Network}</td>
                  <td className="px-2 py-1 font-mono whitespace-nowrap">
                    {row["Site ID"]}
                    <ChronicSiteBadge siteId={String(row["Site ID"])} chronicSites={chronicSites} />
                    {contradiction && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <AlertTriangle className="inline-block h-3.5 w-3.5 text-amber-500 ml-1 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{contradiction}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </td>
                  <td className="px-2 py-1">{row.State}</td>
                  <td className="px-2 py-1 text-muted-foreground">{row["Tower Partner"]}</td>
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1">
                      <select
                        value={row["RCA CATEGORY"]}
                        onChange={(e) =>
                          update(idx, { "RCA CATEGORY": e.target.value, "RCA BUCKET": "" })
                        }
                        className="w-full rounded border border-border bg-input px-1 py-0.5"
                      >
                        <option value="">•</option>
                        {cats.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                      {(row as any)._conflict && (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{(row as any)._conflict}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-1">
                    <select
                      value={row["RCA BUCKET"]}
                      onChange={(e) => update(idx, { "RCA BUCKET": e.target.value })}
                      className="w-full rounded border border-border bg-input px-1 py-0.5"
                    >
                      <option value="">•</option>
                      {buckets.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1 min-w-[200px] relative">
                    <input
                      list={datalistId}
                      value={row.DETAILS}
                      onChange={(e) => {
                        update(idx, { DETAILS: e.target.value });
                        loadSuggestions(idx, { ...row, DETAILS: e.target.value });
                      }}
                      onFocus={() => loadSuggestions(idx, row)}
                      onBlur={() =>
                        setTimeout(() => {
                          if (activeDetailIdx === idx) setActiveDetailIdx(null);
                        }, 200)
                      }
                      className="w-full rounded border border-border bg-input px-1 py-0.5"
                    />
                    {activeDetailIdx === idx && suggestions.length > 0 && (
                      <datalist id={datalistId}>
                        {suggestions.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    )}
                    <KeywordChips
                      detailsText={row.DETAILS}
                      onApply={(cat, bucket) => {
                        update(idx, { "RCA CATEGORY": cat, "RCA BUCKET": bucket });
                      }}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      value={row.FME}
                      onChange={(e) => update(idx, { FME: e.target.value })}
                      className="w-24 rounded border border-border bg-input px-1 py-0.5"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1.5 min-w-[80px]">
                      <div className="h-1.5 w-10 rounded-full bg-muted overflow-hidden shrink-0">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            !conf || conf === 0 ? "w-0" :
                            conf >= 0.8 ? "bg-success" :
                            conf >= 0.5 ? "bg-warning" : "bg-destructive"
                          )}
                          style={{ width: conf ? `${Math.round(conf * 100)}%` : "0%" }}
                        />
                      </div>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap",
                          confidenceColor(conf),
                        )}
                      >
                        {confidenceLabel(row._source, conf)}
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-1 text-right font-mono">{row.availability}</td>
                  <td className="px-2 py-1">
                    <button
                      onClick={() => confirmRow(row)}
                      title="Teach AI this mapping"
                      className="rounded bg-success/15 px-2 py-0.5 text-success hover:bg-success/25"
                    >
                      Learn
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-muted-foreground">
            <span>
              {clampedPage * PAGE_SIZE + 1}–{Math.min((clampedPage + 1) * PAGE_SIZE, visible.length)} of {visible.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={clampedPage === 0}
                onClick={() => setPage(clampedPage - 1)}
                className="rounded border border-border px-2 py-1 disabled:opacity-30 hover:text-foreground"
              >
                ← Prev
              </button>
              {totalPages <= 7
                ? Array.from({ length: totalPages }, (_, i) => (
                    <button
                      key={i}
                      onClick={() => setPage(i)}
                      className={cn(
                        "rounded px-2 py-1",
                        i === clampedPage ? "bg-primary text-primary-foreground" : "hover:text-foreground",
                      )}
                    >
                      {i + 1}
                    </button>
                  ))
                : (() => {
                    const pages: (number | string)[] = [];
                    pages.push(0);
                    if (clampedPage > 2) pages.push("…");
                    for (let i = Math.max(1, clampedPage - 1); i <= Math.min(totalPages - 2, clampedPage + 1); i++) {
                      pages.push(i);
                    }
                    if (clampedPage < totalPages - 3) pages.push("…");
                    if (totalPages > 1) pages.push(totalPages - 1);
                    return pages.map((p, i) =>
                      typeof p === "string" ? (
                        <span key={`e${i}`} className="px-1">{p}</span>
                      ) : (
                        <button
                          key={p}
                          onClick={() => setPage(p)}
                          className={cn(
                            "rounded px-2 py-1",
                            p === clampedPage ? "bg-primary text-primary-foreground" : "hover:text-foreground",
                          )}
                        >
                          {p + 1}
                        </button>
                      ),
                    );
                  })()}
              <button
                disabled={clampedPage >= totalPages - 1}
                onClick={() => setPage(clampedPage + 1)}
                className="rounded border border-border px-2 py-1 disabled:opacity-30 hover:text-foreground"
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Undo toast */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 flex items-center gap-3 rounded-2xl border border-border bg-card/95 px-5 py-3 shadow-2xl backdrop-blur animate-in slide-in-from-bottom-4">
          <span className="text-sm">{toast.msg}</span>
          <button
            onClick={undoBulk}
            className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground"
          >
            Undo
          </button>
          <button
            onClick={() => setToast(null)}
            className="text-muted-foreground hover:text-foreground text-xs"
          >
            ✕
          </button>
        </div>
      )}

      {/* Floating bulk-edit bar */}
      {selected.size > 0 && (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 flex items-center gap-3 rounded-2xl border border-border bg-card/95 px-5 py-3 shadow-2xl backdrop-blur">
          <span className="text-sm font-semibold text-primary">{selected.size} selected</span>
          <select
            value={bulkCategory}
            onChange={(e) => {
              setBulkCategory(e.target.value);
              setBulkBucket(RCA_BUCKETS[e.target.value]?.[0] ?? "");
            }}
            className="rounded-lg border border-border bg-input px-2 py-1.5 text-xs"
          >
            <option value=""> -  Category  - </option>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            value={bulkBucket}
            onChange={(e) => setBulkBucket(e.target.value)}
            disabled={!bulkCategory}
            className="rounded-lg border border-border bg-input px-2 py-1.5 text-xs disabled:opacity-40"
          >
            <option value=""> -  Bucket  - </option>
            {(RCA_BUCKETS[bulkCategory] ?? []).map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <button
            onClick={applyBulk}
            disabled={!bulkCategory}
            className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
          >
            Apply
          </button>
          <button
            onClick={bulkAutoCorrect}
            className="rounded-lg bg-success/20 px-4 py-1.5 text-xs font-semibold text-success hover:bg-success/30"
          >
            Auto-Correct
          </button>
          <button
            onClick={() => setShowBulkDetails(true)}
            className="rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            Edit Details
          </button>
          <button
            onClick={() => setSelected(new Set())}
            className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            ✕ Clear
          </button>
        </div>
      )}
      {showBulkDetails && (
        <BulkDetailsEditor
          rows={rows}
          selectedIndices={selected}
          onApply={handleBulkDetailsApply}
          onClose={() => setShowBulkDetails(false)}
        />
      )}

      <div className="flex justify-between">
        <button
          onClick={onBack}
          className="rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
        >
          ← Back
        </button>
        <button
          onClick={onNext}
          className="rounded-lg bg-primary px-6 py-2.5 font-semibold text-primary-foreground hover:bg-primary-glow"
        >
          {stats.unmatched > 0
            ? `Export (${stats.unmatched} unmatched) →`
            : "Confirm & Export →"}
        </button>
      </div>

      {showFillModal && (
        <UnmatchedFillModal
          rows={rows}
          onApply={(updated) => {
            onChange(updated);
            setShowFillModal(false);
          }}
          onClose={() => setShowFillModal(false)}
        />
      )}
      {showSmartFill && (
        <SmartFillModal
          rows={rows}
          onApply={(updated) => {
            onChange(updated);
            setShowSmartFill(false);
          }}
          onClose={() => setShowSmartFill(false)}
        />
      )}

    </div>
  );
});

const Pill = memo(function Pill({
  label,
  tone,
}: {
  label: string;
  tone: "primary" | "accent" | "success" | "warning" | "danger";
}) {
  const map = {
    primary: "bg-primary/15 text-primary border-primary/30",
    accent:  "bg-accent/15 text-accent border-accent/30",
    success: "bg-success/15 text-success border-success/30",
    warning: "bg-warning/15 text-warning border-warning/30",
    danger:  "bg-destructive/15 text-destructive border-destructive/30",
  };
  return (
    <span className={cn("rounded-full border px-2.5 py-1 font-medium", map[tone])}>
      {label}
    </span>
  );
});