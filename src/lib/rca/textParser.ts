import type { RcaEvent } from "./types";

const PARTNER_HEADERS = new Set([
  "ATC", "ATC MANAGED", "IHS", "IHS MANAGED", "I H S", "I H S MANAGED",
  "PAT", "PAT MANAGED", "IPT", "IPT MANAGED", "TYLLIUM", "TYLLIUM MANAGED",
  "COLOPLUS", "COLOPLUS MANAGED", "ATL", "ATL MANAGED",
  "EASTCASTLE", "EASTCASTLE MANAGED", "EAST CASTLE", "EAST CASTLE MANAGED",
  "HUAWEI", "HUAWEI MANAGED", "HUAWEI CELL", "IHS HUAWEI MANAGED",
  "SPEEDY", "SPEEDY MANAGED", "SWAP", "SWAP MANAGED",
  "AIRTEL", "AIRTEL MANAGED", "HELIOS", "HELIOS MANAGED",
  "INFRACO", "INFRACO MANAGED", "FIBRE", "FIBER",
  "AMPLITUDE", "MOYTEL", "CTL", "COLO PLUS", "LL POWERED", "LLPOWERED",
  "EXTENDED NETWORK",
]);

const PARTNER_ALIAS: Record<string, string> = {
  "ATC MANAGED":         "ATC",
  "IHS MANAGED":         "IHS",
  "I H S":               "IHS",
  "I H S MANAGED":       "IHS",
  "PAT MANAGED":         "PAT",
  "IPT MANAGED":         "IPT",
  "TYLLIUM MANAGED":     "TYLLIUM",
  "COLOPLUS MANAGED":    "COLOPLUS",
  "ATL MANAGED":         "ATL",
  "EASTCASTLE MANAGED":  "EASTCASTLE",
  "EAST CASTLE":         "EASTCASTLE",
  "EAST CASTLE MANAGED": "EASTCASTLE",
  "HUAWEI MANAGED":      "HUAWEI",
  "HUAWEI CELL":         "HUAWEI",
  "IHS HUAWEI MANAGED":  "IHS",
  "SPEEDY MANAGED":      "SPEEDY",
  "SWAP MANAGED":        "SWAP",
  "AIRTEL MANAGED":      "AIRTEL",
  "HELIOS MANAGED":      "HELIOS",
  "INFRACO MANAGED":     "INFRACO",
  "COLO PLUS":           "COLOPLUS",
  "LL POWERED":          "LLPOWERED",
  "EXTENDED NETWORK":    "EXTENDEDNETWORK",
  FIBRE:                 "HUAWEI",
  FIBER:                 "HUAWEI",
};

// ─────────────────────────────────────────────────────────────────────────────
// SITE_RE — used only for quick existence checks (e.g. "does this line contain
// a site ID at all"). For extracting MULTIPLE site IDs from a list/parens
// (where IDs may be glued together with no separator, e.g. "EN0608EN0064"),
// use extractSiteIds() below instead, which handles that case correctly.
// ─────────────────────────────────────────────────────────────────────────────
// SITE_RE — quick existence check only (see extractSiteIds for robust extraction)
// FIX 2: site prefixes can be 2-4 letters (e.g. "AB0001" or "ABC0001")
const SITE_RE = /\b([A-Z]{2,4}\d{1,4}[A-Z]?)\b/g;

// ─────────────────────────────────────────────────────────────────────────────
// baseSiteId — normalizes a site ID to canonical XXXX#### form
//
// FIX: real WhatsApp data sometimes drops leading zeros, e.g. "BN986"
// instead of "BN0986", or "BN96" instead of "BN0096". Any 2-4 letter prefix
// followed by 1-4 digits gets zero-padded to exactly 4 digits.
// "BN986" → "BN0986", "BN96" → "BN0096", "BN0986" → "BN0986" (unchanged).
// FIX 2: prefix can be 2-4 letters, e.g. "ABC123" → "ABC0123"
// ─────────────────────────────────────────────────────────────────────────────
export function baseSiteId(raw: string): string {
  const s = String(raw || "").toUpperCase().trim();
  const m = s.match(/([A-Z]{2,4})(\d{1,4})/);
  if (!m) return s;
  return m[1] + m[2].padStart(4, "0");
}

export function normalizePartnerText(raw: string): string {
  let p = (raw || "")
    .toUpperCase().trim()
    .replace(/\b([A-Z])\.([A-Z])\.([A-Z])\b/g, "$1$2$3")
    .replace(/\b([A-Z])\.([A-Z])\b/g, "$1$2")
    .replace(/[-\/]/g, " ")
    .replace(/\s+/g, " ").trim()
    .replace(/\s*(MANAGED|TOWER|CO\.?|PARTNER|LTD\.?|NIG\.?|NIGERIA|PLC)$/g, "")
    .trim();
  if (p.includes(" ")) {
    const first = p.split(" ")[0];
    if (PARTNER_HEADERS.has(first) || PARTNER_ALIAS[first]) p = first;
  }
  return PARTNER_ALIAS[p] ?? p;
}

function extractDuration(line: string): number | null {
  // Matches "=34mins", "for 133min", "133min", "= 34 mins"
  const matches = [
    ...line.matchAll(/(?:for\s+|=\s*)?(\d+)\s*mi[nm]s?\b/gi),
  ];
  if (!matches.length) return null;
  return parseInt(matches[matches.length - 1][1], 10);
}

function stripDurationTokens(s: string): string {
  return s
    .replace(/(?:for\s+)?=*\s*\d+\s*mi[nm]s?\b/gi, "")
    .replace(/=+\s*$/g, "")
    .trim();
}

export function isDurationOnly(description: string): boolean {
  if (!description) return true;
  const stripped = description
    .replace(/[A-Z]{2,4}\d{1,4}[A-Z]?/gi, "")
    .replace(/=*\s*\d+\s*mi[nm]s?/gi, "")
    .replace(/\b(for|approx|approximately|around|about|nearly)\s*/gi, "")
    .replace(/[^a-zA-Z]/g, "")
    .trim();
  return stripped.length < 3;
}

function isHeaderLine(line: string): boolean {
  const u = line.toUpperCase().trim();
  if (/DEGRADATION REPORT/i.test(u)) return true;
  if (/^\*?(2G|3G|4G)\s+[\d\.]+/.test(u)) return true;
  if (/^\*?[A-Z0-9 ]+%\s*CONTRIBUTION/i.test(u)) return true;
  if (/^[A-Z\s]+\d+\.\d+%$/.test(u)) return true;
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Extract all site IDs from a string — handles glued IDs with no separator
// AND missing leading zeros (e.g. "BN960" → "BN0960")
//
// Real WhatsApp data sometimes has typos where two site IDs run together
// with no comma/space, e.g. "EN0608EN0064" (should be "EN0608, EN0064"),
// or where a site ID is missing leading zeros, e.g. "BN960" (should be "BN0960").
//
// Strategy: match [A-Z]{2}\d{1,4} (1-4 digits, zero-padded after), then check
// the optional trailing letter — if that letter plus the next 5 characters
// also forms a valid site ID (XX####), the trailing letter belongs to the
// NEXT id, not this one.
// ─────────────────────────────────────────────────────────────────────────────
function extractSiteIds(s: string): string[] {
  const upper = s.toUpperCase();
  const results: string[] = [];
  // Match 2-4 letters + 1-4 digits + optional trailing letter
  // (1-4 digits handles missing leading zeros, e.g. "BN960" or "BN96")
  // (2-4 letter prefix handles sites like "ABC0001")
  const re = /([A-Z]{2,4})(\d{1,4})([A-Z])?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(upper)) !== null) {
    const prefix  = m[1];
    const digits  = m[2];
    const trailingLetter = m[3];
    const padded  = digits.padStart(4, "0");

    if (trailingLetter && digits.length === 4) {
      // Only check for glued-ID ambiguity when we matched a full 4 digits —
      // a trailing letter after a short digit run (e.g. "BN96A") is just
      // a site suffix, not the start of another ID.
      const consumedLen = prefix.length + digits.length;
      const afterTrailing = upper.slice(m.index + consumedLen + 1);
      const candidate = trailingLetter + afterTrailing.slice(0, 5);
      if (/^[A-Z]{2,4}\d{1,4}/.test(candidate)) {
        // trailingLetter is the start of the NEXT glued site ID — don't consume
        results.push(prefix + padded);
        re.lastIndex = m.index + consumedLen;
        continue;
      }
      results.push(prefix + padded + trailingLetter);
    } else {
      results.push(prefix + padded);
      if (trailingLetter) {
        // Backtrack so the trailing letter can start a fresh match
        // (e.g. it might be the start of the next site ID)
        re.lastIndex = m.index + prefix.length + digits.length;
      }
    }
  }
  return results.map((id) => baseSiteId(id));
}

// ─────────────────────────────────────────────────────────────────────────────
// Clean description — remove site IDs, duration tokens, list markers, punct
// ─────────────────────────────────────────────────────────────────────────────
function cleanDesc(raw: string, siteIds: string[]): string {
  let s = raw;
  s = stripDurationTokens(s);
  // Remove site IDs (including any that weren't separated, e.g. "EN0608EN0064")
  for (const sid of siteIds) {
    s = s.replace(new RegExp(`\\b${sid}\\b`, "gi"), " ");
  }
  // Catch-all: remove any remaining site-ID-shaped tokens (handles glued IDs
  // that the per-sid loop above might miss due to overlapping matches)
  s = s.replace(/[A-Z]{2,4}\d{1,4}[A-Z]?/gi, " ");
  // Remove "between X-Y" / "between X - Y" site-range phrases left over
  s = s.replace(/\bbetween\b/gi, " ");
  // Remove leading list markers
  s = s.replace(/^\s*\d+\s*[\.\)]\s*/, "");
  // Remove non-letter chars except spaces
  s = s.replace(/[^a-zA-Z ]/g, " ");
  s = s.replace(/\s{2,}/g, " ").trim();
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// CASCADE PATTERN PARSER
//
// Handles all these variants:
//
//  A)  ROOT +N(S1,S2,...): description =Xmins
//      EN0035 +25(EN0707,...): ATC Power Outage=34mins
//
//  B)  ROOT +N(S1,S2,...) description for Xmin
//      BN0391 + 5(BN0521,...) link degradation for 133min
//
//  C)  ROOT +SITEID description =Xmins
//      EN0021+EN0429 Hybrid synch delay=17mins
//      BN0001 + BN0487 link degradation for 223min
//
//  D)  ROOT+N(ROOT) description   (site cascades to itself — treat as single)
//      EN0490+1(EN0490) Hybrid synchronization failure=36mins
//
// Returns null if pattern not matched (caller falls through to original logic)
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// findBalancedParens — find the matching closing ")" for an opening "("
// at position 0 of the string, accounting for nested parentheses.
//
// FIX 3: descriptions can contain their own parens, e.g.
// "(EN0707, EN0377) DG fail (escalated to NOC) =34mins"
// The old regex /^\(([^)]*)\)/ stops at the FIRST ")" — fine for the simple
// case above, but if the cascade LIST itself contains a nested paren group,
// naive regex truncation would cut it short. This helper walks
// character-by-character tracking depth so nested parens are preserved.
//
// Returns { content, restIdx } where restIdx is the index just after the
// matching ")", or null if `s` doesn't start with "(" or is unbalanced.
// ─────────────────────────────────────────────────────────────────────────────
function findBalancedParens(s: string): { content: string; restIdx: number } | null {
  if (s[0] !== "(") return null;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") {
      depth--;
      if (depth === 0) {
        return { content: s.slice(1, i), restIdx: i + 1 };
      }
    }
  }
  return null; // unbalanced — caller falls through
}

function parseCascadeLine(line: string): {
  rootId: string;
  cascadedIds: string[];
  description: string;
  duration: number | null;
} | null {
  const duration = extractDuration(line);

  // ── FIX 1: alternate cascade format ───────────────────────────────────────
  // "EN0035 (cascaded: EN0707, EN0377) DG fail to start =34mins"
  // "EN0035 (cascaded to EN0707, EN0377): DG fail to start =34mins"
  // Root site ID, then a parenthesized "cascaded[ to]: <site list>",
  // then the description. Checked BEFORE the "+" format since it has a
  // distinct, unambiguous marker ("cascaded").
  const altMatch = line.match(
    /^([A-Z]{2,4}\d{1,4}[A-Z]?)\s*\(\s*cascaded\s*(?:to)?\s*:?\s*([^)]*)\)\s*:?\s*(.*)/is,
  );
  if (altMatch) {
    const rootId = baseSiteId(altMatch[1]);
    let cascadedIds = extractSiteIds(altMatch[2]);
    cascadedIds = cascadedIds.filter((id) => id !== rootId);
    cascadedIds = [...new Set(cascadedIds)];
    const allIds = [rootId, ...cascadedIds];
    const description = cleanDesc(altMatch[3] ?? "", allIds);
    return { rootId, cascadedIds, description, duration };
  }

  // ── "+" format ─────────────────────────────────────────────────────────────
  // Must have a + somewhere after the root site ID
  // search for "+" itself, not "\s*+" — the latter's .search() returns
  // the index of the matched WHITESPACE before +, not + itself, which left
  // a leading "+" in afterPlus for lines like "BN0391 + 5(...)"
  const plusMatch = line.match(/\+/);
  if (!plusMatch || plusMatch.index === undefined) return null;
  const plusIdx = plusMatch.index;

  const beforePlus = line.slice(0, plusIdx).trim();
  const afterPlus  = line.slice(plusIdx + 1).trim(); // everything after the +

  // Before the + must start with a site ID
  // FIX 2: prefix can be 2-4 letters (e.g. "ABC0001")
  const rootMatch = beforePlus.match(/^([A-Z]{2,4}\d{1,4}[A-Z]?)/i);
  if (!rootMatch) return null;
  const rootId = baseSiteId(rootMatch[1]);

  // afterPlus variants:
  //  "25(EN0707,EN0377,...): desc =34mins"    → count+parens+colon
  //  "5(BN0521,...) desc for 133min"          → count+parens no colon
  //  "EN0429 Hybrid synch delay=17mins"       → bare site ID
  //  "BN0487 link degradation for 223min"     → bare site ID
  //  "1(EN0490) desc"                         → count+parens (self-cascade)

  let cascadedIds: string[] = [];
  let descRaw = "";

  // Pattern: optional count, then "("
  const countMatch = afterPlus.match(/^(\d+\s*)?\(/);
  if (countMatch) {
    // FIX 3: use balanced-paren matching instead of /^\(([^)]*)\)/ so that
    // nested parens inside the description (after the cascade list) don't
    // get truncated, e.g. "5(BN0521,...) desc (escalated to NOC) for 133min"
    const openParenIdx = countMatch[0].length - 1; // index of "(" within afterPlus
    const rest = afterPlus.slice(openParenIdx);
    const balanced = findBalancedParens(rest);
    if (balanced) {
      cascadedIds = extractSiteIds(balanced.content);
      descRaw = rest.slice(balanced.restIdx).replace(/^\s*:?\s*/, "");
    } else {
      // Unbalanced parens — fall back to old regex behaviour
      const parenMatch = afterPlus.match(/^(\d+\s*)?\(([^)]*)\)\s*:?\s*(.*)/s);
      if (parenMatch) {
        cascadedIds = extractSiteIds(parenMatch[2]);
        descRaw = parenMatch[3] ?? "";
      }
    }
  } else {
    // No parens — next token should be a site ID
    // FIX 2: prefix can be 2-4 letters
    const bareMatch = afterPlus.match(/^([A-Z]{2,4}\d{1,4}[A-Z]?)\s*(.*)/is);
    if (!bareMatch) return null;
    cascadedIds = [baseSiteId(bareMatch[1])];
    descRaw = bareMatch[2] ?? "";
  }

  // Remove self-cascades (site cascading to itself is meaningless)
  cascadedIds = cascadedIds.filter((id) => id !== rootId);
  // De-duplicate cascaded IDs (glued-ID extraction can occasionally double-count)
  cascadedIds = [...new Set(cascadedIds)];

  // Clean description
  const allIds = [rootId, ...cascadedIds];
  const description = cleanDesc(descRaw, allIds);

  return { rootId, cascadedIds, description, duration };
}

// ─────────────────────────────────────────────────────────────────────────────
// SHORT DURATION rule:
//   downtime < 15 mins AND description is empty/trivial
//   → category = "OTHERS", bucket = "OTHERS"
// ─────────────────────────────────────────────────────────────────────────────
function isShortDuration(duration: number | null, description: string): boolean {
  return duration !== null && duration < 15 && isDurationOnly(description);
}

// ─────────────────────────────────────────────────────────────────────────────
// Main parser
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// looksLikeCascade — heuristic for OPTION 1 (Gemini cascade fallback)
//
// A line that contains a "+" near a site ID, or the word "cascad", but
// which parseCascadeLine() failed to parse, is suspicious — it's PROBABLY
// a cascade in a format we haven't seen yet, not a genuinely single-site
// line that happens to contain a "+".
//
// Such lines get returned separately in ParseResult.unparsedCascadeLines so
// the caller (Step4RcaInput) can send them to Gemini for structured
// extraction instead of silently mis-parsing them as single sites.
// ─────────────────────────────────────────────────────────────────────────────
function looksLikeCascade(line: string): boolean {
  const hasSiteId = SITE_RE.test(line);
  SITE_RE.lastIndex = 0;
  if (!hasSiteId) return false;
  // ROOT + N(...) form — the core cascade header pattern
  if (/\+\s*(\d|\()/.test(line)) return true;
  // "cascaded" keyword with explicit cascade structure (site list or "to")
  // but NOT mere mentions like "cascade failure from the hub"
  if (/cascaded\s*(:|\s+to\s+|[\(\[])/i.test(line)) return true;
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// ParseResult — return type of parseRcaText
//
// events: successfully parsed RcaEvents (single-site, bulk, or cascade)
// unparsedCascadeLines: raw lines that LOOK like cascades (contain "+N(...)"
//   or "cascad") but didn't match any known pattern. The caller can send
//   these to Gemini (parseCascadeLinesWithAI in geminiClassify.ts) for
//   structured extraction as a fallback.
// ─────────────────────────────────────────────────────────────────────────────
export type ParseResult = {
  events: RcaEvent[];
  unparsedCascadeLines: string[];
};

// ─────────────────────────────────────────────────────────────────────────────
// parseRcaText — backward-compatible wrapper, returns RcaEvent[] only.
// Existing callers (Step4RcaInput) keep working unchanged.
// ─────────────────────────────────────────────────────────────────────────────
export function parseRcaText(text: string): RcaEvent[] {
  return parseRcaTextFull(text).events;
}

// ─────────────────────────────────────────────────────────────────────────────
// parseRcaTextFull — OPTION 1: returns both successfully-parsed events AND
// any lines that look like cascades but didn't match a known pattern.
// Callers can send unparsedCascadeLines to Gemini (parseCascadeLinesWithAI)
// for structured extraction, then merge the resulting events in.
// ─────────────────────────────────────────────────────────────────────────────
export function parseRcaTextFull(text: string): ParseResult {
  const results: RcaEvent[] = [];
  const unparsedCascadeLines: string[] = [];
  let currentPartner = "";

  for (const raw of text.trim().split("\n")) {
    const line = raw.trim()
      .replace(/^\*+\s*|\s*\*+$/g, "")
      .replace(/^(\d+\s*)?[\.\)]\s*/, "")
      .trim();
    if (!line || line.toUpperCase() === "NIL") continue;
    if (isHeaderLine(line)) continue;

    const upper = line.toUpperCase().trim();

    // Partner header detection
    if (PARTNER_HEADERS.has(upper)) {
      currentPartner = PARTNER_ALIAS[upper] ?? upper;
      continue;
    }
    const normalizedUpper = normalizePartnerText(upper);
    if (PARTNER_HEADERS.has(normalizedUpper) && !upper.match(SITE_RE)) {
      currentPartner = PARTNER_ALIAS[normalizedUpper] ?? normalizedUpper;
      continue;
    }

    // ── Try cascade pattern first ──────────────────────────────────────────
    const cascade = parseCascadeLine(line);
    if (cascade) {
      const { rootId, cascadedIds, description, duration } = cascade;
      const durationOnly = isDurationOnly(description);
      const shortDur = isShortDuration(duration, description);

      // Root site
      results.push({
        site_id:        rootId,
        partner:        currentPartner,
        description:    description,
        duration_mins:  duration,
        is_cascaded:    false,
        root_site:      null,
        _duration_only: durationOnly,
        _short_duration: shortDur,
      });

      // Cascaded sites — each gets root's description + is flagged as cascaded
      // from the root site (used for display: "cascaded to <rootId>, <description>")
      for (const cid of cascadedIds) {
        results.push({
          site_id:        cid,
          partner:        currentPartner,
          description:    description,   // same fault as root
          duration_mins:  duration,
          is_cascaded:    true,
          root_site:      rootId,
          _duration_only: durationOnly,
          _short_duration: shortDur,
        });
      }
      continue;
    }

    // ── OPTION 1: cascade pattern failed, but line LOOKS like a cascade ─────
    // (contains "+N(...)" form or the word "cascad") — divert to Gemini
    // fallback instead of mis-parsing as a single site with garbage text.
    if (looksLikeCascade(line)) {
      unparsedCascadeLines.push(line);
      continue;
    }

    // ── Fallback: original single-site / bulk-paren logic ─────────────────

    const duration = extractDuration(line);
    let work = stripDurationTokens(line);
    work = work.replace(/^\s*\d+\s*[\.\)]\s*/, "").trim();

    // Bulk form: "22 sites (ID,ID,...): desc"
    const bulkParen = work.match(/(\d+)\s+sites?\s*\(([^)]+)\)\s*[:\-]\s*(.+)/i);
    if (bulkParen) {
      const ids  = extractSiteIds(bulkParen[2]);
      const desc = cleanDesc(bulkParen[3], []);
      const shortDur = isShortDuration(duration, desc);
      for (const sid of ids) {
        results.push({
          site_id:        sid,
          partner:        currentPartner,
          description:    desc,
          duration_mins:  duration,
          is_cascaded:    false,
          root_site:      null,
          _duration_only: isDurationOnly(desc),
          _short_duration: shortDur,
        });
      }
      continue;
    }

    // Single / multi-site line
    const idsInLine = extractSiteIds(work);
    if (!idsInLine.length) continue;

    const desc = cleanDesc(work, idsInLine);
    const durationOnly = isDurationOnly(desc);
    const shortDur = isShortDuration(duration, desc);

    for (const sid of idsInLine) {
      results.push({
        site_id:        sid,
        partner:        currentPartner,
        description:    desc,
        duration_mins:  duration,
        is_cascaded:    false,
        root_site:      null,
        _duration_only: durationOnly,
        _short_duration: shortDur,
      });
    }
  }

  return { events: results, unparsedCascadeLines };
}