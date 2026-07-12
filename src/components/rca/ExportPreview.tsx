import { useMemo, useState } from "react";
import { buildPreviewRows, EXPORT_COLUMNS } from "@/lib/rca/exporter";
import type { ReviewRow } from "@/lib/rca/types";

type Props = { rows: ReviewRow[]; reportDate: string };

function fmtCell(col: string, v: unknown): string {
  if (v == null || v === "") return "";
  if (v instanceof Date) {
    const m = v.getMonth() + 1,
      d = v.getDate(),
      y = v.getFullYear();
    return `${m}/${d}/${y}`;
  }
  if (col === "availability" && typeof v === "number") return v.toFixed(4);
  if (col === "DOWNTIME" && typeof v === "number") return v.toFixed(2);
  return String(v);
}

export function ExportPreview({ rows, reportDate }: Props) {
  const sheets = useMemo(() => buildPreviewRows(rows, reportDate), [rows, reportDate]);
  const sheetNames = Object.keys(sheets);
  const [active, setActive] = useState(sheetNames[0] ?? "");
  const current = sheets[active] ?? [];

  if (!sheetNames.length) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        No rows to preview.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-lg border border-border bg-card p-1">
          {sheetNames.map((n) => (
            <button
              key={n}
              onClick={() => setActive(n)}
              className={`rounded-md px-3 py-1 text-xs font-mono ${
                active === n
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {n} <span className="opacity-60">({sheets[n].length})</span>
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          Showing first 20 rows of sheet <code className="font-mono">{active}</code>
        </span>
      </div>

      <div className="max-h-[420px] overflow-auto rounded-xl border border-border bg-card">
        <table className="min-w-full text-xs">
          <thead className="sticky top-0 bg-[#1F3864] text-white">
            <tr>
              {EXPORT_COLUMNS.map((c) => (
                <th
                  key={c}
                  className="whitespace-nowrap px-3 py-2 text-left font-semibold border-r border-white/10"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {current.slice(0, 20).map((r, i) => (
              <tr key={i} className={i % 2 === 0 ? "bg-background" : "bg-muted/40"}>
                {EXPORT_COLUMNS.map((c) => (
                  <td
                    key={c}
                    className="whitespace-nowrap px-3 py-1.5 border-r border-border/40 tabular-nums"
                  >
                    {fmtCell(c, (r as Record<string, unknown>)[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        DETAILS already cleaned (no leading numbers, no <code>+N(...)</code> blocks, no trailing{" "}
        <code>=</code> or <code>=mins</code>). DATE renders as Excel date. <code>availability</code>{" "}
        4dp · <code>DOWNTIME</code> 2dp. Header row in the .xlsx uses navy fill + white bold
        text.
      </p>
    </div>
  );
}
