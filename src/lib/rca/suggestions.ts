// Smart DETAILS suggestions based on past exports and current report
import { supabase } from "@/integrations/supabase/client";

type Sug = { text: string; count: number; source: "history" | "current" };

const cache = new Map<string, string[]>();

export async function getDetailsSuggestions(opts: {
  category: string;
  bucket: string;
  siteId: string;
  currentRows: {
    "Site ID": unknown;
    "RCA CATEGORY": string;
    "RCA BUCKET": string;
    DETAILS: string;
  }[];
}): Promise<string[]> {
  const key = `${opts.category}|${opts.bucket}|${opts.siteId}`;
  if (cache.has(key)) return cache.get(key)!;

  const all = new Map<string, Sug>();

  // 1. Current report — same category/bucket
  for (const r of opts.currentRows) {
    if (!r.DETAILS?.trim()) continue;
    if (r["RCA CATEGORY"] !== opts.category) continue;
    if (opts.bucket && r["RCA BUCKET"] !== opts.bucket) continue;
    const t = r.DETAILS.trim();
    const cur = all.get(t);
    all.set(t, { text: t, count: (cur?.count ?? 0) + 1, source: "current" });
  }

  // 2. Supabase history — same site_id
  try {
    if (opts.siteId) {
      const { data } = await supabase
        .from("rca_export_history")
        .select("details")
        .eq("site_id", opts.siteId.toUpperCase().trim())
        .not("details", "is", null)
        .order("created_at", { ascending: false })
        .limit(20);
      for (const r of data ?? []) {
        const t = (r.details ?? "").trim();
        if (!t) continue;
        const cur = all.get(t);
        all.set(t, { text: t, count: (cur?.count ?? 0) + 1, source: "history" });
      }
    }
    // 3. Supabase history — same category+bucket (top global)
    if (opts.category) {
      const { data } = await supabase
        .from("rca_export_history")
        .select("details")
        .eq("category", opts.category)
        .eq("bucket", opts.bucket)
        .not("details", "is", null)
        .order("created_at", { ascending: false })
        .limit(40);
      for (const r of data ?? []) {
        const t = (r.details ?? "").trim();
        if (!t) continue;
        const cur = all.get(t);
        all.set(t, { text: t, count: (cur?.count ?? 0) + 1, source: "history" });
      }
    }
  } catch {
    console.warn("[suggestions] Failed to load suggestions from Supabase");
  }

  const top = [...all.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((s) => s.text);
  cache.set(key, top);
  return top;
}
