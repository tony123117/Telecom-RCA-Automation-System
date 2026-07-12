import { useState } from "react";
import { NIGERIAN_STATES } from "@/lib/rca/seeds";
import type { Network } from "@/lib/rca/types";
import { cn } from "@/lib/utils";

type Props = {
  reportDate: string;
  networks: Network[];
  states: string[];
  threshold: number;
  onChange: (
    patch: Partial<{
      reportDate: string;
      networks: Network[];
      states: string[];
      threshold: number;
    }>,
  ) => void;
  onBack: () => void;
  onNext: () => void;
};

const ZONES: Record<string, string[]> = {
  "North Central": ["Benue", "FCT", "Kogi", "Kwara", "Nasarawa", "Niger", "Plateau"],
  "North East": ["Adamawa", "Bauchi", "Borno", "Gombe", "Taraba", "Yobe"],
  "North West": ["Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Sokoto", "Zamfara"],
  "South East": ["Abia", "Anambra", "Ebonyi", "Enugu", "Imo"],
  "South South": ["Akwa Ibom", "Bayelsa", "Cross River", "Delta", "Edo", "Rivers"],
  "South West": ["Ekiti", "Lagos", "Ogun", "Ondo", "Osun", "Oyo"],
};

export function Step2Configure({
  reportDate,
  networks,
  states,
  threshold,
  onChange,
  onBack,
  onNext,
}: Props) {
  const [search, setSearch] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);

  function toggleNet(n: Network) {
    onChange({
      networks: networks.includes(n) ? networks.filter((x) => x !== n) : [...networks, n],
    });
  }
  function toggleState(s: string) {
    onChange({
      states: states.includes(s) ? states.filter((x) => x !== s) : [...states, s],
    });
  }
  function selectAll() {
    onChange({ states: [...NIGERIAN_STATES] });
  }
  function clearAll() {
    onChange({ states: [] });
  }
  function selectZone(zoneStates: string[]) {
    const next = new Set(states);
    for (const s of zoneStates) next.add(s);
    onChange({ states: [...next] });
  }
  function handlePaste() {
    const parsed = pasteText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const matched = parsed.filter((p) =>
      NIGERIAN_STATES.some((ns) => ns.toLowerCase() === p.toLowerCase()),
    );
    if (matched.length > 0) {
      const next = new Set(states);
      for (const m of matched) next.add(m);
      onChange({ states: [...next] });
    }
    setPasteText("");
    setShowPaste(false);
  }

  const visible = NIGERIAN_STATES.filter((s) => s.toLowerCase().includes(search.toLowerCase()));

  const canContinue = networks.length > 0 && states.length > 0 && reportDate;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Configure filter</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose which networks, states, and availability threshold to apply. Huawei vendor is
          always enforced.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <label className="text-sm font-medium">Report date</label>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => onChange({ reportDate: e.target.value })}
            className="w-full rounded-lg border border-border bg-input px-3 py-2 text-foreground outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">
            Availability threshold ({threshold.toFixed(1)}%)
          </label>
          <input
            type="range"
            min={90}
            max={100}
            step={0.1}
            value={threshold}
            onChange={(e) => onChange({ threshold: parseFloat(e.target.value) })}
            className="w-full accent-[var(--color-primary)]"
          />
          <div className="text-xs text-muted-foreground">
            Keeps rows where last-day availability is <strong>below</strong> this.
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">Networks</label>
        <div className="flex gap-2">
          {(["2G", "3G", "4G"] as Network[]).map((n) => {
            const on = networks.includes(n);
            return (
              <button
                key={n}
                onClick={() => toggleNet(n)}
                className={cn(
                  "rounded-lg border px-5 py-2 font-mono text-sm font-semibold transition-all",
                  on
                    ? "border-primary bg-primary text-primary-foreground shadow-[var(--shadow-glow)]"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {n}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium">
            States <span className="text-muted-foreground">({states.length} selected)</span>
          </label>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowPaste(!showPaste)}
              className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              {showPaste ? "Hide paste" : "Paste states"}
            </button>
            <button onClick={selectAll}
              className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              Select all
            </button>
            <button onClick={clearAll}
              className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              Clear
            </button>
          </div>
        </div>

        {/* Geopolitical zone quick-select */}
        {!showPaste && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(ZONES).map(([zone, zoneStates]) => {
              const zoneAllSelected = zoneStates.every((s) => states.includes(s));
              const zoneSomeSelected = zoneStates.some((s) => states.includes(s));
              return (
                <button
                  key={zone}
                  onClick={() => selectZone(zoneStates)}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-all",
                    zoneAllSelected
                      ? "bg-accent text-accent-foreground"
                      : zoneSomeSelected
                        ? "bg-accent/50 text-accent-foreground/80"
                        : "bg-muted text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                >
                  {zone}
                </button>
              );
            })}
          </div>
        )}

        {/* Paste state names */}
        {showPaste && (
          <div className="space-y-2 rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">
              Paste state names separated by commas, newlines, or semicolons.
            </p>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Lagos, Ogun, Oyo, Osun, Ekiti, Ondo"
              rows={3}
              className="w-full rounded-md border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
            />
            <div className="flex gap-2">
              <button onClick={handlePaste}
                disabled={!pasteText.trim()}
                className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40">
                Add states
              </button>
              <button onClick={() => setShowPaste(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
                Cancel
              </button>
            </div>
          </div>
        )}

        <input
          placeholder="Search states..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-md border border-border bg-input px-3 py-1 text-sm outline-none focus:border-primary"
        />
        <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto rounded-lg border border-border bg-card p-3">
          {visible.map((s) => {
            const on = states.includes(s);
            return (
              <button
                key={s}
                onClick={() => toggleState(s)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition-all",
                  on
                    ? "bg-accent text-accent-foreground"
                    : "bg-muted text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {s}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-between">
        <button
          onClick={onBack}
          className="rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
        >
          ← Back
        </button>
        <button
          disabled={!canContinue}
          onClick={onNext}
          className="rounded-lg bg-primary px-6 py-2.5 font-semibold text-primary-foreground hover:bg-primary-glow disabled:cursor-not-allowed disabled:opacity-40"
        >
          Filter & Preview →
        </button>
      </div>
    </div>
  );
}
