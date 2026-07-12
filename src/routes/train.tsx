import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState, useMemo } from "react";
import { getLearnedMap, saveLearned, hydrateFromSupabase, bulkSaveLearned } from "@/lib/rca/storage";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { RCA_BUCKETS } from "@/lib/rca/seeds";


export const Route = createFileRoute("/train")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "Train RCA AI" }] }),
  component: TrainPage,
});

type Entry = [string, { category: string; bucket: string; count: number }];
type EditState = { keyword: string; category: string; bucket: string } | null;

function TrainPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState(Object.keys(RCA_BUCKETS)[0]);
  const [bucket, setBucket] = useState(RCA_BUCKETS[Object.keys(RCA_BUCKETS)[0]][0]);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const [supaCount, setSupaCount] = useState<number | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [editRow, setEditRow] = useState<EditState>(null);
  const [importModal, setImportModal] = useState<{
    rows: { kw: string; cat: string; bkt: string }[];
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    hydrateFromSupabase(false, user?.id).then(() => {
      refresh();
      setLoading(false);
      setLastSynced(new Date());
    });
    // Get Supabase count
    let q = supabase.from("rca_learned_mappings").select("*", { count: "exact", head: true });
    if (user?.id) q = q.eq("user_id", user.id);
    q.then(({ count }: { count: number | null }) => setSupaCount(count ?? 0));
  }, [user?.id]);

  function refresh() {
    setEntries(Object.entries(getLearnedMap()).sort((a, b) => b[1].count - a[1].count));
  }

  // Filtered entries
  const filtered = useMemo(() => {
    if (!search.trim()) return entries;
    const q = search.toLowerCase();
    return entries.filter(
      ([k, v]) =>
        k.includes(q) || v.category.toLowerCase().includes(q) || v.bucket.toLowerCase().includes(q),
    );
  }, [entries, search]);
  const pageCount = Math.ceil(filtered.length / pageSize) || 1;

  async function add() {
    const k = keyword.trim();
    if (!k) return;
    setSaving(true);
    await saveLearned(k, category, bucket, undefined, user?.id);
    setKeyword("");
    refresh();
    setSaving(false);
    setSupaCount((c) => (c ?? 0) + 1);
  }

  async function remove(k: string) {
    const map = getLearnedMap();
    delete map[k];
    localStorage.setItem("rca:learned_mappings", JSON.stringify(map));
    let q = supabase.from("rca_learned_mappings").delete().eq("keyword", k);
    if (user?.id) q = q.eq("user_id", user.id);
    const { error } = await q;
    if (error) console.warn("[Remove mapping]", error.message);
    refresh();
    setSupaCount((c) => Math.max(0, (c ?? 1) - 1));
  }

  async function saveEdit() {
    if (!editRow) return;
    await saveLearned(editRow.keyword, editRow.category, editRow.bucket, undefined, user?.id);
    setEditRow(null);
    refresh();
  }

  // Import from past exports
  async function importFromHistory() {
    setImportMsg("Scanning export history…");
    const { data, error } = await supabase
      .from("rca_export_history")
      .select("details, category, bucket")
      .not("details", "is", null)
      .not("category", "is", null)
      .neq("details", "")
      .neq("category", "");
    if (error || !data) {
      setImportMsg("Failed to load history.");
      return;
    }

    // Group by (details, category, bucket) and count
    const freq: Record<string, { kw: string; cat: string; bkt: string; count: number }> = {};
    for (const r of data) {
      const details = r.details ?? "";
      const cat = r.category ?? "";
      const bkt = r.bucket ?? "";
      const key = `${details}|||${cat}|||${bkt}`;
      if (!freq[key])
        freq[key] = {
          kw: details.trim().toLowerCase().slice(0, 120),
          cat,
          bkt,
          count: 0,
        };
      freq[key].count++;
    }
    const candidates = Object.values(freq)
      .filter((x) => x.count >= 2 && RCA_BUCKETS[x.cat]?.includes(x.bkt))
      .sort((a, b) => b.count - a.count)
      .slice(0, 200);

    if (!candidates.length) {
      setImportMsg("No confirmed patterns found (need 2+ occurrences).");
      return;
    }
    setImportMsg(null);
    setImportModal({ rows: candidates.map((c) => ({ kw: c.kw, cat: c.cat, bkt: c.bkt })) });
  }

  async function confirmImportFromHistory() {
    if (!importModal) return;
    setImporting(true);
    const { added } = await bulkSaveLearned(
      importModal.rows.map((r) => ({ keyword: r.kw, category: r.cat, bucket: r.bkt })),
      (done, total) => setImportMsg(`Importing… ${done}/${total}`),
      user?.id,
    );
    setImportModal(null);
    setImporting(false);
    setImportMsg(`✓ ¦ Imported ${added} pattern${added === 1 ? "" : "s"} from export history`);
    await hydrateFromSupabase(true, user?.id);
    refresh();
    setLastSynced(new Date());
    setSupaCount((c) => (c ?? 0) + added);
  }

  async function onImport(file: File) {
    setImportMsg("Reading file…");
    try {
      // Dynamic import so XLSX only loads when actually needed
      const XLSX = await import("xlsx");

      const isExcel = file.name.endsWith(".xlsx") || file.name.endsWith(".xls");
      let rawRows: Record<string, string>[];

      if (isExcel) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        rawRows = XLSX.utils.sheet_to_json(ws, { defval: "" });
      } else {
        const text = await file.text();
        const lines = text.trim().split("\n").filter(Boolean);
        const sep = lines[0].includes("\t") ? "\t" : ",";
        const header = lines[0].split(sep).map((h) => h.trim().toLowerCase());
        rawRows = lines.slice(1).map((line) => {
          const vals = line.split(sep);
          const obj: Record<string, string> = {};
          header.forEach((h, i) => { obj[h] = (vals[i] ?? "").trim(); });
          return obj;
        });
      }

      setImportMsg(`Parsed ${rawRows.length.toLocaleString()} rows. Validating…`);

      // Validate rows
      const valid: { keyword: string; category: string; bucket: string }[] = [];
      let skipped = 0;

      for (const row of rawRows) {
        const kw = String(row.keyword ?? row.Keyword ?? row.KEYWORD ?? "").trim().toLowerCase();
        const cat = String(row.category ?? row.Category ?? row.CATEGORY ?? "").trim();
        const bkt = String(row.bucket ?? row.Bucket ?? row.BUCKET ?? "").trim();
        if (!kw || !cat || !bkt) { skipped++; continue; }
        if (!RCA_BUCKETS[cat]?.includes(bkt)) { skipped++; continue; }
        valid.push({ keyword: kw, category: cat, bucket: bkt });
      }

      if (!valid.length) {
        setImportMsg(`No valid rows found (skipped ${skipped}). Check column names: keyword, category, bucket`);
        return;
      }

      setImportMsg(`Uploading ${valid.length.toLocaleString()} rows to Supabase…`);

      // Bulk upsert with progress
      const { added, failed } = await bulkSaveLearned(valid, (done, total) => {
        setImportMsg(
          `Uploading… ${done.toLocaleString()} / ${total.toLocaleString()} rows (${Math.round((done / total) * 100)}%)`
        );
      }, user?.id);

      // Re-sync from Supabase so table reflects what was actually written
      setImportMsg(`Syncing from Supabase…`);
      await hydrateFromSupabase(true, user?.id);
      refresh();
      setLastSynced(new Date());

      // Get fresh count from Supabase
      let cq = supabase.from("rca_learned_mappings").select("*", { count: "exact", head: true });
      if (user?.id) cq = cq.eq("user_id", user.id);
      const { count } = await cq;
      setSupaCount(count ?? 0);

      setImportMsg(
     `✓ Uploaded ${added.toLocaleString()} rows${failed ? ` · ⚠ ${failed} failed` : ""}${skipped ? ` · ⚠ ${skipped} skipped (invalid)` : ""}`
      );
    } catch (e) {
      setImportMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function downloadTemplate() {
    const XLSX = await import("xlsx");
    const data = [
      { keyword: "sync delay", category: "I H S PASSIVE FAULT", bucket: "I H S_AMF PANEL" },
      { keyword: "rectifier faulty", category: "I H S PASSIVE FAULT", bucket: "I H S_DC POWER" },
      { keyword: "mw link down", category: "HUAWEI ACTIVE FAULT", bucket: "MICROWAVE" },
      { keyword: "dg fail to start", category: "ATC PASSIVE FAULT", bucket: "ATC_GENERATOR" },
      { keyword: "battery theft", category: "ATC PASSIVE FAULT", bucket: "ATC_THEFT" },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Training Data");
    XLSX.writeFile(wb, "rca-training-template.xlsx");
  }

  return (
    <div className="mx-auto max-w-4xl px-4 md:px-6 py-6 md:py-10 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Train the RCA AI</h1>
          <p className="text-sm text-muted-foreground">
            All mappings sync to Supabase in real time.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {supaCount !== null && (
            <span className="rounded-full border border-border px-2.5 py-1 bg-muted/40">
              {supaCount} in Supabase · {entries.length} local
            </span>
          )}
          {lastSynced && <span>Last synced {lastSynced.toLocaleTimeString()}</span>}
          <Link to="/dashboard" className="text-primary hover:underline">
            📊 Dashboard
          </Link>
          <Link to="/" className="text-primary hover:underline">
            ← Wizard
          </Link>
        </div>
      </div>

      {/* Bulk import */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-sm font-semibold">Bulk import</h2>
            <p className="text-xs text-muted-foreground">
              Excel / CSV / TSV • columns:{" "}
              <code className="font-mono">keyword, category, bucket</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={downloadTemplate}
              className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted"
            >
              ⬇ Template
            </button>
            <button
              onClick={importFromHistory}
              className="rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary hover:bg-primary/20"
            >
              📊 Import from past exports
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
            >
              📤 Upload file
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImport(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
        {importMsg && (
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
            {importMsg}
          </div>
        )}
      </div>

      {/* Manual add */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Add single mapping</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="e.g. rectifier faulty"
            className="rounded-lg border border-border bg-input px-3 py-2 text-sm md:col-span-2"
          />
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setBucket(RCA_BUCKETS[e.target.value][0]);
            }}
            className="rounded-lg border border-border bg-input px-3 py-2 text-sm"
          >
            {Object.keys(RCA_BUCKETS).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
            className="rounded-lg border border-border bg-input px-3 py-2 text-sm"
          >
            {(RCA_BUCKETS[category] ?? []).map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </div>
        <button
          onClick={add}
          disabled={!keyword.trim() || saving}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
        >
          {saving ? "Saving…" : "+ Add mapping"}
        </button>
      </div>

      {/* Mappings table */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border gap-3 flex-wrap">
          <h2 className="text-sm font-semibold">
            Learned mappings
            <span className="ml-2 text-xs text-muted-foreground">
              ({filtered.length}
              {search ? ` of ${entries.length}` : ""})
            </span>
          </h2>
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            placeholder="Search keyword, category, bucket…"
            className="rounded-md border border-border bg-input px-3 py-1.5 text-xs w-64 outline-none focus:border-primary"
          />
          {loading && <span className="text-xs text-muted-foreground animate-pulse">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground bg-muted/40">
            <tr>
              <th className="px-4 py-2">Keyword</th>
              <th className="px-4 py-2">Category</th>
              <th className="px-4 py-2">Bucket</th>
              <th className="px-4 py-2">Hits</th>
              <th className="px-4 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  {loading ? "Loading…" : search ? "No matches." : "No learned mappings yet."}
                </td>
              </tr>
            ) : (
              filtered.slice(page * pageSize, (page + 1) * pageSize).map(([k, v]) => (
                <tr key={k} className="border-b border-border/50 hover:bg-muted/30">
                  {editRow?.keyword === k ? (
                    <>
                      <td className="px-4 py-2 font-mono text-xs">{k}</td>
                      <td className="px-4 py-2">
                        <select
                          value={editRow.category}
                          onChange={(e) =>
                            setEditRow({
                              ...editRow,
                              category: e.target.value,
                              bucket: RCA_BUCKETS[e.target.value][0],
                            })
                          }
                          className="rounded border border-border bg-input px-1 py-0.5 text-xs w-full"
                        >
                          {Object.keys(RCA_BUCKETS).map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <select
                          value={editRow.bucket}
                          onChange={(e) => setEditRow({ ...editRow, bucket: e.target.value })}
                          className="rounded border border-border bg-input px-1 py-0.5 text-xs w-full"
                        >
                          {(RCA_BUCKETS[editRow.category] ?? []).map((b) => (
                            <option key={b}>{b}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2 tabular-nums text-xs">{v.count}</td>
                      <td className="px-4 py-2 text-right space-x-2">
                        <button onClick={saveEdit} className="text-xs text-success hover:underline">
                          Save
                        </button>
                        <button
                          onClick={() => setEditRow(null)}
                          className="text-xs text-muted-foreground hover:underline"
                        >
                          Cancel
                        </button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-2 font-mono text-xs">{k}</td>
                      <td className="px-4 py-2 text-xs">{v.category}</td>
                      <td className="px-4 py-2 text-xs">{v.bucket}</td>
                      <td className="px-4 py-2 tabular-nums text-xs">{v.count}</td>
                      <td className="px-4 py-2 text-right space-x-3">
                        <button
                          onClick={() =>
                            setEditRow({ keyword: k, category: v.category, bucket: v.bucket })
                          }
                          className="text-xs text-primary hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => remove(k)}
                          className="text-xs text-destructive hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
        {filtered.length > pageSize && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border text-xs">
            <span className="text-muted-foreground">
              Page {page + 1} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={page === 0}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
              >
                Previous
              </button>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= pageCount - 1}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Import from history modal */}
      {importModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <h2 className="text-lg font-semibold">Import from export history</h2>
            <p className="text-sm text-muted-foreground">
              Found <strong>{importModal.rows.length}</strong> confirmed patterns (appeared 2+ times
              in past exports). Import all as learned mappings?
            </p>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3 space-y-1">
              {importModal.rows.slice(0, 20).map((r, i) => (
                <div key={i} className="text-xs font-mono truncate">
                  <span className="text-primary">{r.kw}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    → {r.cat} / {r.bkt}
                  </span>
                </div>
              ))}
              {importModal.rows.length > 20 && (
                <div className="text-xs text-muted-foreground">
                  …and {importModal.rows.length - 20} more
                </div>
              )}
            </div>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setImportModal(null)}
                className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={confirmImportFromHistory}
                disabled={importing}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
              >
                {importing ? "Importing…" : `Import ${importModal.rows.length} mappings`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}