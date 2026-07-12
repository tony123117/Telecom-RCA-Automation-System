export type FaultTemplate = {
  id: string;
  label: string;
  category: string;
  bucket: string;
  details: string;
  created: number;
  updated: number;
  useCount: number;
};

const STORAGE_KEY = "rca_fault_templates";

export function loadTemplates(): FaultTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveTemplates(ts: FaultTemplate[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(ts));
}

export function addTemplate(
  label: string,
  category: string,
  bucket: string,
  details: string,
): FaultTemplate {
  const ts = loadTemplates();
  const t: FaultTemplate = {
    id: crypto.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label,
    category,
    bucket,
    details,
    created: Date.now(),
    updated: Date.now(),
    useCount: 0,
  };
  ts.push(t);
  saveTemplates(ts);
  return t;
}

export function removeTemplate(id: string): void {
  saveTemplates(loadTemplates().filter((t) => t.id !== id));
}

export function bumpTemplateUse(id: string): void {
  const ts = loadTemplates();
  const found = ts.find((t) => t.id === id);
  if (found) {
    found.useCount++;
    found.updated = Date.now();
    saveTemplates(ts);
  }
}

export function applyTemplateToRow(
  row: { "RCA CATEGORY": string; "RCA BUCKET": string; "High Level Bucket": string; DETAILS: string; _source: string; _confidence?: number; _reason?: string },
  t: FaultTemplate,
  highLevelFn: (cat: string) => string,
): void {
  row["RCA CATEGORY"] = t.category;
  row["RCA BUCKET"] = t.bucket;
  row["High Level Bucket"] = highLevelFn(t.category);
  row.DETAILS = t.details || row.DETAILS;
  row._source = "template";
  row._confidence = 0.85;
  row._reason = `template "${t.label}"`;
}
