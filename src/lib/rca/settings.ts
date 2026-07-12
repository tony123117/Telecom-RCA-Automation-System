// Centralised settings backed by localStorage with sensible defaults.
// Users can override these via the Settings page (/settings).

const KEY = "rca:settings";

export type RcaSettings = {
  fuzzyThreshold: number;        // default 0.28
  downtimeMatchWindow: number;   // default 5 (minutes)
  geminiChunkSize: number;       // default 10
  geminiCacheTtlMs: number;      // default 7 * 24 * 60 * 60 * 1000
  geminiChunkTimeoutMs: number;  // default 15_000
  chronicThreshold: number;      // default 3
  pageSize: number;              // default 100
};

const DEFAULTS: RcaSettings = {
  fuzzyThreshold: 0.28,
  downtimeMatchWindow: 5,
  geminiChunkSize: 10,
  geminiCacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  geminiChunkTimeoutMs: 15_000,
  chronicThreshold: 3,
  pageSize: 100,
};

export function getSettings(): RcaSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(partial: Partial<RcaSettings>): RcaSettings {
  const current = getSettings();
  const next = { ...current, ...partial };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}
