const CHRONIC_THRESHOLD = 3;

export function detectChronicSites(rows: { "Site ID": string | number }[]): Set<string> {
  const seen: Record<string, number> = {};
  for (const r of rows) {
    const sid = String(r["Site ID"]).toUpperCase().trim();
    seen[sid] = (seen[sid] ?? 0) + 1;
  }
  return new Set(
    Object.entries(seen)
      .filter(([, c]) => c >= CHRONIC_THRESHOLD)
      .map(([s]) => s),
  );
}

export function isChronicSite(siteId: string, chronicSet: Set<string>): boolean {
  return chronicSet.has(siteId.toUpperCase().trim());
}
