// Auto-save and restore wizard draft from localStorage
// Also persists last-used state selection

import { useEffect, useRef } from "react";
import type { WizardState } from "@/lib/rca/types";

const DRAFT_KEY = "rca:draft";
const LAST_STATES_KEY = "rca:last_states";
const LAST_NETS_KEY = "rca:last_networks";

// Save full wizard state as draft (debounced 500ms)
export function useWizardDraft(state: WizardState, step: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try {
        const toSave = {
          ...state,
          rnaArrayBuffer: null,
          rnaFile: null,
          rcaExcelFile: null,
          _step: step,
          _savedAt: Date.now(),
        };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(toSave));
        if (state.states.length)
          localStorage.setItem(LAST_STATES_KEY, JSON.stringify(state.states));
        if (state.networks.length)
          localStorage.setItem(LAST_NETS_KEY, JSON.stringify(state.networks));
      } catch {
        console.warn("[Draft] Quota exceeded, draft not saved");
      }
    }, 500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [state, step]);
}

// Load saved draft
export function loadDraft(): { state: Partial<WizardState>; step: number; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      state: parsed,
      step: parsed._step ?? 0,
      savedAt: parsed._savedAt ?? 0,
    };
  } catch {
    console.warn("[Draft] Failed to load draft");
    return null;
  }
}

// Load last-used state/network selection for pre-filling Step2
export function loadLastSelections(): { states: string[]; networks: string[] } {
  try {
    const states = JSON.parse(localStorage.getItem(LAST_STATES_KEY) ?? "[]");
    const networks = JSON.parse(localStorage.getItem(LAST_NETS_KEY) ?? "[]");
    return { states, networks };
  } catch {
    console.warn("[Draft] Failed to load last selections");
    return { states: [], networks: [] };
  }
}

export function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
}

export function formatDraftAge(savedAt: number): string {
  const mins = Math.round((Date.now() - savedAt) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}
