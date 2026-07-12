import * as XLSX from "xlsx";
import fileSaver from "file-saver";
const { saveAs } = fileSaver;
import type { ReviewRow } from "./types";
import { detectChronicSites } from "./chronicDetection";

export const EXPORT_COLUMNS = [
  "DATE",
  "Site ID",
  "Cell ID",
  "BSC",
  "Vendor",
  "Site Classification",
  "State",
  "Zone",
  "Region",
  "Site Owner / Tower Co Partner",
  "availability",
  "DOWNTIME",
  "High Level Bucket(Active/Passive/Airtel)",
  "RCA CATEGORY",
  "RCA BUCKET",
  "DETAILS",
  "FME",
  "LINKS AFFECTING",
  "ACTION PLAN",
  "TARGET DATE",
  "ACTION STATUS",
  "POF",
];

export const SHEET_NAMES: Record<string, string> = {
  "2G": "2G",
  "3G": "3G",
  "4G": "4G",
};

function colLetter(idx: number): string {
  let s = "";
  let n = idx;
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

const BORDER = {
  top: { style: "thin", color: { rgb: "B7BFC9" } },
  bottom: { style: "thin", color: { rgb: "B7BFC9" } },
  left: { style: "thin", color: { rgb: "B7BFC9" } },
  right: { style: "thin", color: { rgb: "B7BFC9" } },
};

// ━━ Yellow header row ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const HEADER_STYLE = {
  font: { bold: true, color: { rgb: "1F2937" }, sz: 11 },
  fill: { patternType: "solid", fgColor: { rgb: "FFD700" } },
  alignment: { horizontal: "center", vertical: "center", wrapText: true },
  border: BORDER,
};

function bodyStyle(rowIdx: number, opts?: { format?: string; align?: string }) {
  return {
    font: { sz: 10, color: { rgb: "1F2937" } },
    fill: {
      patternType: "solid",
      fgColor: { rgb: rowIdx % 2 === 0 ? "FFFFFF" : "F5F7FA" },
    },
    alignment: {
      vertical: "center",
      horizontal: opts?.align ?? "left",
      wrapText: true,
    },
    border: BORDER,
    ...(opts?.format ? { numFmt: opts.format } : {}),
  };
}

export type ExportPreviewRow = Record<string, string | number | Date>;

export function buildPreviewRows(
  rows: ReviewRow[],
  reportDate: string,
): Record<string, ExportPreviewRow[]> {
  const dateObj = reportDate ? new Date(`${reportDate}T00:00:00`) : new Date();
  const groups: Record<string, ReviewRow[]> = {};
  for (const r of rows) (groups[r.Network] ??= []).push(r);

  const out: Record<string, ExportPreviewRow[]> = {};
  for (const net of ["2G", "3G", "4G"]) {
    if (!groups[net]?.length) continue;
    const sorted = [...groups[net]].sort(
      (a, b) =>
        String(a.State).localeCompare(String(b.State)) ||
        String(a["Site ID"]).localeCompare(String(b["Site ID"])),
    );
    out[SHEET_NAMES[net]] = sorted.map((r) => ({
      DATE: dateObj,
      "Site ID": r["Site ID"],
      "Cell ID": r["Cell ID"] ?? "",
      BSC: r.BSC ?? "",
      Vendor: r.Vendor,
      "Site Classification": r["Site Classification"] ?? "",
      State: r.State,
      Zone: r.Zone ?? "",
      Region: r.Region ?? "",
      "Site Owner / Tower Co Partner": r["Tower Partner"] ?? "",
      availability: Number(r.availability),
      DOWNTIME: Number(r.DOWNTIME),
      "High Level Bucket(Active/Passive/Airtel)": r["High Level Bucket"] ?? "",
      "RCA CATEGORY": r["RCA CATEGORY"] ?? "",
      "RCA BUCKET": r["RCA BUCKET"] ?? "",
      DETAILS: r.DETAILS ?? "",
      FME: r.FME ?? "",
      "LINKS AFFECTING": r["LINKS AFFECTING"] ?? "",
      "ACTION PLAN": r["ACTION PLAN"] ?? "",
      "TARGET DATE": "",
      "ACTION STATUS": "",
      POF: "",
    }));
  }
  return out;
}

export function buildWorkbook(rows: ReviewRow[], reportDate: string): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const preview = buildPreviewRows(rows, reportDate);
  const sheetNames = Object.keys(preview);

  const dateIdx = EXPORT_COLUMNS.indexOf("DATE");
  const availIdx = EXPORT_COLUMNS.indexOf("availability");
  const dtIdx = EXPORT_COLUMNS.indexOf("DOWNTIME");

  for (const sheetName of sheetNames) {
    const data = preview[sheetName];
    const ws = XLSX.utils.json_to_sheet(data, {
      header: EXPORT_COLUMNS,
      cellDates: true,
    });

    // Column widths
    const widths: Record<string, number> = {
      DATE: 12,
      "Site ID": 10,
      "Cell ID": 10,
      BSC: 10,
      Vendor: 10,
      "Site Classification": 16,
      State: 14,
      Zone: 12,
      Region: 12,
      "Site Owner / Tower Co Partner": 22,
      availability: 12,
      DOWNTIME: 11,
      "High Level Bucket(Active/Passive/Airtel)": 24,
      "RCA CATEGORY": 22,
      "RCA BUCKET": 22,
      DETAILS: 50,
      FME: 18,
      "LINKS AFFECTING": 16,
      "ACTION PLAN": 30,
      "TARGET DATE": 12,
      "ACTION STATUS": 14,
      POF: 10,
    };
    ws["!cols"] = EXPORT_COLUMNS.map((c) => ({ wch: widths[c] ?? 14 }));
    ws["!rows"] = [{ hpt: 36 }]; // taller header row
    ws["!freeze"] = { xSplit: 0, ySplit: 1 };

    // Style header row (yellow)
    for (let c = 0; c < EXPORT_COLUMNS.length; c++) {
      const addr = `${colLetter(c)}1`;
      if (!ws[addr]) ws[addr] = { t: "s", v: EXPORT_COLUMNS[c] };
      ws[addr].s = HEADER_STYLE;
    }

    // Style body rows + row-level color coding
    for (let i = 0; i < data.length; i++) {
      const row = i + 2;
      const rowData = data[i];
      const avail = Number(rowData.availability);
      const cat = String(rowData["RCA CATEGORY"] ?? "");
      // Row band: red unmatched > amber low avail > green high avail > banding
      let rowFill: string | null = null;
      if (!cat)
        rowFill = "FDE2E1"; // light red
      else if (avail < 95)
        rowFill = "FCE7C8"; // amber
      else if (avail > 99) rowFill = "E1F4E1"; // soft green

      for (let c = 0; c < EXPORT_COLUMNS.length; c++) {
        const addr = `${colLetter(c)}${row}`;
        const cell = ws[addr];
        if (!cell) continue;
        let format: string | undefined;
        let align: string | undefined;
        if (c === dateIdx) {
          cell.t = "d";
          format = "m/d/yyyy";
          align = "center";
        } else if (c === availIdx) {
          cell.t = "n";
          format = "0.0000";
          align = "right";
        } else if (c === dtIdx) {
          cell.t = "n";
          format = "0.00";
          align = "right";
        }
        const style = bodyStyle(i, { format, align });
        if (rowFill) {
          style.fill = { patternType: "solid", fgColor: { rgb: rowFill } };
        }
        cell.s = style;
        if (format) cell.z = format;
      }
    }

    // Auto-filter on header row
    const lastCol = colLetter(EXPORT_COLUMNS.length - 1);
    ws["!autofilter"] = { ref: `A1:${lastCol}1` };

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  // ━━ ALL SITES sheet ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const allRows: ExportPreviewRow[] = [];
  for (const k of sheetNames) allRows.push(...preview[k]);
  if (allRows.length) {
    appendStyledSheet(wb, "ALL SITES", allRows, dateIdx, availIdx, dtIdx);
  }

  // CHRONIC SITES sheet
  const chronicIds = detectChronicSites(rows);
  if (chronicIds.size) {
    const chronicRows = allRows.filter((r) =>
      chronicIds.has(String(r["Site ID"]).toUpperCase().trim()),
    );
    if (chronicRows.length)
      appendStyledSheet(wb, "CHRONIC SITES", chronicRows, dateIdx, availIdx, dtIdx);
  }

  // ━━ SUMMARY sheet ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  appendSummarySheet(wb, rows, reportDate);

  if (!sheetNames.length) {
    const ws = XLSX.utils.json_to_sheet([{ Note: "No rows to export" }]);
    XLSX.utils.book_append_sheet(wb, ws, "Empty");
  }
  return wb;
}

function appendStyledSheet(
  wb: XLSX.WorkBook,
  name: string,
  data: ExportPreviewRow[],
  dateIdx: number,
  availIdx: number,
  dtIdx: number,
) {
  const ws = XLSX.utils.json_to_sheet(data, { header: EXPORT_COLUMNS, cellDates: true });
  ws["!cols"] = EXPORT_COLUMNS.map(() => ({ wch: 14 }));
  ws["!rows"] = [{ hpt: 36 }];
  ws["!freeze"] = { xSplit: 0, ySplit: 1 };
  for (let c = 0; c < EXPORT_COLUMNS.length; c++) {
    const addr = `${colLetter(c)}1`;
    if (!ws[addr]) ws[addr] = { t: "s", v: EXPORT_COLUMNS[c] };
    ws[addr].s = HEADER_STYLE;
  }
  for (let i = 0; i < data.length; i++) {
    const row = i + 2;
    const avail = Number(data[i].availability);
    const cat = String(data[i]["RCA CATEGORY"] ?? "");
    let rowFill: string | null = null;
    if (!cat) rowFill = "FDE2E1";
    else if (avail < 95) rowFill = "FCE7C8";
    else if (avail > 99) rowFill = "E1F4E1";
    for (let c = 0; c < EXPORT_COLUMNS.length; c++) {
      const addr = `${colLetter(c)}${row}`;
      const cell = ws[addr];
      if (!cell) continue;
      let format: string | undefined;
      let align: string | undefined;
      if (c === dateIdx) {
        cell.t = "d";
        format = "m/d/yyyy";
        align = "center";
      } else if (c === availIdx) {
        cell.t = "n";
        format = "0.0000";
        align = "right";
      } else if (c === dtIdx) {
        cell.t = "n";
        format = "0.00";
        align = "right";
      }
      const style = bodyStyle(i, { format, align });
      if (rowFill) style.fill = { patternType: "solid", fgColor: { rgb: rowFill } };
      cell.s = style;
      if (format) cell.z = format;
    }
  }
  const lastCol = colLetter(EXPORT_COLUMNS.length - 1);
  ws["!autofilter"] = { ref: `A1:${lastCol}1` };
  XLSX.utils.book_append_sheet(wb, ws, name);
}

function appendSummarySheet(wb: XLSX.WorkBook, rows: ReviewRow[], reportDate: string) {
  const total = rows.length;
  const matched = rows.filter((r) => r["RCA CATEGORY"]).length;
  const catMap: Record<string, number> = {};
  const bktMap: Record<string, number> = {};
  const fmeMap: Record<string, { sites: number; avail: number; unresolved: number }> = {};
  for (const r of rows) {
    if (r["RCA CATEGORY"]) catMap[r["RCA CATEGORY"]] = (catMap[r["RCA CATEGORY"]] ?? 0) + 1;
    if (r["RCA BUCKET"]) bktMap[r["RCA BUCKET"]] = (bktMap[r["RCA BUCKET"]] ?? 0) + 1;
    const fme = r.FME?.trim() || "Unassigned";
    if (!fmeMap[fme]) fmeMap[fme] = { sites: 0, avail: 0, unresolved: 0 };
    fmeMap[fme].sites++;
    fmeMap[fme].avail += Number(r.availability) || 0;
    if (!r["RCA CATEGORY"]) fmeMap[fme].unresolved++;
  }

  const aoa: (string | number)[][] = [
    ["RCA REPORT SUMMARY", "", "", ""],
    ["Report date", reportDate, "", ""],
    ["", "", "", ""],
    ["Total sites", total, "", ""],
    ["Matched", matched, "", ""],
    ["Unmatched", total - matched, "", ""],
    ["Match rate", total ? `${Math.round((matched / total) * 100)}%` : "0%", "", ""],
    ["", "", "", ""],
    ["CATEGORY BREAKDOWN", "Count", "", ""],
  ];
  for (const [c, n] of Object.entries(catMap).sort((a, b) => b[1] - a[1])) aoa.push([c, n, "", ""]);
  aoa.push(["", "", "", ""], ["TOP 5 FAULT BUCKETS", "Count", "", ""]);
  for (const [b, n] of Object.entries(bktMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5))
    aoa.push([b, n, "", ""]);
  aoa.push(["", "", "", ""], ["FME PERFORMANCE", "Sites", "Avg Avail", "Unresolved"]);
  for (const [fme, d] of Object.entries(fmeMap).sort((a, b) => b[1].sites - a[1].sites)) {
    aoa.push([fme, d.sites, Number((d.avail / d.sites).toFixed(2)), d.unresolved]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 32 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
  // Title bold
  if (ws["A1"]) ws["A1"].s = { font: { bold: true, sz: 14 } };
  // Section headers bold + yellow
  for (let r = 0; r < aoa.length; r++) {
    const v = aoa[r][0];
    if (typeof v === "string" && v === v.toUpperCase() && v.length > 3 && r > 0) {
      const a = `A${r + 1}`;
      const b = `B${r + 1}`;
      if (ws[a]) ws[a].s = HEADER_STYLE;
      if (ws[b]) ws[b].s = HEADER_STYLE;
    }
  }
  XLSX.utils.book_append_sheet(wb, ws, "SUMMARY");
}

export function exportReport(rows: ReviewRow[], reportDate: string) {
  const wb = buildWorkbook(rows, reportDate);
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array", cellDates: true });
  const blob = new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const date = (reportDate || "report").replace(/-/g, "");
  saveAs(blob, `RCA Report ${date}.xlsx`);
}

export async function parseFmeUpload(file: File): Promise<Record<string, string>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  if (!rows.length) return {};
  const keys = Object.keys(rows[0]);
  const siteCol = keys[0];
  const fmeCol = keys[1];
  const map: Record<string, string> = {};
  for (const r of rows) {
    const sid = String(r[siteCol] ?? "").trim();
    const name = String(r[fmeCol] ?? "").trim();
    if (sid) map[sid] = name;
  }
  return map;
}
