// Web Worker — runs XLSX parsing off the main thread so the UI never freezes.
// Loaded via ?worker in the components that need it.

import * as XLSX from "xlsx";
import type { Network, SiteRow } from "@/lib/rca/types";

// ─── copy of the parser logic (can't import from rnaParser because workers
//     need a self-contained module in most bundlers) ────────────────────────

const RNA_SHEET: Record<string, string> = {
  "2G": "2G CA", "3G": "3G CA", "4G": "4G CA",
};
const HOURLY_SHEET: Record<string, string> = {
  "2G": "Global-2G", "3G": "Global-3G", "4G": "Global-4G",
};
const STATE_NORMALIZE: Record<string, string> = {
  AKWAIBOM: "AKWA IBOM", CROSSRIVER: "CROSS RIVER", NASARAWA: "NASARAWA",
};

function normalizeState(raw: string) {
  const u = raw.toUpperCase().trim().replace(/\s+/g, " ");
  return STATE_NORMALIZE[u] ?? u;
}

function xlDate(serial: number) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  return d.toISOString().slice(0, 10);
}

function loadSheet(wb: XLSX.WorkBook, sheetName: string) {
  const sheet = wb.Sheets[sheetName];
  if (!sheet) return { rows: [] as Record<string, unknown>[], dateCols: [] as string[] };

  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  if (!raw.length) return { rows: [], dateCols: [] };

  const headers = (raw[0] as unknown[]).map((h) => (h == null ? "" : String(h)));
  const renameMap = new Map<number, string>();
  const dateCols: string[] = [];

  headers.forEach((h, i) => {
    const f = Number(h);
    if (!Number.isNaN(f) && f > 40000) {
      const ds = xlDate(f);
      renameMap.set(i, ds);
      dateCols.push(ds);
    }
  });

  const finalHeaders = headers.map((h, i) => renameMap.get(i) ?? h);
  const rows: Record<string, unknown>[] = [];

  for (let r = 1; r < raw.length; r++) {
    const row = raw[r] as unknown[];
    if (!row) continue;
    const obj: Record<string, unknown> = {};
    finalHeaders.forEach((h, i) => { obj[h] = row[i]; });
    rows.push(obj);
  }
  return { rows, dateCols };
}

function extractAvailability(
  r: Record<string, unknown>,
  sourceType: "rna" | "hourly",
  dateCols: string[],
): number | null {
  const raw = sourceType === "hourly" ? r["CA"] : dateCols.length ? r[dateCols[dateCols.length - 1]] : undefined;
  if (raw === undefined) return null;
  const v = typeof raw === "number" ? raw : parseFloat(String(raw));
  return Number.isNaN(v) ? null : v;
}

// ─── message handler ──────────────────────────────────────────────────────────

export type WorkerRequest = {
  id: string;
  mode: "single" | "split";
  // single: one buffer for the full RNA Tracker
  singleBuf?: ArrayBuffer;
  // split: one buffer per network
  splitBufs?: Partial<Record<string, ArrayBuffer>>;
  networks: string[];
  states: string[];
  threshold: number;
};

export type WorkerResponse =
  | { id: string; ok: true; result: Record<string, SiteRow[]> }
  | { id: string; ok: false; error: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, mode, singleBuf, splitBufs, networks, states, threshold } = e.data;

  try {
    const upperStates = new Set(states.map((s) => s.toUpperCase().trim().replace(/\s+/g, " ")));
    const result: Record<string, SiteRow[]> = { "2G": [], "3G": [], "4G": [] };

    for (const net of networks) {
      let wb: XLSX.WorkBook;
      let sheetName: string;
      let sourceType: "rna" | "hourly";

      if (mode === "single") {
        if (!singleBuf) continue;
        wb = XLSX.read(singleBuf, { type: "array", sheets: [RNA_SHEET[net]] });
        sheetName = RNA_SHEET[net];
        sourceType = "rna";
      } else {
        const buf = splitBufs?.[net];
        if (!buf) continue;
        const target = HOURLY_SHEET[net];
        wb = XLSX.read(buf, { type: "array", sheets: [target] });
        sheetName = wb.SheetNames.includes(target) ? target : wb.SheetNames[0];
        sourceType = "hourly";
      }

      const { rows, dateCols } = loadSheet(wb, sheetName);
      const filtered: SiteRow[] = [];

      for (const r of rows) {
        if (String(r["Vendor"] ?? "").toUpperCase().trim() !== "HUAWEI") continue;
        const state = normalizeState(String(r["State"] ?? "").trim());
        if (!upperStates.has(state)) continue;
        const siteId = String(r["Site ID"] ?? "").trim();
        if (!siteId) continue;
        const av = extractAvailability(r, sourceType, dateCols);
        if (av === null || av >= threshold) continue;

        filtered.push({
          "Site ID": siteId,
          "Cell ID": String(r["Cell ID"] ?? ""),
          BSC: String(r["BSC"] ?? r["RNC"] ?? ""),
          "Site Classification": String(r["Site Classification"] ?? ""),
          "Tower Partner": String(r["Site Owner / Tower Co Partner"] ?? r["Tower Partner"] ?? ""),
          State: state,
          Zone: String(r["Zone"] ?? ""),
          Region: String(r["Region"] ?? ""),
          availability: Math.round(av * 10000) / 10000,
          DOWNTIME: Math.round((1440 - (av * 1440) / 100) * 100) / 100,
          Vendor: "Huawei",
          Network: net as Network,
        });
      }

      result[net] = filtered;
    }

    // Transfer the result back — no structured clone needed for plain objects
    self.postMessage({ id, ok: true, result } satisfies WorkerResponse);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
