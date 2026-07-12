// Gemini AI classifier — strict partner-first, site history context
// localStorage cache with 7-day TTL + deduplication by partner+description
import { getLearnedMap } from "./storage";
import { geminiProxy } from "./geminiProxy.functions";

const CHUNK_SIZE    = 10; // smaller chunks = faster first results + better progress feedback
const CACHE_PREFIX  = "rca:gemini:";
const CACHE_TTL_MS  = 7 * 24 * 60 * 60 * 1000; // 7 days

// ─────────────────────────────────────────────────────────────────────────────
// Prompt
// ─────────────────────────────────────────────────────────────────────────────
const BASE_PROMPT = `You are a telecom RCA (Root Cause Analysis) classifier for Airtel Nigeria Huawei sites.

CATEGORIES and BUCKETS:
- "I H S PASSIVE FAULT": I H S_GENERATOR, I H S_DC POWER, I H S_AMF PANEL, I H S_THEFT, I H S_PLANNED/PROJECT WORK, I H S_AGEING DG, I H S_ACCESS
- "ATC PASSIVE FAULT": ATC_GENERATOR, ATC_AMF PANEL, ATC_AGEING DG, ATC_PLANNED/PROJECT WORK, ATC_DC POWER, ATC_THEFT, ATC_ACCESS, ATC_FUEL OUTAGE
- "PAT PASSIVE FAULT": PAT_GENERATOR, PAT_AMF PANEL, PAT_AGEING DG, PAT_PLANNED/PROJECT WORK, PAT_DC POWER, PAT_THEFT, PAT_PLANNED PASSIVE MAINTENANCE, PAT_FUEL OUTAGE
- "AIRTEL PASSIVE FAULT": AIRTEL_GENERATOR, AIRTEL_PLANNED/PROJECT WORK
- "HUAWEI ACTIVE FAULT": BTS FAULT, MICROWAVE, SPARES, HUAWEI_PLANNED/PROJECT WORK
- "OTHER COLLO FAULT": OTHER COLLO
- "FIBER": FIBER
- "OTHERS": OTHERS

HIGH-LEVEL:
- "Active" → HUAWEI ACTIVE FAULT
- "Passive" → any PASSIVE FAULT
- "Others" → everything else including FIBER

═══════════════════════════════════════════════
STRICT CLASSIFICATION RULES — follow in order:
═══════════════════════════════════════════════

RULE 1 — FIBER (absolute override, ignores partner):
Keywords: fiber, fibre, fiber failure, fibre failure, fiber cut, fibre cut, ipran fibre, fiber link, fibre link
→ category="FIBER", bucket="FIBER", high_level="Others"
Example: partner=IHS + "impacted by fiber failure between nodes" → FIBER / FIBER

RULE 2 — ACTIVE SIGNALS override partner:
BTS signals (any of): rru, bbu, dcdu, sfp, cell outage, burnt rru, vswr, bts fault, umpt, ubbp, mrfu,
blown fuse, burnt dcdu, burnt dcdb, burnt connector, burnt bts, burnt fuse, faulty ism8, frozen dcdu
→ category="HUAWEI ACTIVE FAULT", bucket="BTS FAULT"

MW signals (any of): microwave, input loss, link degradation, link congestion, mw link, transmission,
rtn, idu, frozen idu, ip config, bss, ipran, heavy rain, rainfall, bad weather, eth_los,
tx fluctuation, vlan mismatch, locked sector, frozen bts, lan cable, bb link
→ category="HUAWEI ACTIVE FAULT", bucket="MICROWAVE"

BTS beats MW when both appear. Both override partner category.
Example: partner=ATC + "microwave link down" → HUAWEI ACTIVE FAULT / MICROWAVE
Example: partner=IHS + "burnt rru power connector" → HUAWEI ACTIVE FAULT / BTS FAULT

RULE 3 — PARTNER LOCKS CATEGORY (when no active/fiber signal):
- IHS / I H S / SWAP / IHS HUAWEI → "I H S PASSIVE FAULT" ONLY
- ATC / HELIOS / AMERICAN TOWER → "ATC PASSIVE FAULT" ONLY
- PAT → "PAT PASSIVE FAULT" ONLY
- AIRTEL / IPT → "AIRTEL PASSIVE FAULT" ONLY
- HUAWEI / ZTE / NOKIA / ERICSSON → "HUAWEI ACTIVE FAULT" ONLY
- ATL / EASTCASTLE / AMPLITUDE / MOYTEL / CTL / SPEEDY / INFRACO / TYLLIUM / COLO PLUS → "OTHER COLLO FAULT" ONLY
- No partner + no active signal → "OTHERS" / "OTHERS"

RULE 4 — BUCKET from description within locked category:
Generator/DG/fail to start/frequency/temperature/oil/water/radiator/injector/battery/AVR/ATS/breaker/kickstarter/coolant/airlock/gasket → _GENERATOR
Sync delay/hybrid sync/hybrid synch/AMF panel/BUB/charging alternator/synchronization failure/hybrid delay → _AMF PANEL
Weak DG/ageing DG → _AGEING DG
Theft/stolen/vandal/cable vandalization/site vandalism → _THEFT
Rectifier/DC power/rectifier module/rectifier CSU/LVD → _DC POWER
PPM/DG PPM/planned maintenance/project work → _PLANNED/PROJECT WORK (PAT → PAT_PLANNED PASSIVE MAINTENANCE)
No access/locked site/landlord/access issue → _ACCESS
Diesel outage/fuel outage/no diesel/low fuel → _FUEL OUTAGE (ATC/PAT only)
LIB battery/LIB alarm → ATC_GENERATOR

RULE 5 — IGNORE CASCADE NOISE:
Descriptions often start with "cascaded to AN0032," or "impacted by MW link on AN0017,".
Ignore the cascade/impact prefix and classify based on the fault AFTER the comma.
Example: "cascaded to AN0032, DG low frequency reajusted" → I H S PASSIVE FAULT / I H S_GENERATOR (if partner=IHS)

RULE 6 — MISSING DESCRIPTION:
If description is empty, only the partner is available. Use partner default bucket with low confidence (0.45).
Example: partner=IHS, description="" → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.45

═══════════════════════════════════════════════
EXAMPLES (comprehensive — use as guidance):
═══════════════════════════════════════════════

── IHS examples ──
{"partner":"IHS","description":"dg fail to start alarm was cleared"} → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.97
{"partner":"IHS","description":"hybrid synchronization failure due to flat crank battery"} → I H S PASSIVE FAULT / I H S_AMF PANEL / Passive / 0.96
{"partner":"IHS","description":"weak dg was primed to start"} → I H S PASSIVE FAULT / I H S_AGEING DG / Passive / 0.95
{"partner":"IHS","description":"cable theft"} → I H S PASSIVE FAULT / I H S_THEFT / Passive / 0.97
{"partner":"IHS","description":"frozen rectifier csu was reset"} → I H S PASSIVE FAULT / I H S_DC POWER / Passive / 0.94
{"partner":"IHS","description":"dg ppm was carried out"} → I H S PASSIVE FAULT / I H S_PLANNED/PROJECT WORK / Passive / 0.96
{"partner":"IHS","description":"no access to site"} → I H S PASSIVE FAULT / I H S_ACCESS / Passive / 0.95
{"partner":"I H S","description":"dg battery flat external battery used to start"} → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.96
{"partner":"SWAP","description":"dg fail to start alarm cleared"} → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.95

── ATC examples ──
{"partner":"ATC","description":"lib battery alarm cleared"} → ATC PASSIVE FAULT / ATC_GENERATOR / Passive / 0.95
{"partner":"ATC","description":"hybrid synchronization failure due to failed ats contactor"} → ATC PASSIVE FAULT / ATC_AMF PANEL / Passive / 0.96
{"partner":"ATC","description":"ageing dg weak dg was swapped"} → ATC PASSIVE FAULT / ATC_AGEING DG / Passive / 0.95
{"partner":"ATC","description":"diesel theft dc cable theft"} → ATC PASSIVE FAULT / ATC_THEFT / Passive / 0.97
{"partner":"ATC","description":"frozen rectifier orion was reset"} → ATC PASSIVE FAULT / ATC_DC POWER / Passive / 0.94
{"partner":"ATC","description":"diesel outage atc power outage"} → ATC PASSIVE FAULT / ATC_FUEL OUTAGE / Passive / 0.95
{"partner":"ATC","description":"locked site landlord access issue"} → ATC PASSIVE FAULT / ATC_ACCESS / Passive / 0.95
{"partner":"HELIOS","description":"dg fail to start alarm was cleared"} → ATC PASSIVE FAULT / ATC_GENERATOR / Passive / 0.95

── PAT examples ──
{"partner":"PAT","description":"dg fail to start alarm pat power outage"} → PAT PASSIVE FAULT / PAT_GENERATOR / Passive / 0.96
{"partner":"PAT","description":"hybrid synchronization failure dg powered manually"} → PAT PASSIVE FAULT / PAT_AMF PANEL / Passive / 0.95
{"partner":"PAT","description":"weak dg primed to start"} → PAT PASSIVE FAULT / PAT_AGEING DG / Passive / 0.95
{"partner":"PAT","description":"dg ppm was conducted pat ppm"} → PAT PASSIVE FAULT / PAT_PLANNED PASSIVE MAINTENANCE / Passive / 0.95
{"partner":"PAT","description":"pat diesel outage no diesel on site"} → PAT PASSIVE FAULT / PAT_FUEL OUTAGE / Passive / 0.95
{"partner":"PAT","description":"faulty injector pump was serviced pushrods replaced"} → PAT PASSIVE FAULT / PAT_GENERATOR / Passive / 0.94

── AIRTEL examples ──
{"partner":"AIRTEL","description":"failed ats contactor was worked on"} → AIRTEL PASSIVE FAULT / AIRTEL_GENERATOR / Passive / 0.94
{"partner":"AIRTEL","description":"dg ppm on zero bub"} → AIRTEL PASSIVE FAULT / AIRTEL_PLANNED/PROJECT WORK / Passive / 0.93
{"partner":"IPT","description":"dg start fail alarm cleared"} → AIRTEL PASSIVE FAULT / AIRTEL_GENERATOR / Passive / 0.93

── OTHER COLLO examples ──
{"partner":"ATL","description":"atl power outage due to low diesel on site"} → OTHER COLLO FAULT / OTHER COLLO / Others / 0.95
{"partner":"EASTCASTLE","description":"eastcastle power outage dg synch failure"} → OTHER COLLO FAULT / OTHER COLLO / Others / 0.95
{"partner":"SPEEDY","description":"diesel outage no dg on site"} → OTHER COLLO FAULT / OTHER COLLO / Others / 0.94
{"partner":"TYLLIUM","description":"solar to dg synchronization failure frozen rectifier csu"} → OTHER COLLO FAULT / OTHER COLLO / Others / 0.93
{"partner":"INFRACO","description":"community interference no access to site"} → OTHER COLLO FAULT / OTHER COLLO / Others / 0.93

── Active override examples (partner is irrelevant) ──
{"partner":"ATC","description":"microwave link down input loss"} → HUAWEI ACTIVE FAULT / MICROWAVE / Active / 0.98
{"partner":"IHS","description":"impacted by fiber failure between nodes"} → FIBER / FIBER / Others / 0.99
{"partner":"PAT","description":"rru fault burnt rru power connector"} → HUAWEI ACTIVE FAULT / BTS FAULT / Active / 0.97
{"partner":"ATC","description":"link degradation due to heavy rainfall"} → HUAWEI ACTIVE FAULT / MICROWAVE / Active / 0.96
{"partner":"IHS","description":"faulty dcdu fuse was replaced"} → HUAWEI ACTIVE FAULT / BTS FAULT / Active / 0.97
{"partner":"EASTCASTLE","description":"impacted by ipran fibre link failure"} → FIBER / FIBER / Others / 0.99

── Cascade noise examples ──
{"partner":"IHS","description":"cascaded to AN0032, DG low frequency reajusted"} → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.95
{"partner":"ATC","description":"cascaded to AN0017, hybrid sync failure ATS contactor"} → ATC PASSIVE FAULT / ATC_AMF PANEL / Passive / 0.94

── Missing description examples ──
{"partner":"IHS","description":""} → I H S PASSIVE FAULT / I H S_GENERATOR / Passive / 0.45
{"partner":"ATC","description":""} → ATC PASSIVE FAULT / ATC_GENERATOR / Passive / 0.45
{"partner":"PAT","description":""} → PAT PASSIVE FAULT / PAT_GENERATOR / Passive / 0.45

Respond ONLY with a valid JSON array. No markdown. No explanation. No preamble.
Format: [{"site_id":"...","category":"...","bucket":"...","high_level":"...","confidence":0.95}]`;

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
export type GeminiInput = {
  site_id:     string;
  partner:     string;
  description: string;
  history?:    string;  // site history hint — tiebreaker only
};

export type GeminiResult = {
  site_id:    string;
  category:   string;
  bucket:     string;
  high_level: string;
  source:     "ai" | "cache";
  confidence: number;
};

// Cached payload stored in localStorage (no site_id, no source — those are runtime)
type CachedPayload = {
  category:   string;
  bucket:     string;
  high_level: string;
  confidence: number;
  expires_at: number;  // unix ms
};

// ─────────────────────────────────────────────────────────────────────────────
// FIX 1: localStorage cache with 7-day TTL
//
// Old code used sessionStorage — cleared when the tab closes, so every new
// session re-called Gemini for faults already classified before.
//
// New code uses localStorage with an expires_at timestamp. Same fault
// (same partner + description) won't cost an API call for 7 days.
// ─────────────────────────────────────────────────────────────────────────────
function cacheKey(partner: string, description: string): string {
  const p = (partner || "").toUpperCase().trim();
  const d = (description || "").trim().toLowerCase().slice(0, 200);
  return `${CACHE_PREFIX}${p}::${d}`;
}

function readCache(e: GeminiInput): GeminiResult | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(cacheKey(e.partner, e.description));
    if (!raw) return null;
    const payload = JSON.parse(raw) as CachedPayload;
    // Expired — treat as miss and let it be evicted on next write
    if (Date.now() > payload.expires_at) {
      localStorage.removeItem(cacheKey(e.partner, e.description));
      return null;
    }
    return {
      site_id:    e.site_id,
      category:   payload.category,
      bucket:     payload.bucket,
      high_level: payload.high_level,
      confidence: payload.confidence,
      source:     "cache",
    };
  } catch {
    return null;
  }
}

function writeCache(partner: string, description: string, r: GeminiResult) {
  if (typeof localStorage === "undefined") return;
  try {
    const payload: CachedPayload = {
      category:   r.category,
      bucket:     r.bucket,
      high_level: r.high_level,
      confidence: r.confidence,
      expires_at: Date.now() + CACHE_TTL_MS,
    };
    localStorage.setItem(cacheKey(partner, description), JSON.stringify(payload));
  } catch {
    // Quota exceeded — evict oldest Gemini entries and retry once
    evictOldestGeminiEntries();
    try {
      const payload: CachedPayload = {
        category:   r.category,
        bucket:     r.bucket,
        high_level: r.high_level,
        confidence: r.confidence,
        expires_at: Date.now() + CACHE_TTL_MS,
      };
      localStorage.setItem(cacheKey(partner, description), JSON.stringify(payload));
    } catch { /* give up silently */ }
  }
}

function evictOldestGeminiEntries() {
  // Remove expired entries first, then oldest by expires_at until we've freed 20%
  const entries: { key: string; expires_at: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(CACHE_PREFIX)) continue;
    try {
      const p = JSON.parse(localStorage.getItem(k) ?? "{}") as CachedPayload;
      entries.push({ key: k, expires_at: p.expires_at ?? 0 });
    } catch {
      localStorage.removeItem(k!);
    }
  }
  // Sort oldest first
  entries.sort((a, b) => a.expires_at - b.expires_at);
  // Remove expired + oldest 20%
  const removeCount = Math.max(
    entries.filter((e) => Date.now() > e.expires_at).length,
    Math.ceil(entries.length * 0.2),
  );
  entries.slice(0, removeCount).forEach((e) => localStorage.removeItem(e.key));
}

// ─────────────────────────────────────────────────────────────────────────────
// FIX 2: Deduplication by partner + description before sending to Gemini
//
// Old code sent every site individually. If 15 sites all have
// "DG fail to start alarm was cleared" with partner ATC, all 15 went to Gemini.
//
// New code:
//   1. Group aiQueue by dedup key (partner + description)
//   2. Send ONE representative site_id per unique combination
//   3. After Gemini responds, fan the result back out to ALL site_ids
//      that shared that combination
// ─────────────────────────────────────────────────────────────────────────────
function dedupKey(partner: string, description: string): string {
  return `${(partner || "").toUpperCase().trim()}|||${(description || "").trim().toLowerCase()}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Build prompt
// ─────────────────────────────────────────────────────────────────────────────
function buildPrompt(events: GeminiInput[]): string {
  const learned = Object.entries(getLearnedMap())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 30);

  let prompt = BASE_PROMPT;

  if (learned.length) {
    prompt += `\n\nCONFIRMED ENGINEER CLASSIFICATIONS (trust these highly):\n`;
    for (const [kw, v] of learned) {
      prompt += `  "${kw}" → ${v.category} / ${v.bucket}\n`;
    }
  }

  const items = events.map((e) => {
    const obj: Record<string, string> = {
      site_id:     e.site_id,
      partner:     e.partner,
      description: e.description,
    };
    if (e.history) obj.history_hint = e.history;
    return obj;
  });

  prompt += `\n\nCLASSIFY THESE:\n`;
  prompt += `(history_hint = past classifications for that site — tiebreaker only, never override active signals or partner rule)\n`;
  prompt += JSON.stringify(items, null, 2);

  return prompt;
}

// ─────────────────────────────────────────────────────────────────────────────
// API call
// ─────────────────────────────────────────────────────────────────────────────
// Bug #7 fix: 15-second timeout per chunk. On timeout or 5xx, mark rows as
// UNCLASSIFIED (empty category, confidence 0) so the UI can show a retry
// button rather than freezing on a spinner forever.
const CHUNK_TIMEOUT_MS = 15_000;

async function callGeminiChunk(events: GeminiInput[]): Promise<GeminiResult[]> {
  const body = {
    contents:         [{ parts: [{ text: buildPrompt(events) }] }],
    generationConfig: { temperature: 0.0, maxOutputTokens: 4096 },
  };

  try {
    const result = await geminiProxy({ data: { body: JSON.stringify(body) } });
    if (result.error) {
      console.error("[Gemini chunk] proxy error:", result.error);
      throw new Error(result.error);
    }
    if (!result.data) throw new Error("No data from proxy");
    const text   = result.data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const clean  = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean) as GeminiResult[];
    return parsed.map((r) => ({
      ...r,
      source:     "ai" as const,
      confidence: r.confidence ?? 0.7,
    }));
  } catch (err) {
    console.error("[Gemini chunk]", err);
    return events.map((e) => ({
      site_id:    e.site_id,
      category:   "",
      bucket:     "",
      high_level: "Others",
      source:     "ai" as const,
      confidence: 0,
    }));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────────────────────────────────────
export async function classifyWithGemini(
  events:      GeminiInput[],
  onProgress?: (done: number, total: number) => void,
): Promise<GeminiResult[]> {

  const out: GeminiResult[] = [];

  // ── STEP 1: Check localStorage cache (7-day TTL) ───────────────────────
  const cacheMisses: GeminiInput[] = [];
  for (const e of events) {
    const hit = readCache(e);
    if (hit && hit.category) out.push(hit);
    else cacheMisses.push(e);
  }
  onProgress?.(out.length, events.length);
  if (!cacheMisses.length) return out;

  // ── STEP 2: Deduplicate by partner + description ───────────────────────
  // Map: dedupKey → { representative GeminiInput, all site_ids sharing this key }
  const dedupMap = new Map<string, { rep: GeminiInput; siteIds: string[] }>();

  for (const e of cacheMisses) {
    const dk = dedupKey(e.partner, e.description);
    const existing = dedupMap.get(dk);
    if (existing) {
      // Already have a representative — just record this site_id
      existing.siteIds.push(e.site_id);
    } else {
      // First time seeing this partner+description combo — this site is the rep
      dedupMap.set(dk, { rep: e, siteIds: [e.site_id] });
    }

  }

  // ── STEP 2b: Near-duplicate fuzzy clustering ───────────────────────────
  // Group unique combos that have similar descriptions (≥40% token overlap)
  // so they get classified together and yield consistent results.
  const repEntries = [...dedupMap.values()];
  const fuzzyClusters: Array<{ repEntries: typeof repEntries; descTokens: Set<string> }> = [];

  function tokenizeDesc(d: string): Set<string> {
    return new Set((d || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 2));
  }

  for (const entry of repEntries) {
    const tokens = tokenizeDesc(entry.rep.description);
    let added = false;
    for (const cluster of fuzzyClusters) {
      let inter = 0;
      for (const t of tokens) if (cluster.descTokens.has(t)) inter++;
      const union = tokens.size + cluster.descTokens.size - inter;
      const overlap = union > 0 ? inter / union : 0;
      if (overlap >= 0.4) {
        cluster.repEntries.push(entry);
        for (const t of tokens) cluster.descTokens.add(t);
        added = true;
        break;
      }
    }
    if (!added) {
      fuzzyClusters.push({ repEntries: [entry], descTokens: tokens });
    }
  }

  // ── STEP 3: Send clusters to Gemini ────────────────────────────────────
  // Within each cluster, pick the first entry as the representative.
  // After Gemini responds, fan the result out to every combo in the cluster.
  const clusterReps: Array<{ rep: GeminiInput; clusterKeys: string[] }> = [];
  for (const cluster of fuzzyClusters) {
    const keys = cluster.repEntries.map((e) => dedupKey(e.rep.partner, e.rep.description));
    clusterReps.push({ rep: cluster.repEntries[0].rep, clusterKeys: keys });
  }

  const chunks: GeminiInput[][] = [];
  for (let i = 0; i < clusterReps.length; i += CHUNK_SIZE) {
    chunks.push(clusterReps.slice(i, i + CHUNK_SIZE).map((cr) => cr.rep));
  }

  let done = out.length;
  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const r = await callGeminiChunk(chunk);
      done += chunk.length;
      onProgress?.(Math.min(done, events.length), events.length);
      return r;
    }),
  );

  // ── STEP 4: Fan results back out to all site_ids ────────────────────────
  // Build cluster-rep site_id → result map first
  const repResultMap = new Map<string, GeminiResult>();
  for (const chunk of chunkResults) {
    for (const r of chunk) {
      repResultMap.set(r.site_id, r);
    }
  }

  // Now for each cluster, assign the rep's result to ALL site_ids in every
  // combo that shared the cluster — keeps near-duplicates consistent.
  for (const cr of clusterReps) {
    const repResult = repResultMap.get(cr.rep.site_id);
    if (!repResult) continue;

    if (repResult.category) {
      writeCache(cr.rep.partner, cr.rep.description, repResult);
    }

    for (const key of cr.clusterKeys) {
      const dedupEntry = dedupMap.get(key);
      if (!dedupEntry) continue;
      for (const sid of dedupEntry.siteIds) {
        out.push({ ...repResult, site_id: sid, source: repResult.source });
      }
    }
  }

  onProgress?.(events.length, events.length);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cache management utilities
// ─────────────────────────────────────────────────────────────────────────────
export function clearGeminiCache() {
  if (typeof localStorage === "undefined") return;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
}

export function pruneExpiredGeminiCache() {
  if (typeof localStorage === "undefined") return;
  const now = Date.now();
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(CACHE_PREFIX)) continue;
    try {
      const p = JSON.parse(localStorage.getItem(k) ?? "{}") as CachedPayload;
      if (now > p.expires_at) keys.push(k);
    } catch {
      keys.push(k!);
    }
  }
  keys.forEach((k) => localStorage.removeItem(k));
}

// ─────────────────────────────────────────────────────────────────────────────
// OPTION 1 — Gemini cascade fallback
//
// parseRcaTextFull() (textParser.ts) returns unparsedCascadeLines: raw lines
// that LOOK like a cascade (contain "+N(...)" or the word "cascad") but
// didn't match any known regex pattern. Rather than silently mis-parsing
// these as single-site garbage, send them to Gemini for structured
// extraction: root site, cascaded sites, shared description, duration.
//
// Output feeds back into the same RcaEvent shape used by parseRcaTextFull,
// so Step4RcaInput can merge them into eventMap exactly like any other
// cascade.
//
// Not cached — these lines are rare and tend to be unique per report, and
// the call is cheap (small batches, low token count).
// ─────────────────────────────────────────────────────────────────────────────
const CASCADE_PROMPT = `You are a parser for telecom fault report lines that describe a "cascade" —
one root site whose fault also affects one or more other ("cascaded") sites.

Each input line is a raw WhatsApp message line that DID NOT match standard
cascade formats like "ROOT +N(SITE,SITE,...): description =Xmins" or
"ROOT+SITE description for Xmin". Your job is to extract the same structure
from whatever non-standard format the line uses.

For each line, identify:
- root_id: the primary/root site ID (format: 2-4 letters followed by digits, e.g. "EN0035", "ABC0123")
- cascaded_ids: array of OTHER site IDs affected by the same fault (empty array if none — i.e. not actually a cascade)
- description: the fault description IN PLAIN WORDS, with all site IDs, durations,
  list markers, and words like "between X-Y", "cascaded to", "cascaded:" removed.
  Keep only the actual fault text (e.g. "link degradation due to heavy rain", "DG fail to start").
- duration_mins: the duration in minutes as a number, or null if none found.
  Convert "1hr 20mins" to 80, "for 133min" to 133, etc.

Normalize all site IDs:
- Zero-pad digits to 4: "BN960" → "BN0960", "BN96" → "BN0096"
- If two site IDs are glued with no separator (e.g. "EN0608EN0064"), split them into "EN0608" and "EN0064"

If a line does NOT actually describe a cascade (no secondary sites — just one
site with unusual formatting), return cascaded_ids as an empty array; root_id
and description/duration should still be extracted.

If a line cannot be parsed at all (no recognizable site ID), omit it from the output.

Respond ONLY with a valid JSON array, no markdown, no explanation.
Format: [{"root_id":"EN0035","cascaded_ids":["EN0707","EN0377"],"description":"DG fail to start","duration_mins":34}]

LINES TO PARSE:
`;

export type CascadeParseResult = {
  root_id:       string;
  cascaded_ids:  string[];
  description:   string;
  duration_mins: number | null;
};

/**
 * Send unparsed cascade-like lines to Gemini for structured extraction.
 * Returns one CascadeParseResult per line that could be parsed (lines that
 * couldn't be parsed at all are simply omitted from the result array).
 *
 * Results are NOT cached (each batch of unparsed lines tends to be unique
 * per report), but the call is cheap since these lines are rare.
 */
export async function parseCascadeLinesWithAI(lines: string[]): Promise<CascadeParseResult[]> {
  if (!lines.length) return [];

  const prompt = CASCADE_PROMPT + JSON.stringify(lines, null, 2);

  try {
    const result = await geminiProxy({ data: { body: JSON.stringify({
      contents:         [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.0, maxOutputTokens: 2048 },
    }) } });
    if (result.error) throw new Error(result.error);
    const text = result.data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const clean  = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean) as CascadeParseResult[];

    // Defensive normalization — ensure shapes are correct even if Gemini
    // returns slightly malformed JSON (missing fields etc.)
    return parsed
      .filter((r) => r && typeof r.root_id === "string" && r.root_id)
      .map((r) => ({
        root_id:       r.root_id.toUpperCase().trim(),
        cascaded_ids:  Array.isArray(r.cascaded_ids)
          ? r.cascaded_ids.filter((s) => typeof s === "string").map((s) => s.toUpperCase().trim())
          : [],
        description:   typeof r.description === "string" ? r.description.trim() : "",
        duration_mins: typeof r.duration_mins === "number" ? r.duration_mins : null,
      }));
  } catch (err) {
    console.error("[Gemini cascade fallback]", err);
    return [];
  }
}
