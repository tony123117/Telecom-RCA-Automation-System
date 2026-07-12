import { supabase } from "@/integrations/supabase/client";

const STORAGE_KEY = "rca:audit_trail";
const MAX_LOCAL_ENTRIES = 500;

export type AuditAction = "classification" | "correction" | "bulk-edit" | "export";

export type AuditEntry = {
  id: string;
  timestamp: string;
  site_id: string;
  action: AuditAction;
  before_category: string;
  before_bucket: string;
  after_category: string;
  after_bucket: string;
  method: string;
  description: string;
};

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getLocalTrail(): AuditEntry[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    console.warn("[audit] Failed to read local trail");
    return [];
  }
}

function persistLocal(trail: AuditEntry[]) {
  if (typeof window === "undefined") return;
  const trimmed = trail.slice(-MAX_LOCAL_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    console.warn("[audit] Quota exceeded, trimming harder");
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed.slice(-100)));
    } catch { console.warn("[audit] Still failed after trim, giving up"); }
  }
}

export function recordAuditEntry(entry: Omit<AuditEntry, "id" | "timestamp">) {
  const full: AuditEntry = {
    ...entry,
    id: generateId(),
    timestamp: new Date().toISOString(),
  };
  const trail = getLocalTrail();
  trail.push(full);
  persistLocal(trail);

  supabase.from("rca_audit_trail" as never).insert({
    site_id: entry.site_id,
    action: entry.action,
    before_category: entry.before_category,
    before_bucket: entry.before_bucket,
    after_category: entry.after_category,
    after_bucket: entry.after_bucket,
    method: entry.method,
    description: entry.description,
  } as never).then(({ error }: any) => {
    if (error) console.warn("[audit] supabase insert failed:", error.message);
  });

  return full;
}

export function recordBatchAudit(
  entries: Omit<AuditEntry, "id" | "timestamp">[],
) {
  const now = new Date().toISOString();
  const full: AuditEntry[] = entries.map((e) => ({
    ...e,
    id: generateId(),
    timestamp: now,
  }));

  const trail = getLocalTrail();
  trail.push(...full);
  persistLocal(trail);

  const supabaseRows = full.map((e) => ({
    site_id: e.site_id,
    action: e.action,
    before_category: e.before_category,
    before_bucket: e.before_bucket,
    after_category: e.after_category,
    after_bucket: e.after_bucket,
    method: e.method,
    description: e.description,
  }));
  supabase.from("rca_audit_trail" as never).insert(supabaseRows as never).then(({ error }: any) => {
    if (error) console.warn("[audit] batch supabase insert failed:", error.message);
  });

  return full;
}

export function getAuditTrail(limit = 100): AuditEntry[] {
  const trail = getLocalTrail();
  return trail.slice(-limit).reverse();
}

export function clearAuditTrail() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
  supabase.from("rca_audit_trail" as never).delete().neq("id" as never, "").then(() => {});
}
