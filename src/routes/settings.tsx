import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getSettings, saveSettings, type RcaSettings } from "@/lib/rca/settings";

export const Route = createFileRoute("/settings")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "Settings" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const [s, setS] = useState<RcaSettings>(getSettings());
  const [saved, setSaved] = useState(false);

  useEffect(() => { setSaved(false); }, [s]);

  function update<K extends keyof RcaSettings>(key: K, value: RcaSettings[K]) {
    const next = { ...s, [key]: value };
    setS(next);
    saveSettings(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="mx-auto max-w-2xl px-4 md:px-6 py-6 md:py-10 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">
            Tune classification thresholds. Changes take effect immediately.
          </p>
        </div>
        <Link to="/" className="text-sm text-primary hover:underline">← Wizard</Link>
      </div>

      {saved && (
        <div className="rounded-md border border-success/30 bg-success/10 px-4 py-2 text-sm text-success">
          Saved
        </div>
      )}

      <div className="rounded-xl border border-border bg-card divide-y divide-border">
        <SettingRow label="Fuzzy match threshold" desc="Lower = stricter (0–1)">
          <input type="range" min="0.05" max="0.6" step="0.01"
            value={s.fuzzyThreshold}
            onChange={(e) => update("fuzzyThreshold", parseFloat(e.target.value))}
            className="w-32" aria-label="Fuzzy match threshold" />
          <span className="text-xs font-mono w-10 text-right">{s.fuzzyThreshold.toFixed(2)}</span>
        </SettingRow>

        <SettingRow label="Downtime match window" desc="Minutes ± for downtime-based fill">
          <input type="number" min="1" max="30"
            value={s.downtimeMatchWindow}
            onChange={(e) => update("downtimeMatchWindow", parseInt(e.target.value) || 5)}
            className="w-16 rounded border border-border bg-input px-2 py-1 text-xs"
            aria-label="Downtime match window" />
          <span className="text-xs text-muted-foreground">min</span>
        </SettingRow>

        <SettingRow label="Gemini chunk size" desc="Sites per AI call">
          <input type="number" min="1" max="50"
            value={s.geminiChunkSize}
            onChange={(e) => update("geminiChunkSize", parseInt(e.target.value) || 10)}
            className="w-16 rounded border border-border bg-input px-2 py-1 text-xs"
            aria-label="Gemini chunk size" />
        </SettingRow>

        <SettingRow label="Gemini timeout" desc="Per-chunk timeout (ms)">
          <input type="number" min="5000" max="60000" step="1000"
            value={s.geminiChunkTimeoutMs}
            onChange={(e) => update("geminiChunkTimeoutMs", parseInt(e.target.value) || 15000)}
            className="w-20 rounded border border-border bg-input px-2 py-1 text-xs"
            aria-label="Gemini timeout" />
        </SettingRow>

        <SettingRow label="Chronic threshold" desc="Appearances to flag as chronic">
          <input type="number" min="2" max="20"
            value={s.chronicThreshold}
            onChange={(e) => update("chronicThreshold", parseInt(e.target.value) || 3)}
            className="w-16 rounded border border-border bg-input px-2 py-1 text-xs"
            aria-label="Chronic threshold" />
        </SettingRow>
      </div>

      <button onClick={() => { setS(saveSettings({})); setSaved(true); setTimeout(() => setSaved(false), 2000); }}
        className="text-xs text-muted-foreground underline hover:text-foreground">
        Reset all to defaults
      </button>
    </div>
  );
}

function SettingRow({ label, desc, children }: { label: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-[11px] text-muted-foreground">{desc}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </div>
  );
}
