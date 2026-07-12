// Non-blocking Excel/XLSB parser
// XLSX.read() on large files is synchronous and blocks the main thread,
// freezing the UI. This wrapper defers the parse via setTimeout so the
// browser can render the progress indicator before the heavy work starts,
// then resolves the promise when done.

import * as XLSX from "xlsx";

export type ParsedSheet = {
  headers: string[];
  rows:    Record<string, string>[];
};

// ─────────────────────────────────────────────────────────────────────────────
// Yield to the browser for one frame, then run fn()
// This lets React flush any pending state updates (e.g. "Parsing file…")
// before the synchronous XLSX.read() call blocks the thread.
// ─────────────────────────────────────────────────────────────────────────────
function yieldThenRun<T>(fn: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(fn());
      } catch (err) {
        reject(err);
      }
    }, 0);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Parse any Excel/XLSB file into headers + rows
// Accepts .xlsx, .xls, .xlsb, .csv
// ─────────────────────────────────────────────────────────────────────────────
export async function parseExcelFile(file: File): Promise<ParsedSheet> {
  const buf = await file.arrayBuffer();

  // Defer XLSX.read() off the current frame so the UI can update first
  return yieldThenRun(() => {
    const wb   = XLSX.read(buf, { type: "array", cellDates: false });
    const ws   = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws, {
      defval: "",
      raw:    false,
    });
    const headers = rows.length ? Object.keys(rows[0]) : [];
    return { headers, rows };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Parse only the first N rows — useful for column-mapping preview
// where we only need a sample, not the full dataset
// ─────────────────────────────────────────────────────────────────────────────
export async function parseExcelPreview(
  file:     File,
  maxRows = 5,
): Promise<ParsedSheet> {
  const buf = await file.arrayBuffer();

  return yieldThenRun(() => {
    const wb   = XLSX.read(buf, { type: "array", cellDates: false });
    const ws   = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws, {
      defval: "",
      raw:    false,
    });
    const headers = rows.length ? Object.keys(rows[0]) : [];
    return { headers, rows: rows.slice(0, maxRows) };
  });
}
