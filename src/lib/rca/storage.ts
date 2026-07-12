// RCA persistence — Supabase (primary) with localStorage fallback
// Full fuzzy matching + bidirectional + partner-aware + phonetic + negative learning

import { supabase } from "@/integrations/supabase/client";
import { highLevel, type ClassifyResult } from "./seeds";
import { queueWrite } from "./offlineQueue";
import type { ReviewRow } from "./types";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
export type LearnedEntry = {
  category:    string;
  bucket:      string;
  count:       number;
  description?: string;
  updated_at?: number;  // unix ms — for time-decay weighting
};

// ─────────────────────────────────────────────────────────────────────────────
// LocalStorage keys
// ─────────────────────────────────────────────────────────────────────────────
const FME_KEY        = "rca:fme_mappings";
const LEARN_KEY      = "rca:learned_mappings";
const CORRECT_KEY    = "rca:corrections";
const PENALISE_KEY   = "rca:penalties";

// ─────────────────────────────────────────────────────────────────────────────
// Corrections map helpers
// ─────────────────────────────────────────────────────────────────────────────
type CorrectionEntry = {
  from_category: string;
  from_bucket:   string;
  to_category:   string;
  to_bucket:     string;
  count:         number;
};

function getCorrectionsMap(): Record<string, CorrectionEntry> {
  try { return JSON.parse(localStorage.getItem(CORRECT_KEY) ?? "{}"); }
  catch { console.warn("[storage] Failed to read corrections map"); return {}; }
}

export async function loadCorrectionsFromSupabase(userId?: string) {
  let q = supabase
    .from("rca_corrections")
    .select("keyword, from_category, from_bucket, to_category, to_bucket, count")
    .order("count", { ascending: false });
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;

  if (error || !data) return;

  const map: Record<string, CorrectionEntry> = {};
  const penalties: Record<string, number>    = {};

  for (const r of data) {
    map[r.keyword] = {
      from_category: r.from_category ?? "",
      from_bucket:   r.from_bucket ?? "",
      to_category:   r.to_category ?? "",
      to_bucket:     r.to_bucket   ?? "",
      count:         r.count,
    };
    penalties[r.keyword] = (penalties[r.keyword] ?? 0) + r.count;
  }

  localStorage.setItem(CORRECT_KEY,  JSON.stringify(map));
  localStorage.setItem(PENALISE_KEY, JSON.stringify(penalties));
}

// ─────────────────────────────────────────────────────────────────────────────
// Phonetic correction — Nigerian English spelling variants
// ─────────────────────────────────────────────────────────────────────────────
const PHONETIC: Record<string, string> = {
  "radiater":        "radiator",
  "alternater":      "alternator",
  "generater":       "generator",
  "syncronize":      "synchronize",
  "syncronization":  "synchronization",
  "synchornization": "synchronization",
  "synchronizaton":  "synchronization",
  "freqency":        "frequency",
  "frequancy":       "frequency",
  "connecter":       "connector",
  "connectors":      "connector",
  "replacment":      "replacement",
  "repalcement":     "replacement",
  "injector":        "injector",
  "injecter":        "injector",
  "fauly":           "faulty",
  "fautly":          "faulty",
  "fulty":           "faulty",
  "baterry":         "battery",
  "batery":          "battery",
  "diesal":          "diesel",
  "deisel":          "diesel",
  "presure":         "pressure",
  "pressue":         "pressure",
  "tempurature":     "temperature",
  "temperture":      "temperature",
  "recitifier":      "rectifier",
  "rectifer":        "rectifier",
  "hybride":         "hybrid",
  "hybid":           "hybrid",
  "synchroniztion":  "synchronization",
  "excitied":        "excited",
  "excted":          "excited",
  "exicted":         "excited",
  "workedon":        "worked on",
  "repalced":        "replaced",
  "replacd":         "replaced",
  "clered":          "cleared",
  "cleard":          "cleared",
  "priemed":         "primed",
  "priemd":          "primed",
  "blocekd":         "blocked",
  "blokced":         "blocked",
  "flushed":         "flushed",
  "flsuhed":         "flushed",
};

function correctSpelling(text: string): string {
  return text
    .split(" ")
    .map((w) => PHONETIC[w.toLowerCase()] ?? w)
    .join(" ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Text normalization
// ─────────────────────────────────────────────────────────────────────────────
function normalize(text: string): string {
  return correctSpelling(
    (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const STOPWORDS = new Set([
  "was", "were", "is", "are", "the", "a", "an", "to", "and", "or",
  "on", "in", "at", "by", "of", "for", "with", "due", "from", "be",
  "has", "have", "had", "its", "it", "this", "that", "been", "being",
  "up", "down", "out", "off", "into", "onto", "upon", "also", "then",
  "so", "but", "not", "no", "as", "do", "did", "get", "got",
]);

function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

// ─────────────────────────────────────────────────────────────────────────────
// Abbreviation expansion
// ─────────────────────────────────────────────────────────────────────────────
const EXPANSIONS: Record<string, string[]> = {
  "dg":          ["diesel generator", "generator", "dg"],
  "amf":         ["automatic mains failure", "amf panel", "synchronization"],
  "bts":         ["base transceiver station", "bts fault"],
  "rru":         ["remote radio unit", "rru"],
  "bbu":         ["baseband unit", "bbu"],
  "ppm":         ["planned preventive maintenance", "dg ppm", "pm"],
  "pm":          ["planned maintenance", "preventive maintenance", "ppm"],
  "lib":         ["lithium ion battery", "lib battery", "lib alarm"],
  "csu":         ["charge storage unit", "csu"],
  "avr":         ["automatic voltage regulator", "avr"],
  "ats":         ["automatic transfer switch", "ats contactor"],
  "ca":          ["charging alternator", "failed charging alternator"],
  "freq":        ["frequency", "dg frequency"],
  "temp":        ["temperature", "high temperature"],
  "sync":        ["synchronization", "hybrid sync", "sync delay"],
  "hybrid":      ["hybrid synchronization", "hybrid sync failure"],
  "mw":          ["microwave", "mw link"],
  "fibre":       ["fibre cable", "fiber cable"],
  "fiber":       ["fibre cable", "fiber cable"],
  "dcdu":        ["dc distribution unit", "dcdu cable"],
  "rectifier":   ["rectifier", "rectifier module"],
  "coolant":     ["coolant level", "coolant added"],
  "radiator":    ["radiator", "dg radiator"],
  "injector":    ["injector pump", "faulty injector"],
  "kickstart":   ["kickstarter", "fail to start"],
  "fail":        ["fail to start", "failed to start", "start fail"],
  "theft":       ["theft", "stolen", "battery theft"],
  "weak":        ["weak dg", "ageing dg"],
  "frozen":      ["frozen bts", "frozen csu", "frozen idu"],
  "congestion":  ["link congestion", "mw congestion"],
  "breaker":     ["load breaker", "tripped load breaker"],
  "alternator":  ["charging alternator", "failed charging alternator"],
  "ingress":     ["water ingress", "fuel line"],
  "airlock":     ["airlock", "airlock fuel line"],
  "blockage":    ["blocked fuel", "fuel blockage", "blocked diesel"],
  "excite":      ["charging alternator excited", "alternator excited"],
  "primed":      ["weak dg primed", "dg primed to start"],
  "topped":      ["water topped", "oil topped", "diesel topped"],
  "flushed":     ["radiator flushed", "fuel line flushed", "diesel line flushed"],
  "cleared":     ["alarm cleared", "fault cleared", "fail to start cleared"],
  "replaced":    ["was replaced", "cable replaced", "battery replaced"],
  "worked":      ["worked on", "was worked on"],
};

// Smart description normaliser: expand abbreviations + fix spelling in-place.
// Used before classification to improve keyword matching.
export function normaliseDescription(raw: string): string {
  if (!raw) return "";
  let text = raw.toLowerCase().trim();
  // Expand known abbreviations
  const words = text.split(/\s+/);
  const expanded = words.map((w) => {
    const clean = w.replace(/[^a-z0-9]/g, "");
    if (EXPANSIONS[clean]) return EXPANSIONS[clean][0];
    return w;
  });
  text = expanded.join(" ");
  // Apply phonetic spelling correction
  return correctSpelling(text);
}

function expandQuery(query: string): string[] {
  const tokens = tokenize(query);
  const expanded = new Set<string>([normalize(query)]);
  for (const token of tokens) {
    const exps = EXPANSIONS[token];
    if (exps) exps.forEach((e) => expanded.add(e));
  }
  return [...expanded];
}

// ─────────────────────────────────────────────────────────────────────────────
// Scoring functions
// ─────────────────────────────────────────────────────────────────────────────
function tokenOverlapScore(a: string, b: string): number {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (!ta.size || !tb.size) return 0;
  let matches = 0;
  for (const t of ta) if (tb.has(t)) matches++;
  return matches / (ta.size + tb.size - matches);
}

function partialTokenScore(query: string, keyword: string): number {
  const qt = tokenize(query);
  const kt = tokenize(keyword);
  if (!qt.length || !kt.length) return 0;
  let matches = 0;
  for (const q of qt) {
    for (const k of kt) {
      if (k.startsWith(q) || q.startsWith(k)) matches++;
    }
  }
  return matches / Math.max(qt.length, kt.length);
}

function ngramSimilarity(a: string, b: string, n = 3): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  function ngrams(s: string): Set<string> {
    const set = new Set<string>();
    const padded = `  ${s}  `;
    for (let i = 0; i <= padded.length - n; i++) set.add(padded.slice(i, i + n));
    return set;
  }
  const sa = ngrams(na);
  const sb = ngrams(nb);
  let inter = 0;
  for (const g of sa) if (sb.has(g)) inter++;
  return (2 * inter) / (sa.size + sb.size);
}

function subsequenceScore(query: string, text: string): number {
  const q = normalize(query);
  const t = normalize(text);
  if (!q || !t) return 0;
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length ? qi / t.length : 0;
}

function singleScore(q: string, keyword: string): number {
  const nk = normalize(keyword);
  if (nk.includes(q) || q.includes(nk)) return 1.0;
  return (
    tokenOverlapScore(q, keyword)  * 0.35 +
    partialTokenScore(q, keyword)  * 0.25 +
    ngramSimilarity(q, keyword)    * 0.25 +
    subsequenceScore(q, keyword)   * 0.15
  );
}

function computeFuzzyScore(description: string, keyword: string): number {
  const expandedQueries = expandQuery(description);
  let best = 0;
  for (const q of expandedQueries) {
    const forward = singleScore(q, keyword);
    const reverse = singleScore(normalize(keyword), q) * 0.8;
    best = Math.max(best, forward, reverse);
  }
  return best;
}

const FUZZY_THRESHOLD = 0.28;

// ─────────────────────────────────────────────────────────────────────────────
// Penalties
// ─────────────────────────────────────────────────────────────────────────────
function getPenaltyMap(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(PENALISE_KEY) ?? "{}"); }
  catch { console.warn("[storage] Failed to read penalty map"); return {}; }
}

function getPenalty(keyword: string): number {
  return getPenaltyMap()[normalize(keyword).slice(0, 120)] ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// FME Mappings
// ─────────────────────────────────────────────────────────────────────────────
export function getFmeMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(FME_KEY) ?? "{}"); }
  catch { console.warn("[storage] Failed to read FME map"); return {}; }
}

export function getFme(siteId: string): string {
  return getFmeMap()[siteId.toUpperCase().trim()] ?? "";
}

export async function saveFmeMappings(mappings: Record<string, string>, userId?: string) {
  const current = getFmeMap();
  for (const [sid, name] of Object.entries(mappings)) {
    if (!sid) continue;
    current[String(sid).toUpperCase().trim()] = String(name).trim();
  }
  localStorage.setItem(FME_KEY, JSON.stringify(current));
  if (!userId) return; // RLS requires an authenticated user_id — skip remote write when signed out
  const rows = Object.entries(mappings)
    .filter(([sid]) => sid)
    .map(([sid, name]) => ({ site_id: String(sid).toUpperCase().trim(), fme_name: String(name).trim(), user_id: userId }));
  if (!rows.length) return;
  const { error } = await supabase.from("rca_fme_mappings").upsert(rows, { onConflict: "user_id,site_id" });
  if (error) {
    console.warn("[FME sync]", error.message);
    queueWrite("rca_fme_mappings", "upsert", rows);
  }
}

export async function loadFmeMappingsFromSupabase(userId?: string) {
  let q = supabase.from("rca_fme_mappings").select("site_id, fme_name");
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error || !data) return;
  const map: Record<string, string> = {};
  for (const r of data) map[r.site_id] = r.fme_name;
  localStorage.setItem(FME_KEY, JSON.stringify(map));
}

export function clearFmeMappings(userId?: string) {
  localStorage.removeItem(FME_KEY);
  if (!userId) return;
  supabase.from("rca_fme_mappings").delete().eq("user_id", userId).then(({ error }) => {
    if (error) queueWrite("rca_fme_mappings", "delete", {}, "all");
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Bulk save learned mappings — optimized for 50k rows in under 1 minute
//   • Chunk size 2000 (was 500) → 25 chunks instead of 100
//   • Parallel batches of 5    → ~5 network rounds instead of 100 sequential
//   • localStorage written once at the end, not per chunk
// ─────────────────────────────────────────────────────────────────────────────
export async function bulkSaveLearned(
  entries: { keyword: string; category: string; bucket: string }[],
  onProgress?: (done: number, total: number) => void,
  userId?: string,
): Promise<{ added: number; failed: number }> {
  if (!entries.length) return { added: 0, failed: 0 };
  if (!userId) {
    console.warn("[bulkSaveLearned] No userId — signed-out uploads are blocked by RLS. Sign in first.");
    return { added: 0, failed: entries.length };
  }

  function normalizeKw(text: string): string {
    return (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Deduplicate — last entry for a keyword wins
  const deduped = new Map<string, { keyword: string; category: string; bucket: string }>();
  for (const e of entries) {
    const k = normalizeKw(e.keyword).slice(0, 120);
    if (k) deduped.set(k, { keyword: k, category: e.category, bucket: e.bucket });
  }

  const rows = [...deduped.values()].map((e) => ({
    keyword:  e.keyword,
    category: e.category,
    bucket:   e.bucket,
    count:    1,
    user_id:  userId,
  }));

  // Bigger chunks + more parallelism = fewer round-trips
  const CHUNK_SIZE = 1000;
  const PARALLEL   = 8;
  let added  = 0;
  let failed = 0;

  const chunks: typeof rows[] = [];
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    chunks.push(rows.slice(i, i + CHUNK_SIZE));
  }

  const localMap: Record<string, { category: string; bucket: string; count: number }> =
    JSON.parse(localStorage.getItem("rca:learned_mappings") ?? "{}");

  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const batch = chunks.slice(i, i + PARALLEL);

    const results = await Promise.all(
      batch.map((chunk) =>
        supabase
          .from("rca_learned_mappings")
          // composite unique index created by the RLS migration: (user_id, keyword)
          .upsert(chunk, { onConflict: "user_id,keyword" })
          .then(({ error }) => ({ error, chunk }))
      )
    );

    for (const { error, chunk } of results) {
      if (error) {
        console.warn("[bulkSaveLearned] chunk failed:", error.message);
        failed += chunk.length;
      } else {
        added += chunk.length;
        for (const r of chunk) {
          localMap[r.keyword] = {
            category: r.category,
            bucket:   r.bucket,
            count:    (localMap[r.keyword]?.count ?? 0) + 1,
          };
        }
      }
    }

    const done = Math.min((i + PARALLEL) * CHUNK_SIZE, rows.length);
    onProgress?.(done, rows.length);
  }

  try {
    localStorage.setItem("rca:learned_mappings", JSON.stringify(localMap));
  } catch {
    console.warn("[storage] Quota exceeded saving learned mappings");
  }

  return { added, failed };
}

// ─────────────────────────────────────────────────────────────────────────────
// Learned Mappings
// ─────────────────────────────────────────────────────────────────────────────
export function getLearnedMap(): Record<string, LearnedEntry> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(LEARN_KEY) ?? "{}"); }
  catch { console.warn("[storage] Failed to read learned mappings"); return {}; }
}

export async function saveLearned(
  keyword: string,
  category: string,
  bucket: string,
  description?: string,
  userId?: string,
) {
  const k = normalize(keyword).slice(0, 120);
  if (!k) return;
  const cur = getLearnedMap();
  const ex  = cur[k];
  cur[k] = { category, bucket, count: (ex?.count ?? 0) + 1, description: description ?? keyword, updated_at: Date.now() };
  localStorage.setItem(LEARN_KEY, JSON.stringify(cur));
  if (!userId) return;
  const payload = { keyword: k, category, bucket, count: (ex?.count ?? 0) + 1, user_id: userId };
  const { error } = await supabase
    .from("rca_learned_mappings")
    .upsert(payload, { onConflict: "user_id,keyword" });
  if (error) {
    console.warn("[Learned sync]", error.message);
    queueWrite("rca_learned_mappings", "upsert", payload, k);
  }
}

export async function loadLearnedFromSupabase(userId?: string) {
  let q = supabase.from("rca_learned_mappings").select("keyword, category, bucket, count").order("count", { ascending: false });
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error || !data) return;
  const map: Record<string, LearnedEntry> = {};
  for (const r of data) map[r.keyword] = { category: r.category, bucket: r.bucket, count: r.count };
  localStorage.setItem(LEARN_KEY, JSON.stringify(map));
}

// ─────────────────────────────────────────────────────────────────────────────
// Negative learning
// ─────────────────────────────────────────────────────────────────────────────
export async function saveCorrection(
  description: string,
  fromCategory: string,
  toCategory:   string,
  fromBucket:   string,
  toBucket:     string,
  userId?: string,
) {
  const k = normalize(description).slice(0, 120);
  if (!k || fromCategory === toCategory) return;
  const penalties = getPenaltyMap();
  penalties[k] = (penalties[k] ?? 0) + 1;
  localStorage.setItem(PENALISE_KEY, JSON.stringify(penalties));
  if (!userId) return; // RLS requires an authenticated user_id
  const payload = {
    keyword: k, from_category: fromCategory, from_bucket: fromBucket,
    to_category: toCategory, to_bucket: toBucket, count: 1, user_id: userId,
  };
  const { error } = await supabase
    .from("rca_corrections")
    .upsert(payload, { onConflict: "user_id,keyword" });
  if (error) {
    console.warn("[Correction sync]", error.message);
    queueWrite("rca_corrections", "upsert", payload, k);
  }
  await saveLearned(description, toCategory, toBucket, description, userId);
}

// ─────────────────────────────────────────────────────────────────────────────
// Re-classify all rows after a correction
// ─────────────────────────────────────────────────────────────────────────────
export function reclassifyRowsAfterCorrection(
  rows: import("./types").ReviewRow[],
  threshold = 0.65,
): import("./types").ReviewRow[] {
  _exactIndex = null;

  return rows.map((row) => {
    const conf = (row as any)._confidence ?? 1;
    const hasCategory = !!row["RCA CATEGORY"];
    if (hasCategory && conf >= threshold) return row;

    const partner = String(row["Tower Partner"] ?? "");
    const desc    = String(row.DETAILS ?? "");
    if (!desc) return row;

    const result = classifyFromLearned(desc, partner);
    if (!result) return row;

    return {
      ...row,
      "RCA CATEGORY":      result.category,
      "RCA BUCKET":        result.bucket,
      "High Level Bucket": result.high_level,
      _source:             "learned",
      _confidence:         (result as any).confidence ?? 0.85,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Site history helpers
// ─────────────────────────────────────────────────────────────────────────────
type HistoryResult = { category: string; bucket: string; confidence: number };

function scoreHistoryRows(rows: { category: string; bucket: string }[]): HistoryResult | null {
  if (!rows.length) return null;
  const freq: Record<string, { bucket: string; score: number; count: number }> = {};
  rows.forEach((r, idx) => {
    const cat = r.category ?? "";
    const buc = r.bucket   ?? "";
    if (!cat) return;
    const weight = idx === 0 ? 3 : idx === 1 ? 2 : 1;
    if (!freq[cat]) freq[cat] = { bucket: buc, score: 0, count: 0 };
    freq[cat].score += weight;
    freq[cat].count++;
  });
  const top = Object.entries(freq).sort((a, b) => b[1].score - a[1].score)[0];
  if (!top) return null;
  const confidence = top[1].count / rows.length;
  const maxPossibleScore = rows.length + 3;
  const weightedConf = top[1].score / maxPossibleScore;
  if (confidence < 0.3 && weightedConf < 0.22) return null;
  return { category: top[0], bucket: top[1].bucket, confidence };
}

export async function getSiteHistory(siteId: string, userId?: string): Promise<HistoryResult | null> {
  let q = supabase
    .from("rca_export_history")
    .select("category, bucket")
    .eq("site_id", siteId.toUpperCase().trim())
    .neq("category", "")
    .order("created_at", { ascending: false })
    .limit(10);
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error || !data || !data.length) return null;
  return scoreHistoryRows(data.map((r) => ({ category: r.category ?? "", bucket: r.bucket ?? "" })));
}

export async function getSiteHistoryBulk(
  siteIds: string[],
  userId?: string,
): Promise<Map<string, HistoryResult>> {
  const result = new Map<string, HistoryResult>();
  if (!siteIds.length) return result;

  const ids = [...new Set(siteIds.map((s) => s.toUpperCase().trim()))];

  let q = supabase
    .from("rca_export_history")
    .select("site_id, category, bucket, created_at")
    .in("site_id", ids)
    .neq("category", "")
    .order("created_at", { ascending: false });
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;

  if (error || !data) return result;

  const grouped: Record<string, { category: string; bucket: string }[]> = {};
  for (const r of data) {
    const sid = r.site_id ?? "";
    if (!sid) continue;
    if (!grouped[sid]) grouped[sid] = [];
    if (grouped[sid].length < 10) grouped[sid].push({ category: r.category ?? "", bucket: r.bucket ?? "" });
  }

  for (const [sid, rows] of Object.entries(grouped)) {
    const scored = scoreHistoryRows(rows);
    if (scored) result.set(sid, scored);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Classify from learned
// ─────────────────────────────────────────────────────────────────────────────
let _exactIndex: Map<string, LearnedEntry> | null = null;
let _exactIndexSize = 0;

function getExactIndex(): Map<string, LearnedEntry> {
  const map  = getLearnedMap();
  const size = Object.keys(map).length;
  if (_exactIndex && _exactIndexSize === size) return _exactIndex;
  _exactIndex     = new Map(Object.entries(map));
  _exactIndexSize = size;
  return _exactIndex;
}

const PARTNER_FAMILY: Record<string, string> = {
  "IHS":                "I H S PASSIVE FAULT",
  "I H S":              "I H S PASSIVE FAULT",
  "IHS MANAGED":        "I H S PASSIVE FAULT",
  "IHS HUAWEI":         "I H S PASSIVE FAULT",
  "IHS HUAWEI MANAGED": "I H S PASSIVE FAULT",
  "SWAP":               "I H S PASSIVE FAULT",
  "ATC":                "ATC PASSIVE FAULT",
  "ATC MANAGED":        "ATC PASSIVE FAULT",
  "HELIOS":             "ATC PASSIVE FAULT",
  "AMERICAN TOWER":     "ATC PASSIVE FAULT",
  "PAT":                "PAT PASSIVE FAULT",
  "PAT MANAGED":        "PAT PASSIVE FAULT",
  "IPT":                "AIRTEL PASSIVE FAULT",
  "AIRTEL":             "AIRTEL PASSIVE FAULT",
  "AIRTEL MANAGED":     "AIRTEL PASSIVE FAULT",
  "HUAWEI":             "HUAWEI ACTIVE FAULT",
  "HUAWEI MANAGED":     "HUAWEI ACTIVE FAULT",
  "HUAWEI CELL":        "HUAWEI ACTIVE FAULT",
  "ZTE":                "HUAWEI ACTIVE FAULT",
  "NOKIA":              "HUAWEI ACTIVE FAULT",
  "ERICSSON":           "HUAWEI ACTIVE FAULT",
  "ATL":                "OTHER COLLO FAULT",
  "ATL MANAGED":        "OTHER COLLO FAULT",
  "EASTCASTLE":         "OTHER COLLO FAULT",
  "EAST CASTLE":        "OTHER COLLO FAULT",
  "AMPLITUDE":          "OTHER COLLO FAULT",
  "MOYTEL":             "OTHER COLLO FAULT",
  "CTL":                "OTHER COLLO FAULT",
  "COLO PLUS":          "OTHER COLLO FAULT",
  "COLOPLUS":           "OTHER COLLO FAULT",
  "LL POWERED":         "OTHER COLLO FAULT",
  "LLPOWERED":          "OTHER COLLO FAULT",
  "EXTENDED NETWORK":   "OTHER COLLO FAULT",
  "EXTENDEDNETWORK":    "OTHER COLLO FAULT",
  "SPEEDY":             "OTHER COLLO FAULT",
  "INFRACO":            "OTHER COLLO FAULT",
  "TYLLIUM":            "OTHER COLLO FAULT",
};

function bucketSuffix(bucket: string): string {
  const prefixes = ["I H S", "ATC", "PAT", "AIRTEL"];
  for (const p of prefixes) {
    if (bucket.startsWith(p + "_")) return bucket.slice(p.length);
  }
  return "_" + bucket;
}

function bucketForCategory(suffix: string, category: string): string {
  const prefix: Record<string, string> = {
    "I H S PASSIVE FAULT":  "I H S",
    "ATC PASSIVE FAULT":    "ATC",
    "PAT PASSIVE FAULT":    "PAT",
    "AIRTEL PASSIVE FAULT": "AIRTEL",
  };

  const unavailable: Record<string, string[]> = {
    "PAT PASSIVE FAULT":    ["_ACCESS"],
    "AIRTEL PASSIVE FAULT": ["_ACCESS", "_AGEING DG", "_AMF PANEL", "_DC POWER", "_THEFT", "_FUEL OUTAGE"],
  };

  const unavail = unavailable[category] ?? [];
  const resolvedSuffix = unavail.includes(suffix) ? "_GENERATOR" : suffix;

  if (category === "PAT PASSIVE FAULT" && resolvedSuffix === "_PLANNED/PROJECT WORK") {
    return "PAT_PLANNED PASSIVE MAINTENANCE";
  }

  const pfx = prefix[category];
  if (!pfx) return "OTHERS";
  return pfx + resolvedSuffix;
}

export function remapHistoryToPartner(
  histCategory: string,
  histBucket:   string,
  partnerCategory: string,
): { category: string; bucket: string } | null {
  const PASSIVE_CATS = new Set([
    "I H S PASSIVE FAULT", "ATC PASSIVE FAULT",
    "PAT PASSIVE FAULT",   "AIRTEL PASSIVE FAULT",
  ]);
  if (!PASSIVE_CATS.has(histCategory) || !PASSIVE_CATS.has(partnerCategory)) return null;
  if (histCategory === partnerCategory) return null;

  const suffix    = bucketSuffix(histBucket);
  const newBucket = bucketForCategory(suffix, partnerCategory);

  return { category: partnerCategory, bucket: newBucket };
}

const ACTIVE_OVERRIDE_CATS = new Set(["HUAWEI ACTIVE FAULT", "FIBER"]);

function partnerAllowsCategory(cat: string, partner: string): boolean {
  if (ACTIVE_OVERRIDE_CATS.has(cat)) return true;
  const p = (partner || "").toUpperCase().trim().replace(/[\/\-\.]/g, " ").replace(/\s+/g, " ");
  if (!p) return true;
  const expected = PARTNER_FAMILY[p] ?? Object.entries(PARTNER_FAMILY).find(([k]) => p.startsWith(k) || p.includes(k))?.[1];
  if (!expected) return true;
  return cat === expected;
}

export function classifyFromLearned(description: string, partner?: string): ClassifyResult | null {
  if (!description) return null;
  const learnedMap = getLearnedMap();
  const entries    = Object.entries(learnedMap);
  if (!entries.length) return null;

  const corrections = getCorrectionsMap();
  const normDesc    = normalize(description);

  const exactKey = normDesc.slice(0, 120);
  const exactHit = getExactIndex().get(exactKey);
  if (exactHit && (!partner || partnerAllowsCategory(exactHit.category, partner))) {
    const corrBoost = (() => {
      const c = corrections[exactKey];
      if (!c) return 0;
      if (exactHit.category === c.to_category && exactHit.bucket === c.to_bucket)
        return Math.min(c.count * 0.08, 0.3);
      if (exactHit.category === c.from_category && exactHit.bucket === c.from_bucket)
        return -Math.min(c.count * 0.08, 0.3);
      return 0;
    })();
    if (corrBoost >= 0) {
      const ageMsE = exactHit.updated_at ? Date.now() - exactHit.updated_at : Infinity;
      const decayE = Math.exp(-ageMsE / (14 * 24 * 60 * 60 * 1000));
      return {
        category:   exactHit.category,
        bucket:     exactHit.bucket,
        high_level: highLevel(exactHit.category),
        source:     "learned",
        confidence: Math.min(0.92 + Math.min(exactHit.count * 0.01 * decayE, 0.07) + corrBoost, 1.0),
      };
    }
  }

  let bestScore  = 0;
  let bestResult: ClassifyResult | null = null;

  for (const [kw, val] of entries) {
    if (partner && !partnerAllowsCategory(val.category, partner)) continue;

    const raw = computeFuzzyScore(description, kw);
    if (raw < FUZZY_THRESHOLD) continue;

    const penalty    = getPenalty(kw) * 0.1;

    // Time-decay: mappings updated in the last 14 days get full weight;
    // older mappings get exponentially less countBoost so the classifier
    // adapts when taxonomy or partner assignments change.
    const ageMs  = val.updated_at ? Date.now() - val.updated_at : Infinity;
    const decay  = Math.exp(-ageMs / (14 * 24 * 60 * 60 * 1000)); // halflife ~10 days
    const countBoost = Math.min(val.count * 0.02 * decay, 0.15);

    let partnerBoost = 0;
    if (partner) {
      const p = (partner || "").toUpperCase().trim().replace(/[\/\-\.]/g, " ").replace(/\s+/g, " ");
      const expected = PARTNER_FAMILY[p];
      if (expected && val.category === expected) partnerBoost = 0.1;
    }

    let corrBoost = 0;
    const corr = corrections[normalize(kw).slice(0, 120)];
    if (corr) {
      const strength = Math.min(corr.count * 0.08, 0.4);
      if (val.category === corr.from_category && val.bucket === corr.from_bucket) corrBoost = -strength;
      else if (val.category === corr.to_category && val.bucket === corr.to_bucket) corrBoost = +strength;
    }

    const score = raw + countBoost + partnerBoost + corrBoost - penalty;
    if (score > bestScore) {
      bestScore  = score;
      bestResult = {
        category:   val.category,
        bucket:     val.bucket,
        high_level: highLevel(val.category),
        source:     "learned",
        confidence: Math.min(score, 1.0),
      };
    }
  }
  return bestResult;
}

// ─────────────────────────────────────────────────────────────────────────────
// Export history
// ─────────────────────────────────────────────────────────────────────────────
export async function saveExportHistory(rows: ReviewRow[], reportDate: string, userId?: string) {
  // Preflight — RLS on rca_export_history requires auth.uid() = user_id.
  // Without a signed-in user the INSERT will 401/RLS-block for every row.
  if (!userId) {
    console.warn("[Export history] Not signed in — history NOT saved. Sign in to persist for re-import/cross-reference.");
    return { saved: 0, skipped: rows.length, reason: "not-signed-in" as const };
  }
  const invalid = rows.filter((r) => !r["Site ID"]);
  if (invalid.length) {
    console.warn(`[Export history] ${invalid.length} row(s) missing Site ID — skipped.`);
  }
  const records = rows
    .filter((r) => r["Site ID"])
    .map((r) => ({
      report_date:  reportDate,
      state:        r.State,
      site_id:      String(r["Site ID"]).toUpperCase().trim(),
      cell_id:      String(r["Cell ID"] ?? ""),
      network:      r.Network,
      category:     r["RCA CATEGORY"] ?? "",
      bucket:       r["RCA BUCKET"] ?? "",
      high_level:   r["High Level Bucket"] ?? "",
      details:      r.DETAILS ?? "",
      fme:          r.FME ?? "",
      availability: Number(r.availability),
      downtime:     Number(r.DOWNTIME),
      source:       r._source ?? "",
      user_id:      userId,
    }));
  if (!records.length) return { saved: 0, skipped: invalid.length, reason: "no-rows" as const };
  const { error } = await supabase.from("rca_export_history").insert(records);
  if (error) {
    console.warn("[Export history]", error.message);
    queueWrite("rca_export_history", "insert", records);
    return { saved: 0, skipped: rows.length, reason: "error" as const, error: error.message };
  }
  return { saved: records.length, skipped: invalid.length, reason: "ok" as const };
}

// ─────────────────────────────────────────────────────────────────────────────
// Reconcile edited export — cross-reference an externally-edited xlsx against
// the last exported rows, saving each diff as a correction (so the model
// learns aggressively from post-export edits).
// ─────────────────────────────────────────────────────────────────────────────
export type ReconcileDiff = {
  site_id:      string;
  cell_id:      string;
  network:      string;
  before:       { category: string; bucket: string; details: string };
  after:        { category: string; bucket: string; details: string };
  changed_field: "category" | "bucket" | "details" | "multiple";
};

export async function reconcileExportEdits(
  originalRows: ReviewRow[],
  editedRecords: Array<{
    site_id: string;
    cell_id?: string;
    network?: string;
    category?: string;
    bucket?: string;
    details?: string;
  }>,
  userId?: string,
): Promise<{ diffs: ReconcileDiff[]; learned: number; corrected: number }> {
  // Build index of original rows by (site_id + cell_id + network)
  const index = new Map<string, ReviewRow>();
  for (const r of originalRows) {
    const key = [
      String(r["Site ID"] ?? "").toUpperCase().trim(),
      String(r["Cell ID"] ?? "").toUpperCase().trim(),
      String(r.Network ?? "").toUpperCase().trim(),
    ].join("|");
    index.set(key, r);
    // Also index by site_id alone as fallback
    const sidKey = String(r["Site ID"] ?? "").toUpperCase().trim() + "|*|*";
    if (!index.has(sidKey)) index.set(sidKey, r);
  }

  const diffs: ReconcileDiff[] = [];
  let learned = 0;
  let corrected = 0;

  for (const e of editedRecords) {
    const sid = String(e.site_id ?? "").toUpperCase().trim();
    if (!sid) continue;
    const cid = String(e.cell_id ?? "").toUpperCase().trim();
    const net = String(e.network ?? "").toUpperCase().trim();
    const primary = `${sid}|${cid}|${net}`;
    const fallback = `${sid}|*|*`;
    const orig = index.get(primary) ?? index.get(fallback);
    if (!orig) continue;

    const b = {
      category: String(orig["RCA CATEGORY"] ?? "").trim(),
      bucket:   String(orig["RCA BUCKET"]   ?? "").trim(),
      details:  String(orig.DETAILS         ?? "").trim(),
    };
    const a = {
      category: String(e.category ?? "").trim(),
      bucket:   String(e.bucket   ?? "").trim(),
      details:  String(e.details  ?? "").trim(),
    };
    const catChanged = a.category !== b.category;
    const bktChanged = a.bucket   !== b.bucket;
    const dtsChanged = a.details  !== b.details;
    if (!catChanged && !bktChanged && !dtsChanged) continue;

    diffs.push({
      site_id: sid,
      cell_id: cid,
      network: net,
      before: b,
      after:  a,
      changed_field:
        [catChanged, bktChanged, dtsChanged].filter(Boolean).length > 1
          ? "multiple"
          : catChanged ? "category" : bktChanged ? "bucket" : "details",
    });

    // If the user changed category/bucket, record as a correction (also learns).
    if ((catChanged || bktChanged) && a.details && a.category && a.bucket) {
      await saveCorrection(a.details, b.category, a.category, b.bucket, a.bucket, userId);
      corrected++;
    } else if (a.details && a.category && a.bucket) {
      // Details-only edit — teach the new phrasing → same classification.
      await saveLearned(a.details, a.category, a.bucket, a.details, userId);
      learned++;
    }
  }

  return { diffs, learned, corrected };
}

// ─────────────────────────────────────────────────────────────────────────────
// Boot hydration — throttled to 1 minute per session
// ─────────────────────────────────────────────────────────────────────────────
const HYDRATION_TTL_MS = 1 * 60 * 1000;
const HYDRATION_TS_KEY = "rca:hydrated_at";

export async function hydrateFromSupabase(force = false, userId?: string) {
  if (!force) {
    try {
      const last = Number(localStorage.getItem(HYDRATION_TS_KEY) ?? "0");
      if (Date.now() - last < HYDRATION_TTL_MS) return;
    } catch { console.warn("[storage] Failed to read hydration timestamp"); }
  }
  await Promise.all([
    loadLearnedFromSupabase(userId),
    loadFmeMappingsFromSupabase(userId),
    loadCorrectionsFromSupabase(userId),
  ]);
  try {
    localStorage.setItem(HYDRATION_TS_KEY, String(Date.now()));
  } catch { console.warn("[storage] Failed to save hydration timestamp"); }
}