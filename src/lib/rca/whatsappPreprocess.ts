// WhatsApp RCA Pre-Processor
// Sits between the raw textarea input and parseRcaText().
// Fixes all the messy real-world formatting engineers paste from WhatsApp
// and normalises it into clean lines the parser can read reliably.

export type PreprocessResult = {
  cleaned: string;
  linesBefore: number;
  linesAfter: number;
  changes: string[];
};

// ── Helpers ───────────────────────────────────────────────────────────────

function stripEmoji(s: string): string {
  return s.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, "").trim();
}

function unwrapBold(s: string): string {
  return s.replace(/\*([^*]+)\*/g, "$1");
}

const PARTNER_ALIASES: [RegExp, string][] = [
  [/^ONE\s*$/mi, "ATC"],
  [/^NEXT\s*$/mi, "ATC"],
  [/^IHS/i, "I H S"],
  [/^IHSS\b/i, "I H S"],
  [/^I H S\s*MANAGED\b/i, "I H S"],
  [/^ATC\s*MANAGED\b/i, "ATC"],
  [/^PAT\s*MANAGED\b/i, "PAT"],
  [/^AIRTEL\s*MANAGED\b/i, "AIRTEL"],
  [/^HUAWEI\s*MANAGED\b/i, "HUAWEI"],
  [/^HELIOS\b/i, "ATC"],
  [/^TOWERCO\b/i, "ATC"],
  [/^AMG\b/i, "ATC"],
  [/^ATC\s*TOWER\b/i, "ATC"],
  [/^IHS\s*TOWER\b/i, "I H S"],
];

function normalisePartnerHeaders(line: string): string {
  for (const [re, replacement] of PARTNER_ALIASES) {
    if (re.test(line)) return line.replace(re, replacement);
  }
  return line;
}

// Duration normalisation
function normaliseDuration(line: string): string {
  // "1hr 20mins" or "1hr20mins" → total minutes
  let l = line.replace(/(\d+)\s*hr\s*s?\s*(\d+)\s*min\s*s?/gi, (_, h, m) => `${parseInt(h) * 60 + parseInt(m)}mins`);
  // "1:20hrs" format
  l = l.replace(/(\d+):(\d+)\s*hrs?\s*/gi, (_, h, m) => `${parseInt(h) * 60 + parseInt(m)}mins`);
  // "1hr" alone → minutes
  l = l.replace(/(\d+)\s*hr\s*s?\b/gi, (_, h) => `${parseInt(h) * 60}mins`);
  // "NN min" → "NNmins"
  l = l.replace(/(\d+)\s*min\b/gi, "$1mins");
  // "- NNmins" → "= NNmins"
  l = l.replace(/(?<!=)-\s*(\d+)\s*mins/gi, "= $1mins");
  // Clean leading === / == / = to single =
  l = l.replace(/={2,}/g, "=");
  // Normalise variants like "===77mims"
  l = l.replace(/=\s*(\d+)\s*mins?/gi, "=$1mins");
  // Fix "mims" → "mins"
  l = l.replace(/\bmims\b/gi, "mins");
  // "about" / "approx" / "aprox" → remove
  l = l.replace(/\b(about|approx|aprox|app)\b\s*/gi, "");
  return l;
}

function normaliseSiteID(s: string): string {
  return s.replace(/\b([A-Za-z]{2,4})\s*[-_]?\s*(\d{3,4})\b/g, (_, prefix, num) => `${prefix.toUpperCase()}${num}`);
}

// ── Domain-term normalisation ─────────────────────────────────────────────
// Expands field shorthand to canonical terms before keyword matching + Gemini.
// "gen refuse start" → "generator fail to start"
// "mw link deg" → "microwave link degradation"
// "bts rru burnt" → "bts rru burnt" (already canonical)
const DOMAIN_EXPANSIONS: Record<string, string> = {
  "gen":       "generator",
  "genset":    "generator",
  "refuse":    "fail to start",
  "refused":   "fail to start",
  "deg":       "degradation",
  "degrad":    "degradation",
  "freq":      "frequency",
  "synch":     "synchronization",
  "tx":        "transmission",
  "pm":        "ppm",
};

export function normalizeDomainText(description: string): string {
  if (!description) return "";
  return description
    .toLowerCase()
    .split(/\s+/)
    .map((word) => DOMAIN_EXPANSIONS[word] ?? word)
    .join(" ")
    .replace(/\b(fail to start to start)\b/, "fail to start")
    .replace(/\b(planned preventive maintenance preventive maintenance)\b/, "planned preventive maintenance")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ── Main preprocessor ─────────────────────────────────────────────────────

export function preprocessWhatsApp(raw: string): PreprocessResult {
  const linesBefore = raw.split("\n").filter((l) => l.trim()).length;
  const changes: string[] = [];

  let text = raw;

  // 1. Strip emoji / decorative chars
  const emojiCount = (text.match(/[\u{1F600}-\u{1F6FF}\u{2600}-\u{26FF}]/gu) || []).length;
  text = stripEmoji(text);
  if (emojiCount > 0) changes.push(`Stripped ${emojiCount} emoji`);

  // 2. Unwrap bold markdown
  text = unwrapBold(text);

  // 3. Normalise partner headers
  const lines = text.split("\n");
  let partnerFixed = 0;
  for (let i = 0; i < lines.length; i++) {
    const after = normalisePartnerHeaders(lines[i]);
    if (after !== lines[i]) partnerFixed++;
    lines[i] = after;
  }
  if (partnerFixed > 0) changes.push(`Fixed ${partnerFixed} partner header variant${partnerFixed > 1 ? "s" : ""}`);

  // 4. Normalise durations
  let durationFixed = 0;
  for (let i = 0; i < lines.length; i++) {
    const after = normaliseDuration(lines[i]);
    if (after !== lines[i]) durationFixed++;
    lines[i] = after;
  }
  if (durationFixed > 0) changes.push(`Normalised ${durationFixed} duration format${durationFixed > 1 ? "s" : ""}`);

  // 5. Normalise site IDs
  let siteIdFixed = 0;
  for (let i = 0; i < lines.length; i++) {
    const after = normaliseSiteID(lines[i]);
    if (after !== lines[i]) siteIdFixed++;
    lines[i] = after;
  }
  if (siteIdFixed > 0) changes.push(`Fixed ${siteIdFixed} site ID format${siteIdFixed > 1 ? "s" : ""}`);

  // 6. Drop separator / noise / forwarded / reply lines
  const cleaned = lines
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (/^[-=*_]{3,}$/.test(l)) return false;
      if (/^(sent from|forwarded|begin forwarded|end forwarded|reply to|original message)/i.test(l)) return false;
      if (/^on .+ wrote:$/i.test(l)) return false;
      if (/^[\[\(]\d+\/\d+\/\d+[\]\)]/i.test(l)) return false;
      return true;
    })
    .reduce<string[]>((acc, l) => {
      // Collapse consecutive blank/separator lines
      if (!l && acc.length > 0 && !acc[acc.length - 1]) return acc;
      acc.push(l);
      return acc;
    }, []);

  const linesAfter = cleaned.length;
  return {
    cleaned: cleaned.join("\n"),
    linesBefore,
    linesAfter,
    changes,
  };
}
