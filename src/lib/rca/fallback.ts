import { SEEDS, RCA_BUCKETS, highLevel, type ClassifyResult } from "./seeds";
import { getLearnedMap, saveLearned } from "./storage";

// Token-based fuzzy fallback with Levenshtein edit-distance matching.
// Splits each candidate keyword into tokens and scores by how many tokens
// appear in the description. Falls back to Levenshtein ≤ 2 for typos.
// Returns the best match with a confidence score in [0,1] and the matched
// keyword for explainability.

function levenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;
  const matrix: number[] = [];
  for (let i = 0; i <= bn; i++) matrix[i] = i;
  for (let i = 1; i <= an; i++) {
    let prev = i;
    for (let j = 1; j <= bn; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(
        prev + 1,
        matrix[j] + 1,
        matrix[j - 1] + cost,
      );
      matrix[j - 1] = prev;
      prev = val;
    }
    matrix[bn] = prev;
  }
  return matrix[bn];
}

const STOP = new Set([
  "the",
  "a",
  "an",
  "to",
  "of",
  "and",
  "or",
  "is",
  "was",
  "were",
  "be",
  "been",
  "being",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "into",
  "this",
  "that",
  "it",
  "as",
  "due",
  "faulty",
  "fault",
  "issue",
  "problem",
  "mins",
  "min",
  "minutes",
  "site",
  "alarm",
  "cleared",
]);

function tokenize(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && t.length > 1 && !STOP.has(t));
}

export type FallbackHit = ClassifyResult & {
  confidence: number;
  matched_keyword: string | null;
  reason: string;
};

export function classifyWithFallback(description: string): FallbackHit {
  const desc = (description || "").trim();
  if (!desc) {
    return {
      category: "OTHERS",
      bucket: "OTHERS",
      high_level: "Others",
      source: "fallback",
      confidence: 0,
      matched_keyword: null,
      reason: "empty description → OTHERS",
    };
  }

  const dl = desc.toLowerCase();

  // Direct substring seed match — highest precision
  for (const [kw, [cat, buc]] of Object.entries(SEEDS)) {
    if (dl.includes(kw)) {
      return {
        category: cat,
        bucket: buc,
        high_level: highLevel(cat),
        source: "seed",
        confidence: 1,
        matched_keyword: kw,
        reason: `exact seed "${kw}"`,
      };
    }
  }

  // Learned keyword substring
  for (const [kw, v] of Object.entries(getLearnedMap()).sort((a, b) => b[1].count - a[1].count)) {
    if (dl.includes(kw)) {
      return {
        category: v.category,
        bucket: v.bucket,
        high_level: highLevel(v.category),
        source: "learned",
        confidence: 1,
        matched_keyword: kw,
        reason: `learned "${kw}"`,
      };
    }
  }

  // Token-overlap fuzzy match across both seed + learned
  const descTokens = new Set(tokenize(desc));
  let best: FallbackHit | null = null;

  const candidates: [string, string, string][] = [
    ...Object.entries(SEEDS).map(([k, [c, b]]) => [k, c, b] as [string, string, string]),
    ...Object.entries(getLearnedMap()).map(
      ([k, v]) => [k, v.category, v.bucket] as [string, string, string],
    ),
  ];

  for (const [kw, cat, buc] of candidates) {
    const tks = tokenize(kw);
    if (!tks.length) continue;
    const hits = tks.filter((t) => descTokens.has(t)).length;
    if (!hits) continue;
    const conf = hits / tks.length;
    if (!best || conf > best.confidence) {
      best = {
        category: cat,
        bucket: buc,
        high_level: highLevel(cat),
        source: "fallback",
        confidence: Math.round(conf * 100) / 100,
        matched_keyword: kw,
        reason: `fuzzy match "${kw}" (${hits}/${tks.length} tokens)`,
      };
    }
  }

  if (best && best.confidence >= 0.5) return best;

  // Levenshtein edit-distance ≤ 2 fallback for typos
  const descArr = tokenize(desc);
  if (descArr.length > 0) {
    let levBest: FallbackHit | null = null;
    for (const [kw, cat, buc] of candidates) {
      const kwTokens = tokenize(kw);
      if (!kwTokens.length) continue;
      let minDist = Infinity;
      let bestToken = "";
      for (const dt of descArr) {
        for (const kt of kwTokens) {
          if (dt === kt) { minDist = 0; bestToken = dt; break; }
          const d = levenshteinDistance(dt, kt);
          if (d < minDist) { minDist = d; bestToken = kt; }
        }
        if (minDist === 0) break;
      }
      if (minDist > 0 && minDist <= 2) {
        const base = Math.min(desc.length, 20);
        const conf = Math.round((1 - minDist / base) * 100) / 100;
        if (!levBest || conf > levBest.confidence) {
          levBest = {
            category: cat, bucket: buc, high_level: highLevel(cat),
            source: "fallback", confidence: conf,
            matched_keyword: kw,
            reason: `levenshtein "${bestToken}" → "${kw}" (d=${minDist})`,
          };
        }
      }
    }
    if (levBest && levBest.confidence >= 0.4) return levBest;
  }

  // Heuristic by salient nouns when no keyword overlap
  const HEUR: Array<[RegExp, [string, string, string]]> = [
    [
      /\b(rectifier|charger|battery|bub|amf)\b/,
      ["IHS PASSIVE FAULT", "IHS_AMF PANEL", "salient noun"],
    ],
    [
      /\b(dg|generator|diesel|engine|coolant|fuel)\b/,
      ["ATC PASSIVE FAULT", "ATC_GENERATOR", "salient noun"],
    ],
    [
      /\b(fibre|fiber|link|input loss|microwave|mw|sdh|transmission)\b/,
      ["HUAWEI ACTIVE FAULT", "MICROWAVE", "salient noun"],
    ],
    [/\b(rru|bbu|cell|sector|carrier|bts)\b/, ["HUAWEI ACTIVE FAULT", "BTS FAULT", "salient noun"]],
    [/\b(theft|vandal|stolen)\b/, ["IHS PASSIVE FAULT", "IHS_THEFT", "salient noun"]],
    [/\b(no access|locked site|landlord|gate keeper|community disturbance)\b/, ["ACCESS", "ACCESS", "salient noun"]],
  ];
  for (const [re, [cat, buc, why]] of HEUR) {
    const m = dl.match(re);
    if (m) {
      return {
        category: cat,
        bucket: buc,
        high_level: highLevel(cat),
        source: "fallback",
        confidence: 0.4,
        matched_keyword: m[0],
        reason: `${why} "${m[0]}"`,
      };
    }
  }

  if (best) return best; // weak token match still beats nothing

  return {
    category: "OTHERS",
    bucket: "OTHERS",
    high_level: "Others",
    source: "fallback",
    confidence: 0,
    matched_keyword: null,
    reason: "no keyword/heuristic matched → default OTHERS",
  };
}

// Parse keyword,category,bucket from CSV or TSV text
export type ImportRow = { keyword: string; category: string; bucket: string };
export type ImportResult = { added: number; skipped: number; errors: string[] };

export function parseTrainingFile(text: string): ImportRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const first = lines[0]
    .toLowerCase()
    .split(sep)
    .map((c) => c.trim());
  const hasHeader =
    first.includes("keyword") && (first.includes("category") || first.includes("bucket"));
  const rows: ImportRow[] = [];
  for (const line of lines.slice(hasHeader ? 1 : 0)) {
    const parts = line.split(sep).map((c) => c.trim().replace(/^["']|["']$/g, ""));
    if (parts.length < 3) continue;
    const [keyword, category, bucket] = parts;
    if (keyword && category && bucket) rows.push({ keyword, category, bucket });
  }
  return rows;
}

export function importTrainingRows(rows: ImportRow[], userId?: string): ImportResult {
  const result: ImportResult = { added: 0, skipped: 0, errors: [] };
  for (const r of rows) {
    const buckets = RCA_BUCKETS[r.category];
    if (!buckets) {
      result.skipped++;
      result.errors.push(`Unknown category: ${r.category} (keyword "${r.keyword}")`);
      continue;
    }
    if (!buckets.includes(r.bucket)) {
      result.skipped++;
      result.errors.push(
        `Bucket "${r.bucket}" not in category "${r.category}" (keyword "${r.keyword}")`,
      );
      continue;
    }
    saveLearned(r.keyword, r.category, r.bucket, undefined, userId);
    result.added++;
  }
  return result;
}
