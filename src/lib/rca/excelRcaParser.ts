import * as XLSX from "xlsx";
import type { RcaEvent } from "./types";
import { baseSiteId, isDurationOnly } from "./textParser";

// ── Bug #8 fix: fuzzy header normalization ─────────────────────────────────
function normalizeHeader(h: string): string {
  return String(h || "").toUpperCase().trim().replace(/[\s_\-\.]+/g, " ");
}

const HEADER_MAP: Record<string, string> = {
  "SITE ID":            "site_id",
  "SITEID":             "site_id",
  "SITE":               "site_id",
  "TOWER PARTNER":      "partner",
  "PARTNER":            "partner",
  "OPERATOR":           "partner",
  "TOWERPARTNER":       "partner",
  "OWNER":              "partner",
  "TOWER OWNER":        "partner",
  "SITE OWNER":         "partner",
  "DESCRIPTION":        "description",
  "DETAILS":            "description",
  "DETAIL":             "description",
  "FAULT":              "description",
  "FAULT DESCRIPTION":  "description",
  "RCA":                "description",
  "RCA DESCRIPTION":    "description",
  "REASON":             "description",
  "REMARKS":            "description",
  "COMMENT":            "description",
  "COMMENTS":           "description",
  "DURATION":           "duration",
  "DURATION MINS":      "duration",
  "DURATION MINUTES":   "duration",
  "DOWNTIME":           "duration",
  "DOWNTIME MINS":      "duration",
  "MINUTES":            "duration",
  "MINS":               "duration",
  "OUTAGE":             "duration",
  "OUTAGE MINS":        "duration",
  "OUTAGE FOR NOW":     "duration",
  "OUTAGE MINUTES":     "duration",
  "OUTAGE DURATION":    "duration",
  "TOTAL OUTAGE":       "duration",
  "FME":                "fme",
  "FME NAME":           "fme",
  "ENGINEER":           "fme",
  "FIELD ENGINEER":     "fme",
};

function resolveHeaders(rawHeaders: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const h of rawHeaders) {
    const canonical = HEADER_MAP[normalizeHeader(h)];
    if (canonical) {
      if (!Object.values(result).includes(canonical)) result[h] = canonical;
    } else {
      console.warn(`[Excel upload] Unrecognised header: "${h}" — skipping column`);
    }
  }
  return result;
}

export async function parseRcaExcel(file: File): Promise<RcaEvent[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const results: RcaEvent[] = [];
  if (!rows.length) return results;

  const rawHeaders = Object.keys(rows[0]);
  const headerMap = resolveHeaders(rawHeaders);
  // Invert: canonical → raw column name
  const col: Record<string, string | undefined> = {};
  for (const [raw, canonical] of Object.entries(headerMap)) col[canonical] = raw;

  if (!col.site_id) {
    console.warn("[parseRcaExcel] No Site ID column found. Headers:", rawHeaders);
    return results;
  }

  for (const row of rows) {
    const sidRaw = String(row[col.site_id!] ?? "").trim();
    if (!sidRaw || sidRaw.toUpperCase() === "NAN") continue;
    const sid = baseSiteId(sidRaw);
    if (!sid) continue;

    const durRaw = col.duration ? row[col.duration] : null;
    const dur =
      typeof durRaw === "number" ? durRaw : durRaw ? parseFloat(String(durRaw)) || null : null;
    const desc = col.description ? String(row[col.description] ?? "").trim() : "";

    results.push({
      site_id: sid,
      partner: col.partner ? String(row[col.partner] ?? "").trim().toUpperCase() : "",
      description: desc,
      duration_mins: dur,
      is_cascaded: false,
      root_site: null,
      fme_override: col.fme ? String(row[col.fme] ?? "").trim() : "",
      _duration_only: isDurationOnly(desc),
      _short_duration: dur != null && dur < 15 && isDurationOnly(desc),
    });
  }
  return results;
}
