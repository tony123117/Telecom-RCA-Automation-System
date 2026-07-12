import { memo, useRef, useState } from "react";
import {
  parseRcaTextFull,
  baseSiteId,
  isDurationOnly,
  type ParseResult,
} from "@/lib/rca/textParser";
import { parseRcaExcel } from "@/lib/rca/excelRcaParser";
import { parseExcelFile, parseExcelPreview } from "@/lib/rca/xlsbParser";
import { preprocessWhatsApp, normalizeDomainText, type PreprocessResult } from "@/lib/rca/whatsappPreprocess";
import { highLevel, SEEDS, bucketsFor } from "@/lib/rca/seeds";
import { classifyFromLearned, getFme, getSiteHistoryBulk } from "@/lib/rca/storage";
import { classifyByPartner, normalizePartner, stripCascadeNoise } from "@/lib/rca/partnerClassify";
import { classifyWithGemini, parseCascadeLinesWithAI } from "@/lib/rca/geminiClassify";
import { classifyWithFallback } from "@/lib/rca/fallback";
import { recordBatchAudit } from "@/lib/rca/auditTrail";
import type { RcaEvent, ReviewRow, SiteRow } from "@/lib/rca/types";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

type Props = {
  sites: SiteRow[];
  rcaText: string;
  onTextChange: (t: string) => void;
  onComplete: (rows: ReviewRow[]) => void;
  onBack: () => void;
};

type ColMap = { site_id: string; partner: string; description: string; duration: string };
type PreviewState = {
  file: File;
  headers: string[];
  sample: Record<string, string>[];
  colMap: ColMap;
};

type PastePreview = {
  totalSites: number;
  cascadeGroups: number;
  cascadedSites: number;
  partners: string[];
  shortDuration: number;
  unparseable: number;
  unparseableLines: string[];
};

function computePastePreview(parsed: ParseResult): PastePreview {
  const events = parsed.events;
  const cascaded = events.filter((e) => e.is_cascaded);
  const rootsWithCascades = new Set(cascaded.map((e) => e.root_site).filter(Boolean) as string[]);
  return {
    totalSites: events.length,
    cascadeGroups: rootsWithCascades.size,
    cascadedSites: cascaded.length,
    partners: [...new Set(events.map((e) => e.partner).filter(Boolean))],
    shortDuration: events.filter((e) => e._short_duration).length,
    unparseable: parsed.unparsedCascadeLines.length,
    unparseableLines: parsed.unparsedCascadeLines,
  };
}

function guessCol(headers: string[], candidates: string[]): string {
  for (const c of candidates) {
    const found = headers.find((h) => h.toLowerCase().includes(c.toLowerCase()));
    if (found) return found;
  }
  return "";
}

function resolvePartner(rnaTrackerValue: unknown, whatsappPartner: string): string {
  if (rnaTrackerValue == null) return normalizePartner(whatsappPartner);
  const s = String(rnaTrackerValue).trim();
  if (s === "") return "";
  return normalizePartner(s);
}

function partnerPrefix(partner: string): string | null {
  const p = (partner || "").toUpperCase();
  if (!p) return null;
  if (p.includes("I H S") || p.includes("IHS") || p === "SWAP") return "I H S";
  if (p.includes("ATC") || p.includes("HELIOS") || p.includes("AMERICAN TOWER")) return "ATC";
  if (p.includes("PAT")) return "PAT";
  if (p.includes("AIRTEL") || p === "IPT") return "AIRTEL";
  if (p.includes("HUAWEI") || p === "ZTE" || p === "NOKIA" || p === "ERICSSON") return "HUAWEI";
  return null;
}

const HL: Record<string, string> = {
  "I H S PASSIVE FAULT": "Passive",
  "ATC PASSIVE FAULT": "Passive",
  "PAT PASSIVE FAULT": "Passive",
  "AIRTEL PASSIVE FAULT": "Passive",
  "HUAWEI ACTIVE FAULT": "Active",
  "OTHER COLLO FAULT": "Passive",
  FIBER: "Fiber",
  OTHERS: "Others",
};

function classifyFromSiteClass(siteClass: string | undefined): string | null {
  if (!siteClass) return null;
  const s = siteClass.toUpperCase();
  // Site classification may already be a full category string like "I H S PASSIVE FAULT"
  if (s.includes("I H S PASSIVE FAULT") || s.includes("IHS PASSIVE")) return "I H S PASSIVE FAULT";
  if (s.includes("ATC PASSIVE FAULT") || s.includes("ATC PASSIVE")) return "ATC PASSIVE FAULT";
  if (s.includes("PAT PASSIVE FAULT") || s.includes("PAT PASSIVE")) return "PAT PASSIVE FAULT";
  if (s.includes("AIRTEL PASSIVE FAULT") || s.includes("AIRTEL PASSIVE"))
    return "AIRTEL PASSIVE FAULT";
  if (s.includes("HUAWEI ACTIVE FAULT") || s.includes("HUAWEI ACTIVE"))
    return "HUAWEI ACTIVE FAULT";
  // Fall back to partner-like matching on the raw value
  if (s.includes("I H S") || s.includes("IHS") || s === "SWAP") return "I H S PASSIVE FAULT";
  if (s.includes("ATC") || s.includes("HELIOS")) return "ATC PASSIVE FAULT";
  if (s.includes("PAT")) return "PAT PASSIVE FAULT";
  if (s.includes("AIRTEL")) return "AIRTEL PASSIVE FAULT";
  if (s.includes("HUAWEI") || s === "ZTE" || s === "NOKIA" || s === "ERICSSON")
    return "HUAWEI ACTIVE FAULT";
  return null;
}

// High-priority description-driven overrides. Return null when no rule applies.
function applyRuleOverrides(
  desc: string,
  partner: string,
  siteClass?: string,
): {
  category: string;
  bucket: string;
  high_level: string;
  source: string;
  confidence: number;
} | null {
  const d = (desc || "").toLowerCase();

  if (d.includes("fme to investigate")) {
    return {
      category: "OTHERS",
      bucket: "OTHERS",
      high_level: "Others",
      source: "rule",
      confidence: 1,
    };
  }

  const prefix = partnerPrefix(partner);

  function resolvePmCat(): string {
    return (
      classifyFromSiteClass(siteClass) ??
      (prefix === "I H S"
        ? "I H S PASSIVE FAULT"
        : prefix === "ATC"
          ? "ATC PASSIVE FAULT"
          : prefix === "PAT"
            ? "PAT PASSIVE FAULT"
            : prefix === "AIRTEL"
              ? "AIRTEL PASSIVE FAULT"
              : prefix === "HUAWEI"
                ? "HUAWEI ACTIVE FAULT"
                : "OTHERS")
    );
  }

  if (/\bppm\b/.test(d)) {
    const cat = resolvePmCat();
    return {
      category: cat,
      bucket: "PLANNED/PROJECT WORK",
      high_level: HL[cat] ?? "Others",
      source: "rule",
      confidence: cat === "OTHERS" ? 0.6 : 1,
    };
  }

  if (/\bhybrid\b/.test(d)) {
    const cat = resolvePmCat();
    return {
      category: cat,
      bucket: "AMF PANEL",
      high_level: HL[cat] ?? "Others",
      source: "rule",
      confidence: cat === "OTHERS" ? 0.6 : 1,
    };
  }

  return null;
}

const PLACEHOLDER = `Paste WhatsApp RCA. Example:

*ATC MANAGED*
IM0032 sync delay = 45mins
IM0044 DG fail to start = 120mins

*IHS MANAGED*
22 sites (IM0677, IM0062, IM0091): cascaded power outage = 90mins`;

const FileListItem = memo(function FileListItem({ file, onRemove }: { file: File; onRemove: (name: string) => void }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-sm">📄</span>
        <span className="truncate text-xs font-medium">{file.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          ({(file.size / 1024).toFixed(0)} KB)
        </span>
      </div>
      <button
        onClick={() => onRemove(file.name)}
        className="ml-2 shrink-0 text-xs text-destructive hover:underline"
      >
        Remove
      </button>
    </div>
  );
});

// ── Levenshtein distance for spelling auto-correction ────────────────
function levenshtein(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  const matrix: number[][] = [];
  for (let i = 0; i <= bn; i++) matrix[i] = [i];
  for (let j = 0; j <= an; j++) matrix[0][j] = j;
  for (let i = 1; i <= bn; i++) {
    for (let j = 1; j <= an; j++) {
      if (b[i - 1] === a[j - 1]) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1,
        );
      }
    }
  }
  return matrix[bn][an];
}

let _seedVocab: Set<string> | null = null;
function getSeedVocab(): Set<string> {
  if (_seedVocab) return _seedVocab;
  _seedVocab = new Set<string>();
  for (const key of Object.keys(SEEDS)) {
    for (const w of key.split(/\s+/)) {
      if (w.length > 3) _seedVocab.add(w);
    }
  }
  return _seedVocab;
}

function fuzzyCorrectDescription(desc: string): string {
  const words = desc.toLowerCase().split(/\s+/);
  const vocab = getSeedVocab();
  const corrected = words.map((w) => {
    if (w.length <= 3 || vocab.has(w)) return w;
    // Skip site IDs (e.g. IM0308, BN0016), numbers, hex tokens
    if (/^[a-z]{2}\d{4}$/i.test(w) || /^\d+$/.test(w) || /^[a-f0-9]{6,}$/i.test(w)) return w;
    // Skip tokens with special chars (likely compound terms or paths)
    if (/[-/()\[\]{}.,]/.test(w)) return w;
    let best = w;
    let bestDist = 3;
    for (const sw of vocab) {
      const d = levenshtein(w, sw);
      if (d < bestDist) {
        bestDist = d;
        best = sw;
      }
    }
    return best;
  });
  return corrected.join(" ");
}

export function Step4RcaInput({ sites, rcaText, onTextChange, onComplete, onBack }: Props) {
  const [excelFiles, setExcelFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [preprocess, setPreprocess] = useState<PreprocessResult | null>(null);
  // When OFF: sites with no RCA details are left blank (fill manually in Step 5)
  // When ON:  sites with no RCA details get their partner's default category/bucket
  const [autoFillMissing, setAutoFillMissing] = useState(false);
  const [pastePreview, setPastePreview] = useState<PastePreview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [failedAiSites, setFailedAiSites] = useState<Array<{ site_id: string; description: string; partner: string }>>([]);
  const [showUnparseable, setShowUnparseable] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function addFiles(incoming: FileList | null) {
    if (!incoming) return;
    const next = [...excelFiles];
    for (const f of Array.from(incoming)) {
      if (!next.find((x) => x.name === f.name)) next.push(f);
    }
    if (incoming[0]) showPreview(incoming[0], next);
    else setExcelFiles(next);
  }

  async function showPreview(file: File, allFiles: File[]) {
    try {
      const { headers, rows: sample } = await parseExcelPreview(file, 5);
      const colMap: ColMap = {
        site_id: guessCol(headers, ["site id", "site_id", "siteid", "site"]),
        partner: guessCol(headers, ["partner", "tower partner", "towerpartner", "operator"]),
        description: guessCol(headers, [
          "description",
          "details",
          "rca",
          "fault",
          "reason",
          "remarks",
        ]),
        duration: guessCol(headers, ["duration", "mins", "minutes", "downtime", "outage"]),
      };
      setPreview({ file, headers, sample, colMap });
      setExcelFiles(allFiles);
    } catch {
      setExcelFiles(allFiles);
    }
  }

  function removeFile(name: string) {
    setExcelFiles((prev) => prev.filter((f) => f.name !== name));
    if (preview?.file.name === name) setPreview(null);
  }

  function downloadTemplate() {
    const data = [
      {
        site_id: "IM0308",
        partner: "ATC",
        description: "DG fail to start battery flat",
        duration_mins: 120,
      },
      {
        site_id: "IM0044",
        partner: "I H S",
        description: "Sync delay on hybrid unit",
        duration_mins: 45,
      },
      {
        site_id: "IM0677",
        partner: "HUAWEI",
        description: "RRU fault on sector 1",
        duration_mins: 90,
      },
      {
        site_id: "IM0091",
        partner: "ATC",
        description: "Microwave link degradation",
        duration_mins: 60,
      },
      {
        site_id: "IM0055",
        partner: "I H S",
        description: "Impacted by fiber failure between nodes",
        duration_mins: 180,
      },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "RCA Input");
    XLSX.writeFile(wb, "rca-input-template.xlsx");
  }

  // ── Count-based pattern: "7*4G sites" or "5 sites" in raw text ──────
  // Extracted BEFORE preprocessing so the count isn't lost.
  function extractCountPattern(raw: string): { count: number; network: string } | null {
    const m = raw.match(/(\d+)\s*\*?\s*([234]G)?\s*sites/i);
    if (!m) return null;
    return { count: parseInt(m[1], 10), network: (m[2] || "").toUpperCase() };
  }

  // ── Propagation helpers ──────────────────────────────────────────────
  function normDesc(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
  }
  function descSimilar(a: string, b: string): boolean {
    const na = normDesc(a); const nb = normDesc(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const ta = new Set(na.split(/\s+/).filter((t) => t.length > 2));
    const tb = new Set(nb.split(/\s+/).filter((t) => t.length > 2));
    if (ta.size === 0 || tb.size === 0) return false;
    let inter = 0;
    for (const t of ta) if (tb.has(t)) inter++;
    const union = ta.size + tb.size - inter;
    return union > 0 && inter / union >= 0.4;
  }

  /** Propagate classification to rows with similar DETAILS text (≥40% token overlap) */
  function propagateByDescriptionSimilarity(rows: any[]) {
    const groups: number[][] = [];
    const assigned = new Set<number>();
    for (let i = 0; i < rows.length; i++) {
      if (assigned.has(i) || !rows[i].DETAILS) continue;
      const group = [i]; assigned.add(i);
      for (let j = i + 1; j < rows.length; j++) {
        if (assigned.has(j) || !rows[j].DETAILS) continue;
        if (descSimilar(rows[i].DETAILS, rows[j].DETAILS)) { group.push(j); assigned.add(j); }
      }
      if (group.length > 1) groups.push(group);
    }
    for (const g of groups) {
      const counts = new Map<string, number>();
      for (const idx of g) { const cat = rows[idx]["RCA CATEGORY"]; if (cat) counts.set(cat, (counts.get(cat) ?? 0) + 1); }
      if (counts.size === 0) continue;
      const bestCat = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      let bestBucket = "", bestHl = "", bestSource = ""; let bestConf = 0;
      for (const idx of g) {
        const r = rows[idx];
        if (r["RCA CATEGORY"] === bestCat && (r._confidence ?? 0) > bestConf) {
          bestBucket = r["RCA BUCKET"]; bestHl = r["High Level Bucket"]; bestConf = r._confidence ?? 0; bestSource = r._source;
        }
      }
      for (const idx of g) {
        const cur = rows[idx];
        if (cur["RCA CATEGORY"] !== bestCat) {
          if ((cur._confidence ?? 0) >= 0.9) continue;
          if (cur._reason) rows[idx]._conflict = `propagation: description-group changed "${cur["RCA CATEGORY"]}" (${cur._source} ${Math.round((cur._confidence ?? 0) * 100)}%) → consensus "${bestCat}"`;
          rows[idx]["RCA CATEGORY"] = bestCat; rows[idx]["RCA BUCKET"] = bestBucket; rows[idx]["High Level Bucket"] = bestHl;
          rows[idx]._source = "consensus"; rows[idx]._reason = `description-similarity group (${g.length} sites, matched "${bestCat}")`; rows[idx]._confidence = 0.75;
        }
      }
    }
  }

  /** Within each zone, propagate the majority classification to blank sites */
  function propagateByZone(rows: any[]) {
    const zoneMap = new Map<string, number[]>();
    for (let i = 0; i < rows.length; i++) {
      const zone = rows[i].Zone || rows[i].Region || "";
      if (!zone) continue;
      if (!zoneMap.has(zone)) zoneMap.set(zone, []);
      zoneMap.get(zone)!.push(i);
    }
    for (const [, indices] of zoneMap) {
      if (indices.length < 3) continue;
      const counts = new Map<string, number>(); let totalClassified = 0;
      for (const idx of indices) { const cat = rows[idx]["RCA CATEGORY"]; if (cat) { counts.set(cat, (counts.get(cat) ?? 0) + 1); totalClassified++; } }
      if (totalClassified < 2) continue;
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      const [topCat, topCount] = sorted[0];
      if (topCount / totalClassified < 0.6) continue;
      let topBucket = "", topHl = "";
      for (const idx of indices) { if (rows[idx]["RCA CATEGORY"] === topCat) { topBucket = rows[idx]["RCA BUCKET"]; topHl = rows[idx]["High Level Bucket"]; break; } }
      for (const idx of indices) {
        const cur = rows[idx];
        if (!cur["RCA CATEGORY"]) {
          rows[idx]["RCA CATEGORY"] = topCat; rows[idx]["RCA BUCKET"] = topBucket; rows[idx]["High Level Bucket"] = topHl;
          rows[idx]._source = "consensus"; rows[idx]._reason = `zone "${rows[idx].Zone || rows[idx].Region}" majority (${topCount}/${totalClassified} sites)`; rows[idx]._confidence = 0.7;
        } else if (cur["RCA CATEGORY"] !== topCat && (cur._confidence ?? 0) < 0.9) {
          if (cur._reason) rows[idx]._conflict = `propagation: zone-majority changed "${cur["RCA CATEGORY"]}" (${cur._source} ${Math.round((cur._confidence ?? 0) * 100)}%) → "${topCat}"`;
          rows[idx]["RCA CATEGORY"] = topCat; rows[idx]["RCA BUCKET"] = topBucket; rows[idx]["High Level Bucket"] = topHl;
          rows[idx]._source = "consensus"; rows[idx]._reason = `zone "${rows[idx].Zone || rows[idx].Region}" majority (${topCount}/${totalClassified} sites)`; rows[idx]._confidence = Math.max(rows[idx]._confidence ?? 0, 0.7);
        }
      }
    }
  }

  /** Fill blank rows by matching DOWNTIME within ±5 minutes of a classified site */
  function propagateByDowntime(rows: any[]) {
    const DOWNTIME_MATCH_WINDOW = 5;
    const downtimeMatches: Array<{ downtime: number; cat: string; bucket: string; hl: string }> = [];
    for (const r of rows) { const d = r.DOWNTIME; if (r["RCA CATEGORY"] && d > 0) downtimeMatches.push({ downtime: d, cat: r["RCA CATEGORY"], bucket: r["RCA BUCKET"], hl: r["High Level Bucket"] }); }
    for (const r of rows) {
      if (r["RCA CATEGORY"] && (r._confidence ?? 0) >= 0.9) continue;
      if (r["RCA CATEGORY"]) continue; const d = r.DOWNTIME; if (d <= 0) continue;
      for (const m of downtimeMatches) {
        if (Math.abs(d - m.downtime) <= DOWNTIME_MATCH_WINDOW) {
          r["RCA CATEGORY"] = m.cat; r["RCA BUCKET"] = m.bucket; r["High Level Bucket"] = m.hl;
          r._source = "matched"; r._reason = `downtime ${d}min within ±5 of ${m.downtime}min (${m.cat})`; r._confidence = 0.7;
          break;
        }
      }
    }
  }

  /** Ensure bucket prefix (I H S_ / ATC_ / PAT_ / AIRTEL_) matches Tower Partner */
  function enforcePartnerPrefix(rows: any[]) {
    const PARTNER_AGNOSTIC = new Set(["OTHERS", "FIBER", "HUAWEI ACTIVE FAULT", "ACCESS", "OTHER COLLO FAULT"]);
    for (const r of rows) {
      const cat = r["RCA CATEGORY"]; if (!cat || PARTNER_AGNOSTIC.has(cat)) continue;
      const towerPartner = String(r["Tower Partner"] ?? "").trim(); if (!towerPartner) continue;
      const normalPartner = normalizePartner(towerPartner.toUpperCase());
      const remapped = classifyByPartner(r.DETAILS, normalPartner);
      if (remapped && remapped.category !== cat) {
        if ((r._confidence ?? 0) >= 0.9) {
          if (r._reason) r._conflict = `partner-remap: needed "${remapped.category}" but confidence lock skipped`;
          continue;
        }
        r["RCA CATEGORY"] = remapped.category; r["RCA BUCKET"] = remapped.bucket; r["High Level Bucket"] = remapped.high_level;
        r._source = r._source === "unmatched" ? "partner-remap" : r._source;
        r._reason = `partner-remap: ${cat} → ${remapped.category} (owner: ${towerPartner})`; r._confidence = Math.max(r._confidence ?? 0, 0.75);
      }
    }
  }

  /** Cascaded sites inherit root site's category/bucket */
  function applyCascadedOverride(rows: any[]) {
    for (const r of rows) {
      const details = r.DETAILS || ""; const m = details.match(/^cascaded to (\S+),/);
      if (!m) continue;
      const rootId = baseSiteId(m[1]); const root = rows.find((x) => baseSiteId(String(x["Site ID"])) === rootId);
      if (root && root["RCA CATEGORY"]) {
        if ((r._confidence ?? 0) >= 0.9) {
          if (r._reason) r._conflict = `cascade-inherit: root said "${root["RCA CATEGORY"]}" but confidence lock skipped`;
          continue;
        }
        r["RCA CATEGORY"] = root["RCA CATEGORY"]; r["RCA BUCKET"] = root["RCA BUCKET"]; r["High Level Bucket"] = root["High Level Bucket"];
        r._source = "cascaded"; r._reason = `inherited from root site ${rootId}`; r._confidence = Math.max(r._confidence ?? 0, 0.9);
      }
    }
  }

  function validateRows(
    rows: any[],
    preMergeDescs: Map<string, Set<string>>,
    eventMap: Map<string, RcaEvent>,
  ): string[] {
    const VALID_CATEGORIES = new Set([
      "I H S PASSIVE FAULT", "ATC PASSIVE FAULT", "PAT PASSIVE FAULT",
      "AIRTEL PASSIVE FAULT", "HUAWEI ACTIVE FAULT", "OTHER COLLO FAULT",
      "FIBER", "OTHERS", "ACCESS",
    ]);
    const VALID_HIGH_LEVELS = new Set(["Active", "Passive", "Fiber", "Others"]);
    const CATEGORY_HIGH_LEVEL: Record<string, string> = {
      "I H S PASSIVE FAULT": "Passive", "ATC PASSIVE FAULT": "Passive",
      "PAT PASSIVE FAULT": "Passive", "AIRTEL PASSIVE FAULT": "Passive",
      "HUAWEI ACTIVE FAULT": "Active", "OTHER COLLO FAULT": "Passive",
      "FIBER": "Fiber", "OTHERS": "Others", "ACCESS": "Passive",
    };
    const CATEGORY_PREFIX: Record<string, string> = {
      "I H S PASSIVE FAULT": "I H S_", "ATC PASSIVE FAULT": "ATC_",
      "PAT PASSIVE FAULT": "PAT_", "AIRTEL PASSIVE FAULT": "AIRTEL_",
      "HUAWEI ACTIVE FAULT": "", "OTHER COLLO FAULT": "",
      "FIBER": "", "OTHERS": "", "ACCESS": "",
    };
    const BAD_CATEGORY_MAP: Record<string, string> = {
      "IHS PASSIVE FAULT": "I H S PASSIVE FAULT", "IHS_AMF PANEL": "I H S_AMF PANEL",
      "IHS_THEFT": "I H S_THEFT", "IHS_GENERATOR": "I H S_GENERATOR",
      "IHS_DC POWER": "I H S_DC POWER",
      "IHS_PLANNED/PROJECT WORK": "I H S_PLANNED/PROJECT WORK",
      "IHS_AGEING DG": "I H S_AGEING DG", "IHS_ACCESS": "I H S_ACCESS",
    };
    const w: string[] = [];
    for (const r of rows) {
      const cat = r["RCA CATEGORY"]; if (!cat) continue;
      const fixedCat = BAD_CATEGORY_MAP[cat];
      if (fixedCat) {
        r["RCA CATEGORY"] = fixedCat; if (r["RCA BUCKET"] === cat) r["RCA BUCKET"] = fixedCat;
        r._source = r._source === "fallback" ? "normalized" : r._source;
        r._reason = `normalized: "${cat}" → "${fixedCat}"`;
      }
      const normCat = r["RCA CATEGORY"];
      if (normCat && !VALID_CATEGORIES.has(normCat)) w.push(`${r["Site ID"]}: unrecognized category "${normCat}" — review recommended`);
      const hl = r["High Level Bucket"];
      if (normCat && hl && !VALID_HIGH_LEVELS.has(hl)) { r["High Level Bucket"] = CATEGORY_HIGH_LEVEL[normCat] || hl; r._reason = `fixed high-level: "${hl}" → "${r["High Level Bucket"]}"`; }
      const prefix = CATEGORY_PREFIX[normCat] || "";
      if (prefix && r["RCA BUCKET"] && !r["RCA BUCKET"].startsWith(prefix)) {
        const suffixMatch = r["RCA BUCKET"].match(/^(?:I H S_|ATC_|PAT_|AIRTEL_)?(.*)/);
        const suffix = suffixMatch?.[1] || r["RCA BUCKET"];
        r["RCA BUCKET"] = `${prefix}${suffix}`;
        r._reason = `fixed bucket prefix: "${r["RCA BUCKET"]}" → "${prefix}${suffix}"`;
      }
      if (r._source !== "unmatched" && r._source !== "rule") {
        const details = (r.DETAILS || "").trim();
        if (!details) w.push(`${r["Site ID"]}: classified as "${normCat}" but DETAILS is empty`);
        else if (details.length < 10 && !details.startsWith("Short duration")) w.push(`${r["Site ID"]}: DETAILS suspiciously short (${details.length} chars)`);
      }
      const conf = r._confidence ?? 0;
      if (normCat && conf > 0 && conf < 0.5) w.push(`${r["Site ID"]}: "${normCat}" with low confidence (${Math.round(conf * 100)}%)`);
      const dur = r.DOWNTIME;
      if (dur > 0 && normCat) {
        if (dur < 30 && (normCat.includes("GENERATOR") || normCat.includes("AMF PANEL") || normCat.includes("THEFT"))) w.push(`${r["Site ID"]}: "${normCat}" with DOWNTIME ${dur}min < 30min — unlikely`);
        if (dur > 1440 && normCat === "FIBER") w.push(`${r["Site ID"]}: "${normCat}" with DOWNTIME ${dur}min > 24h — possible, verify`);
        if (r.DETAILS === "Short duration outage" && dur > 60) w.push(`${r["Site ID"]}: Short Duration with DOWNTIME ${dur}min > 60min — suspicious`);
      }
      const net = r.Network;
      if (normCat && net) {
        const d = (r.DETAILS || "").toLowerCase();
        if (d) {
          if (/\b(4g|lte)\b/.test(d) && (net === "2G" || net === "3G")) w.push(`${r["Site ID"]}: DETAILS mentions 4G/LTE but site is ${net}`);
          if (/\b(2g|3g|gsm|wcdma)\b/.test(d) && net === "4G") w.push(`${r["Site ID"]}: DETAILS mentions 2G/3G but site is 4G`);
        }
      }
      if (normCat && r["RCA BUCKET"]) {
        const validBuckets = bucketsFor(normCat);
        if (validBuckets.length > 0 && !validBuckets.includes(r["RCA BUCKET"])) w.push(`${r["Site ID"]}: "${r["RCA BUCKET"]}" is not a valid bucket for "${normCat}"`);
      }
      if (r._source !== "unmatched" && r._source !== "rule") {
        const fme = (r.FME || "").trim();
        if (!fme) w.push(`${r["Site ID"]}: classified as "${normCat}" but FME is empty`);
        else if (fme.length > 0 && !fme.includes("@")) w.push(`${r["Site ID"]}: FME "${fme}" doesn't look like an email address`);
      }
    }
    const detailsCatMap = new Map<string, { cat: string; site: string }[]>();
    for (const r of rows) {
      const d = (r.DETAILS || "").trim().toLowerCase();
      if (!d || d === "short duration outage") continue;
      if (!detailsCatMap.has(d)) detailsCatMap.set(d, []);
      detailsCatMap.get(d)!.push({ cat: r["RCA CATEGORY"], site: String(r["Site ID"]) });
    }
    for (const [, entries] of detailsCatMap) {
      if (entries.length < 2) continue;
      const cats = [...new Set(entries.map((e) => e.cat).filter(Boolean))];
      if (cats.length > 1) w.push(`Duplicate DETAILS text with conflicting categories: ${cats.join(" vs ")} (sites: ${entries.map((e) => e.site).join(", ")})`);
    }
    for (const [sid, descs] of preMergeDescs) {
      if (descs.size > 1 && eventMap.has(sid)) w.push(`"${sid}" had ${descs.size} different descriptions from multiple sources — using highest-priority one`);
    }
    const rowSiteIdSet = new Set(rows.map((r) => baseSiteId(String(r["Site ID"]))));
    for (const sid of eventMap.keys()) {
      if (!rowSiteIdSet.has(sid)) w.push(`Site "${sid}" in WhatsApp/Excel events not found in uploaded RNA tracker data — will be missing from export`);
    }
    return [...new Set(w)];
  }

  async function classify() {
    setBusy(true);
    setError(null);
    try {
      setProgress("Parsing input…");
      const events: RcaEvent[] = [];
      const countPattern = rcaText.trim() ? extractCountPattern(rcaText) : null;

      if (rcaText.trim()) {
        const { cleaned } = preprocessWhatsApp(rcaText);
        const parsed = parseRcaTextFull(cleaned);
        events.push(...parsed.events);

        // Gemini cascade fallback for unparseable cascade-like lines
        if (parsed.unparsedCascadeLines.length) {
          setProgress(
            `Parsing ${parsed.unparsedCascadeLines.length} unusual cascade line${parsed.unparsedCascadeLines.length === 1 ? "" : "s"}…`,
          );
          const cascadeResults = await parseCascadeLinesWithAI(parsed.unparsedCascadeLines);
          for (const cr of cascadeResults) {
            const rootId = baseSiteId(cr.root_id);
            const cascadedIds = [
              ...new Set(cr.cascaded_ids.map(baseSiteId).filter((id) => id !== rootId)),
            ];
            const durationOnly = isDurationOnly(cr.description);
            const shortDuration =
              cr.duration_mins !== null && cr.duration_mins < 15 && durationOnly;

            events.push({
              site_id: rootId,
              partner: "",
              description: cr.description,
              duration_mins: cr.duration_mins,
              is_cascaded: false,
              root_site: null,
              _duration_only: durationOnly,
              _short_duration: shortDuration,
            });

            for (const cid of cascadedIds) {
              events.push({
                site_id: cid,
                partner: "",
                description: cr.description,
                duration_mins: cr.duration_mins,
                is_cascaded: true,
                root_site: rootId,
                _duration_only: durationOnly,
                _short_duration: shortDuration,
              });
            }
          }
        }
      }

      for (const file of excelFiles) {
        setProgress(`Parsing ${file.name}…`);
        if (preview && preview.file.name === file.name) {
          const { rows: json } = await parseExcelFile(file);
          const { colMap } = preview;
          for (const row of json) {
            const sid = baseSiteId(String(row[colMap.site_id] ?? "").trim());
            const desc = String(row[colMap.description] ?? "").trim();
            const part = String(row[colMap.partner] ?? "")
              .trim()
              .toUpperCase();
            const dur = parseFloat(row[colMap.duration] ?? "0") || null;
            if (!sid) continue;
            events.push({
              site_id: sid,
              partner: part,
              description: desc,
              duration_mins: dur,
              is_cascaded: false,
              root_site: null,
              _duration_only: isDurationOnly(desc),
            });
          }
        } else {
          events.push(...(await parseRcaExcel(file)));
        }
      }

      // Track unique descriptions per site BEFORE merge for conflict detection
      const preMergeDescs = new Map<string, Set<string>>();
      for (const e of events) {
        if (!e.description) continue;
        if (!preMergeDescs.has(e.site_id)) preMergeDescs.set(e.site_id, new Set());
        preMergeDescs.get(e.site_id)!.add(e.description.toLowerCase().trim());
      }

      // ││ Bug #1 fix: eventMap priority merge │││││││││││││││││││││││││││││││
      // Score: cascaded=3, meaningful description=2, anything else=1.
      // Use >= so later entries with equal priority (e.g. a cascade block
      // parsed after the plain site row) still overwrite the blank one.
      const eventMap = new Map<string, RcaEvent>();
      for (const raw of events) {
        const key = baseSiteId(raw.site_id);
        const e = { ...raw, site_id: key };
        const existing = eventMap.get(key);
        const incomingScore = e.is_cascaded
          ? 3
          : e.description && !e._duration_only && !isDurationOnly(e.description)
            ? 2
            : 1;
        const existingScore = !existing
          ? 0
          : existing.is_cascaded
            ? 3
            : existing.description &&
                !existing._duration_only &&
                !isDurationOnly(existing.description)
              ? 2
              : 1;
        if (incomingScore >= existingScore) {
          eventMap.set(key, e);
        }
      }

      // ── Count-based site filling: if WhatsApp said "7*4G sites" but only
      //    named 3 (e.g. BN0016, NS0024, BN0017), find the remaining 4 from
      //    the uploaded site data by matching network + downtime ─────────
      if (countPattern && countPattern.count > eventMap.size) {
        // Find a reference event to copy description + duration from
        const refEvent = [...eventMap.values()].find((e) => e.duration_mins != null && e.description);
        if (refEvent) {
          const dur = refEvent.duration_mins!;
          const windowMins = 5;
          const refDesc = refEvent.description;
          const refPartner = refEvent.partner;
          const needed = countPattern.count - eventMap.size;
          // Scan uploaded sites for matches
          const candidates: SiteRow[] = [];
          for (const s of sites) {
            const sid = baseSiteId(String(s["Site ID"]));
            if (eventMap.has(sid)) continue;
            // Match network
            if (countPattern.network && s.Network !== countPattern.network) continue;
            // Match downtime within ±5 min
            if (Math.abs(s.DOWNTIME - dur) > windowMins) continue;
            candidates.push(s);
            if (candidates.length >= needed) break;
          }
          for (const s of candidates) {
            const sid = baseSiteId(String(s["Site ID"]));
            const partner = String(s["Tower Partner"] ?? "").trim().toUpperCase() || refPartner;
            eventMap.set(sid, {
              site_id: sid,
              partner,
              description: refDesc,
              duration_mins: dur,
              is_cascaded: false,
              root_site: null,
              _duration_only: isDurationOnly(refDesc),
            });
          }
        }
      }

      setProgress("Loading site history…");
      const allSiteIds = sites.map((s) => baseSiteId(String(s["Site ID"])));
      const historyMap = await getSiteHistoryBulk(allSiteIds);

      setProgress("Classifying faults…");

      type ClassResult = {
        category: string;
        bucket: string;
        high_level: string;
        source: string;
        confidence: number;
      };

      const classified = new Map<string, ClassResult>();
      const aiQueue: Array<RcaEvent & { resolvedPartner: string; historyHint?: string }> = [];

      for (const e of eventMap.values()) {
        const siteRow = sites.find((s) => baseSiteId(String(s["Site ID"])) === e.site_id);
        const towerPartner = resolvePartner(siteRow?.["Tower Partner"], e.partner ?? "");
        const cleanDesc = stripCascadeNoise(e.description ?? "");
        const correctedDesc = fuzzyCorrectDescription(normalizeDomainText(cleanDesc));

        // ││ Rule 0: SHORT DURATION │││││││││││││││││││││││││││││││││││││││││
        if (e._short_duration) {
          classified.set(e.site_id, {
            category: "OTHERS",
            bucket: "OTHERS",
            high_level: "Others",
            source: "rule",
            confidence: 1.0,
          });
          continue;
        }

        // ││ Rule 0b: High-priority description overrides (ppm / hybrid / fme to investigate) ││
        const override = applyRuleOverrides(
          correctedDesc,
          towerPartner,
          siteRow?.["Site Classification"],
        );
        if (override) {
          classified.set(e.site_id, override);
          continue;
        }

        // ││ No meaningful description ││││││││││││││││││││││││││││││││││││││
        // Only auto-fill with partner default if user opted in via the toggle
        if (e._duration_only || !correctedDesc) {
          if (autoFillMissing) {
            const def = classifyByPartner("", towerPartner);
            if (def) classified.set(e.site_id, { ...def, confidence: 0.35 });
          }
          // If toggle is off │ leave blank, engineer fills in Step 5
          continue;
        }

        // ││ Learned corrections ││││││││││││││││││││││││││││││││││││││││││││
        const learned = classifyFromLearned(correctedDesc, towerPartner);
        if (learned) {
          classified.set(e.site_id, { ...learned, confidence: learned.confidence ?? 0.9 });
          continue;
        }

        // ││ Partner + keyword classify │││││││││││││││││││││││││││││││││││││
        const partnerCls = classifyByPartner(correctedDesc, towerPartner);
        if (partnerCls) {
          const kw = partnerCls.kw ?? "";
          let conf = kw.startsWith("fiber")
            ? 0.99
            : kw.startsWith("bts")
              ? 0.97
              : kw.startsWith("microwave")
                ? 0.97
                : 0.88;
          const hist = historyMap.get(e.site_id);
          if (hist && conf < 0.9 && hist.category === partnerCls.category) {
            conf = Math.min(conf + 0.08, 0.95);
          }
          classified.set(e.site_id, { ...partnerCls, confidence: conf });
          continue;
        }

        // ││ Gemini queue │││││││││││││││││││││││││││││││││││││││││││││││││││
        const hist = historyMap.get(e.site_id);
        const historyHint = hist
          ? `Previously: ${hist.category} / ${hist.bucket} (${Math.round(hist.confidence * 100)}% of past reports)`
          : undefined;
        aiQueue.push({ ...e, description: correctedDesc, resolvedPartner: towerPartner, historyHint });
      }

      if (aiQueue.length) {
        setProgress(
          `Asking AI for ${aiQueue.length} unmatched fault${aiQueue.length === 1 ? "" : "s"}…`,
        );
        const results = await classifyWithGemini(
          aiQueue.map((e) => ({
            site_id: e.site_id,
            partner: e.resolvedPartner,
            description: e.description,
            history: e.historyHint,
          })),
          (done, total) => setProgress(`AI classifying… ${done}/${total}`),
        );
        // Bug #6 fix: enforce partner-lock as post-processing step.
        const queueByEvent = new Map(aiQueue.map((q) => [q.site_id, q]));
        for (const r of results) {
          const q = queueByEvent.get(r.site_id);
          let final: ClassResult = {
            category: r.category,
            bucket: r.bucket,
            high_level: r.high_level,
            source: r.source,
            confidence: r.confidence,
          };
          if (q && q.resolvedPartner) {
            const locked = classifyByPartner(q.description, q.resolvedPartner);
            if (locked && locked.category && locked.category !== r.category) {
              if (import.meta.env.DEV) {
                console.info(
                  `[partner-lock] ${r.site_id}: Gemini said "${r.category}" but partner=${q.resolvedPartner}  →  override to "${locked.category}"`,
                );
              }
              final = {
                category: locked.category,
                bucket: locked.bucket,
                high_level: locked.high_level,
                source: "seed",
                confidence: 0.9,
              };
            }
          }
          classified.set(r.site_id, final);
        }
        // Detect AI failures: sites in queue but not in results
        const resultIds = new Set(results.map((r) => r.site_id));
        const failed: Array<{ site_id: string; description: string; partner: string }> = [];
        for (const q of aiQueue) {
          if (!resultIds.has(q.site_id) && q.description) {
            failed.push({ site_id: q.site_id, description: q.description, partner: q.resolvedPartner });
          }
        }
        // Auto-retry once: if some sites failed, send them back to Gemini
        if (failed.length > 0) {
          setProgress(`AI retrying ${failed.length} failed site${failed.length === 1 ? "" : "s"}…`);
          const retryInputs = failed.map((f) => ({
            site_id: f.site_id,
            partner: f.partner,
            description: f.description,
          }));
          const retries = await classifyWithGemini(retryInputs);
          for (const r of retries) {
            const q = queueByEvent.get(r.site_id);
            let final: ClassResult = {
              category: r.category,
              bucket: r.bucket,
              high_level: r.high_level,
              source: r.source,
              confidence: r.confidence,
            };
            if (q && q.resolvedPartner) {
              const locked = classifyByPartner(q.description, q.resolvedPartner);
              if (locked && locked.category && locked.category !== r.category) {
                final = {
                  category: locked.category,
                  bucket: locked.bucket,
                  high_level: locked.high_level,
                  source: "seed",
                  confidence: 0.9,
                };
              }
            }
            classified.set(r.site_id, final);
          }
          // After retry, check remaining failures
          const retriedIds = new Set(retries.map((r) => r.site_id));
          const stillFailed = failed.filter((f) => !retriedIds.has(f.site_id));
          setFailedAiSites(stillFailed);
        } else {
          setFailedAiSites([]);
        }
      }

      setProgress("Building review rows…");
      const rows: ReviewRow[] = sites.map((s) => {
        const sid = baseSiteId(String(s["Site ID"]));
        const evt = eventMap.get(sid);
        const rnaPartner = s["Tower Partner"];
        const towerPartner =
          rnaPartner != null && String(rnaPartner).trim() !== ""
            ? normalizePartner(String(rnaPartner).trim())
            : "";

        let cls = classified.get(sid);
        let reason = cls ? `direct ${cls.source}` : "";

        // ││ RNA tracker short duration: downtime ≤ 15 mins, no details ││││││
        // Always classify as OTHERS/OTHERS — no data + short outage = short outage
        const isShort = (s.DOWNTIME ?? 999) <= 15;
        if (!cls && !evt && isShort) {
          cls = {
            category: "OTHERS",
            bucket: "OTHERS",
            high_level: "Others",
            source: "rule",
            confidence: 1.0,
          };
          reason = "short duration (downtime ≤ 15 mins)";
        }

        // ││ No details provided │ leave blank unless autoFillMissing ││││││
        if (!cls && !evt) {
          if (autoFillMissing && towerPartner) {
            const partnerDefault = classifyByPartner("", towerPartner);
            if (partnerDefault) {
              cls = { ...partnerDefault, confidence: 0.45 };
              reason = `partner default (${towerPartner})`;
            }
          }
          // If autoFillMissing is off │ stay blank, engineer fills in Step 5
        }

        // ││ Has meaningful details but still unclassified │ try history / fallback │││
        // Sites without meaningful description are left blank unless autoFillMissing is ON
        // (handled in the classification loop above at the "No meaningful description" block)
        const hasMeaningfulDetails = evt && evt.description && !evt._duration_only && !isDurationOnly(evt.description);
        if (!cls && hasMeaningfulDetails) {
          const hist = historyMap.get(sid);
          if (hist) {
            const activeCheck = evt?.description
              ? classifyByPartner(stripCascadeNoise(evt.description), "")
              : null;
            if (activeCheck) {
              cls = { ...activeCheck, source: "history", confidence: 0.92 };
              reason = `history overridden by description (${activeCheck.bucket})`;
            } else {
              cls = {
                category: hist.category,
                bucket: hist.bucket,
                high_level: highLevel(hist.category),
                source: "history",
                confidence: hist.confidence,
              };
              reason = `site history (${Math.round(hist.confidence * 100)}%)`;
            }
          }
          if (!cls && evt) {
            const fb = classifyWithFallback(evt.description);
            cls = {
              category: fb.category,
              bucket: fb.bucket,
              high_level: fb.high_level,
              source: "fallback",
              confidence: fb.confidence,
            };
            reason = fb.reason;
          }
          if (!cls) {
            cls = { category: "", bucket: "", high_level: "", source: "unmatched", confidence: 0 };
            reason = "no details provided";
          }
        }
        // Final safety: if cls is still null (no event, no meaningful details, autoFillMissing off)
        if (!cls) {
          cls = { category: "", bucket: "", high_level: "", source: "unmatched", confidence: 0 };
        }

        return {
          ...s,
          "RCA CATEGORY": cls.category,
          "RCA BUCKET": cls.bucket,
          "High Level Bucket": cls.high_level,
          DETAILS: evt
            ? evt.is_cascaded && evt.root_site
              ? `cascaded to ${evt.root_site}, ${stripCascadeNoise(evt.description ?? "")}`
              : evt._short_duration
                ? "Short duration outage"
                : stripCascadeNoise(evt.description ?? "")
            : isShort
              ? "Short duration outage"
              : "",
          FME: evt?.fme_override || getFme(sid),
          "ACTION PLAN": "",
          "LINKS AFFECTING": "",
          _source: cls.source,
          _reason: reason,
          _confidence: cls.confidence ?? 0,
          _duration_only: !!evt?._duration_only,
        } as ReviewRow & { _confidence: number; _duration_only: boolean };
      });

      // ── Post-classification propagation ─────────────────────────────────
      propagateByDescriptionSimilarity(rows);
      propagateByZone(rows);
      propagateByDowntime(rows);
      enforcePartnerPrefix(rows);
      applyCascadedOverride(rows);

      const uniqueWarnings = validateRows(rows, preMergeDescs, eventMap);

      recordBatchAudit(
        rows
          .filter((r) => r._source !== "unmatched")
          .map((r) => ({
            site_id: String(r["Site ID"]),
            action: "classification" as const,
            before_category: "",
            before_bucket: "",
            after_category: r["RCA CATEGORY"],
            after_bucket: r["RCA BUCKET"],
            method: r._source,
            description: r.DETAILS,
          })),
      );
      onComplete(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">RCA input</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use WhatsApp text, one or more RCA Excel files, or both. Excel values override text for
          the same Site ID.
        </p>
      </div>

      {/* Classification pipeline info + auto-fill toggle */}
      <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Classification order:</p>
        <div className="flex flex-wrap gap-2 text-xs">
          {[
            {
              n: "1",
              label: "Short duration (≤15 min, no details)",
              color: "bg-muted text-muted-foreground border-border",
            },
            {
              n: "2",
              label: "Learned + corrections",
              color: "bg-success/15 text-success border-success/30",
            },
            {
              n: "3",
              label: "Fiber check",
              color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
            },
            {
              n: "4",
              label: "Active signal check",
              color: "bg-orange-500/15 text-orange-400 border-orange-500/30",
            },
            {
              n: "5",
              label: "Partner lock + bucket",
              color: "bg-primary/15 text-primary border-primary/30",
            },
            {
              n: "6",
              label: "Gemini AI + history",
              color: "bg-warning/15 text-warning border-warning/30",
            },
            {
              n: "7",
              label: "Site history fallback",
              color: "bg-muted text-muted-foreground border-border",
            },
          ].map((s) => (
            <span key={s.n} className={`rounded-full border px-2.5 py-1 font-medium ${s.color}`}>
              {s.n}. {s.label}
            </span>
          ))}
        </div>
        <div className="space-y-1 text-[11px] text-muted-foreground">
          <p>
            ⏱ <strong>Short duration</strong>  →  always{" "}
            <code>OTHERS / SHORT DURATION OUTAGE</code>
          </p>
          <p>
            <strong>Fiber</strong>  →  always <code>FIBER / FIBER</code> (overrides partner)
          </p>
          <p>
            <strong>Microwave / BTS</strong>  →  always <code>HUAWEI ACTIVE FAULT</code>{" "}
            (overrides partner)
          </p>
          <p>
            <strong>Other faults</strong>  →  RNA tracker partner locks category
          </p>
          <p>
            <strong>Gemini</strong> gets site history as tiebreaker context
          </p>
        </div>

        {/* Auto-fill toggle */}
        <div className="flex items-center gap-3 border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setAutoFillMissing((v) => !v)}
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors",
              autoFillMissing ? "bg-primary" : "bg-muted border border-border",
            )}
          >
            <div
              className={cn(
                "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
                autoFillMissing ? "translate-x-4" : "translate-x-0.5",
              )}
            />
          </button>
          <div>
            <p className="text-xs font-medium text-foreground">
              Auto-fill sites with no details using partner default
            </p>
            <p className="text-[11px] text-muted-foreground">
              {autoFillMissing
                ? "Sites with no RCA text will get their partner's default category/bucket (low confidence)"
                : "Sites with no RCA text will be left blank │ fill them manually in Step 5"}
            </p>
          </div>
        </div>
      </div>

      {/* WhatsApp pre-processor banner */}
      {preprocess && preprocess.changes.length > 0 && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-primary">
              ✨ WhatsApp text auto-cleaned │ {preprocess.linesBefore} lines  → {" "}
              {preprocess.linesAfter} lines
            </p>
            <button
              onClick={() => setPreprocess(null)}
              className="text-[10px] text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
          <ul className="space-y-0.5">
            {preprocess.changes.map((c, i) => (
              <li key={i} className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                <span className="text-primary mt-0.5">ℹ</span>
                {c}
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-muted-foreground">
            Applied automatically when classifying. Your original text is unchanged.
          </p>
        </div>
      )}

      {/* AI retry banner */}
      {!busy && failedAiSites.length > 0 && (
        <div className="rounded-xl border border-warning/20 bg-warning/5 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-warning">
              ⚠ {failedAiSites.length} site{failedAiSites.length === 1 ? "" : "s"} couldn't be classified by AI
            </p>
            <button
              onClick={classify}
              className="rounded-lg bg-warning/20 px-3 py-1 text-xs font-semibold text-warning hover:bg-warning/30"
            >
              Retry AI classification
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Clicking "Retry" will re-run the entire pipeline. Alternatively, classify these manually in Step 5.
          </p>
        </div>
      )}

      {/* Validation warnings banner */}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-warning/20 bg-warning/5 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-warning">
              ⚠ {warnings.length} validation warning{warnings.length === 1 ? "" : "s"}
            </p>
            <button
              onClick={() => setWarnings([])}
              className="text-[10px] text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
          <ul className="space-y-0.5 max-h-40 overflow-y-auto">
            {warnings.map((w, i) => (
              <li key={i} className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                <span className="text-warning mt-0.5 shrink-0">⚠</span>
                {w}
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-muted-foreground">
            Review these rows in Step 5 and correct if needed.
          </p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* WhatsApp text */}
        <div className="space-y-2">
          <label className="text-sm font-medium">“‹ WhatsApp text</label>
          <textarea
            value={rcaText}
            onChange={(e) => {
              const v = e.target.value;
              onTextChange(v);
              if (v.trim()) {
                const result = preprocessWhatsApp(v);
                setPreprocess(result.changes.length > 0 ? result : null);
                setPastePreview(computePastePreview(parseRcaTextFull(result.cleaned)));
              } else {
                setPreprocess(null);
                setPastePreview(null);
              }
            }}
            rows={14}
            placeholder={PLACEHOLDER}
            className="w-full resize-y rounded-lg border border-border bg-input p-4 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-primary"
          />
          {pastePreview && pastePreview.totalSites > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
              <span>“� Detected:</span>
              <span className="font-medium text-foreground">{pastePreview.totalSites} sites</span>
              {pastePreview.cascadeGroups > 0 && (
                <span>
                  · {pastePreview.cascadeGroups} cascade group
                  {pastePreview.cascadeGroups === 1 ? "" : "s"} ({pastePreview.cascadedSites}{" "}
                  cascaded)
                </span>
              )}
              {pastePreview.partners.length > 0 && (
                <span>
                  · Partners:{" "}
                  <span className="text-foreground">{pastePreview.partners.join(", ")}</span>
                </span>
              )}
              {pastePreview.shortDuration > 0 && (
                <span>· {pastePreview.shortDuration} short duration</span>
              )}
              {pastePreview.unparseable > 0 && (
                <span className="text-amber-500">
                  · ⚠ <button onClick={() => setShowUnparseable((p) => !p)} className="underline hover:no-underline cursor-pointer">{pastePreview.unparseable} unparseable line{pastePreview.unparseable === 1 ? "" : "s"}</button>
                </span>
              )}
              {pastePreview.unparseable > 0 && showUnparseable && (
                <div className="w-full rounded border border-amber-500/30 bg-amber-500/5 p-2 text-xs font-mono text-amber-600 space-y-0.5 max-h-40 overflow-y-auto">
                  {pastePreview.unparseableLines.map((l, i) => (
                    <div key={i} className="truncate">#{i + 1} {l}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Excel file(s) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium">“� RCA Excel files</label>
            <div className="flex items-center gap-3">
              {excelFiles.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {excelFiles.length} file{excelFiles.length > 1 ? "s" : ""} selected
                </span>
              )}
              <button onClick={downloadTemplate} className="text-xs text-primary hover:underline">
                ⬇ Template
              </button>
            </div>
          </div>
          <button
            onClick={() => fileRef.current?.click()}
            className="flex h-[180px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card p-6 text-center transition hover:border-primary"
          >
            <div className="text-3xl mb-2">“</div>
            <div className="text-sm font-semibold text-foreground">Click to add Excel file(s)</div>
            <div className="mt-1 text-xs text-muted-foreground">Multiple files supported</div>
            <div className="mt-2 text-xs text-primary">+ Add more</div>
          </button>

          {excelFiles.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-border bg-card p-3">
              {excelFiles.map((file) => (
                <FileListItem key={file.name} file={file} onRemove={removeFile} />
              ))}
              <button
                onClick={() => {
                  setExcelFiles([]);
                  setPreview(null);
                }}
                className="w-full text-center text-xs text-muted-foreground hover:text-destructive mt-1"
              >
                Clear all files
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.xlsb"
            multiple
            className="hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
        </div>
      </div>

      {/* Column mapping preview */}
      {preview && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-primary">
              “‹ Column mapping │ {preview.file.name}
            </h3>
            <button
              onClick={() => setPreview(null)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Auto-detected │ adjust if wrong. Site ID and Description are required.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
            {(["site_id", "partner", "description", "duration"] as const).map((field) => (
              <div key={field} className="space-y-1">
                <label className="text-xs font-medium capitalize text-muted-foreground">
                  {field === "site_id"
                    ? "Site ID"
                    : field === "description"
                      ? "Fault Description"
                      : field.charAt(0).toUpperCase() + field.slice(1)}
                  {(field === "site_id" || field === "description") && (
                    <span className="text-destructive ml-0.5">*</span>
                  )}
                </label>
                <select
                  value={preview.colMap[field]}
                  onChange={(e) =>
                    setPreview({
                      ...preview,
                      colMap: { ...preview.colMap, [field]: e.target.value },
                    })
                  }
                  className="w-full rounded-md border border-border bg-input px-2 py-1.5 text-xs"
                >
                  <option value="">│ not mapped │</option>
                  {preview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Site ID", "Partner", "Description", "Duration"].map((h) => (
                    <th key={h} className="px-3 py-2 text-left">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {preview.sample.map((row, i) => (
                  <tr key={i} className="hover:bg-muted/30">
                    <td className="px-3 py-1.5 font-mono">
                      {row[preview.colMap.site_id] || <span className="text-destructive">│</span>}
                    </td>
                    <td className="px-3 py-1.5">{row[preview.colMap.partner] || "│"}</td>
                    <td className="px-3 py-1.5 max-w-[200px] truncate">
                      {row[preview.colMap.description] || (
                        <span className="text-muted-foreground italic">no description</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">{row[preview.colMap.duration] || "│"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(!preview.colMap.site_id || !preview.colMap.description) && (
            <p className="text-xs text-destructive">
              ⚠ Site ID and Description columns are required before classifying.
            </p>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
        >
          ← Back
        </button>
        <div className="flex items-center gap-3">
          {busy && <span className="animate-pulse text-sm text-muted-foreground">{progress}</span>}
          <button
            disabled={
              busy || (preview !== null && (!preview.colMap.site_id || !preview.colMap.description))
            }
            onClick={classify}
            className="rounded-lg bg-primary px-6 py-2.5 font-semibold text-primary-foreground hover:bg-primary-glow disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Classifying…" : "🤖 Classify & Fill RCA  → "}
          </button>
        </div>
      </div>
    </div>
  );
}
