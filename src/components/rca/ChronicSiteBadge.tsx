// Shows a red circle badge on sites that have appeared in 3+ past reports
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  siteId: string;
  chronicSites?: Set<string>;
};

let fetchPromise: PromiseLike<Set<string>> | null = null;

async function getAllChronicSites(): Promise<Set<string>> {
  try {
    const { data } = await supabase
      .from("rca_export_history")
      .select("site_id")
      .limit(50000);
    const counts: Record<string, number> = {};
    for (const row of data ?? []) {
      const id = (row.site_id ?? "").toUpperCase().trim();
      if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
    return new Set(
      Object.entries(counts)
        .filter(([, c]) => c >= 3)
        .map(([s]) => s),
    );
  } catch {
    return new Set<string>();
  }
}

export function ChronicSiteBadge({ siteId, chronicSites }: Props) {
  const [isChronic, setIsChronic] = useState(false);

  useEffect(() => {
    if (!siteId) return;
    const key = siteId.toUpperCase().trim();

    if (chronicSites) {
      setIsChronic(chronicSites.has(key));
      return;
    }

    getAllChronicSites().then((set) => setIsChronic(set.has(key)));
  }, [siteId, chronicSites]);

  if (!isChronic) return null;

  return (
    <span
      title="This site has appeared in 3+ reports — escalate!"
      className="ml-1 cursor-help rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold text-destructive border border-destructive/30"
    >
      ! 3+
    </span>
  );
}
