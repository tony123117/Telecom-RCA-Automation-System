import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const SummaryInput = z.object({
  siteIds: z.array(z.string()).max(2000),
  monthsBack: z.number().min(1).max(24).default(6),
});

const RecordInput = z.object({
  reportDate: z.string(),
  entries: z
    .array(
      z.object({
        site_id: z.string(),
        network: z.string().nullable().optional(),
        category: z.string(),
        bucket: z.string(),
        details: z.string().nullable().optional(),
        fme: z.string().nullable().optional(),
      }),
    )
    .max(2000),
});

export type SiteHistorySummary = {
  site_id: string;
  total: number;
  top_category: string;
  top_bucket: string;
  confidence: number; // 0..1, recency-weighted
  recent: {
    category: string;
    bucket: string;
    details: string | null;
    report_date: string;
  }[];
};

export const getSiteHistorySummary = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => SummaryInput.parse(input))
  .handler(async ({ data }): Promise<Record<string, SiteHistorySummary>> => {
    if (!data.siteIds.length) return {};
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date();
    since.setMonth(since.getMonth() - data.monthsBack);
    const sinceStr = since.toISOString().slice(0, 10);

    const ids = [...new Set(data.siteIds.map((s) => s.toUpperCase().trim()))];

    const { data: rows, error } = await supabaseAdmin
      .from("site_history")
      .select("site_id, category, bucket, details, report_date")
      .in("site_id", ids)
      .gte("report_date", sinceStr)
      .order("report_date", { ascending: false })
      .limit(5000);

    if (error) throw new Error(error.message);

    const now = Date.now();
    const halfLifeDays = 60;
    const grouped: Record<string, { entries: typeof rows; weights: number[] }> = {};

    for (const r of rows ?? []) {
      const sid = r.site_id;
      if (!grouped[sid]) grouped[sid] = { entries: [], weights: [] };
      const ageDays = (now - new Date(r.report_date).getTime()) / (1000 * 60 * 60 * 24);
      const weight = Math.pow(0.5, ageDays / halfLifeDays);
      grouped[sid].entries!.push(r);
      grouped[sid].weights.push(weight);
    }

    const out: Record<string, SiteHistorySummary> = {};
    for (const [sid, g] of Object.entries(grouped)) {
      const entries = g.entries ?? [];
      if (!entries.length) continue;
      const totals = new Map<string, number>(); // category|bucket -> weight
      let totalWeight = 0;
      entries.forEach((e, i) => {
        const key = `${e.category}|${e.bucket}`;
        const w = g.weights[i];
        totals.set(key, (totals.get(key) ?? 0) + w);
        totalWeight += w;
      });
      let topKey = "";
      let topWeight = 0;
      for (const [k, w] of totals)
        if (w > topWeight) {
          topKey = k;
          topWeight = w;
        }
      const [topCategory, topBucket] = topKey.split("|");
      out[sid] = {
        site_id: sid,
        total: entries.length,
        top_category: topCategory,
        top_bucket: topBucket,
        confidence: totalWeight > 0 ? topWeight / totalWeight : 0,
        recent: entries.slice(0, 5).map((e) => ({
          category: e.category,
          bucket: e.bucket,
          details: e.details,
          report_date: e.report_date,
        })),
      };
    }
    return out;
  });

export const recordSiteHistory = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => RecordInput.parse(input))
  .handler(async ({ data }) => {
    if (!data.entries.length) return { inserted: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = data.entries
      .filter((e) => e.category && e.bucket)
      .map((e) => ({
        site_id: e.site_id.toUpperCase().trim(),
        network: e.network ?? null,
        category: e.category,
        bucket: e.bucket,
        details: e.details ?? null,
        fme: e.fme ?? null,
        report_date: data.reportDate,
      }));
    if (!rows.length) return { inserted: 0 };
    const { error } = await supabaseAdmin.from("site_history").insert(rows);
    if (error) throw new Error(error.message);
    return { inserted: rows.length };
  });
