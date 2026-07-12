import { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { StepIndicator } from "./StepIndicator";
import { Step1Upload } from "./Step1Upload";
import { Step2Configure } from "./Step2Configure";
import { Step3Preview } from "./Step3Preview";
import { Step4RcaInput } from "./Step4RcaInput";
import { Step5Review } from "./Step5Review";
import { Step6Export } from "./Step6Export";
import { OnboardingTour } from "./OnboardingTour";
import { VoiceController } from "./VoiceController";
import {
  useWizardDraft,
  loadDraft,
  loadLastSelections,
  clearDraft,
  formatDraftAge,
} from "@/lib/rca/useWizardDraft";
import { useOnlineStatus } from "@/lib/rca/offlineQueue";
import type { Network, ReviewRow, SiteRow } from "@/lib/rca/types";
import type { RnaSource } from "./Step1Upload";

const today = () => new Date().toISOString().slice(0, 10);

export function Wizard() {
  const [step, setStep] = useState(0);
  const [rnaSource, setRnaSource] = useState<RnaSource | null>(null);

  const lastSel = loadLastSelections();

  const [reportDate, setReportDate] = useState(today());
  const [networks, setNetworks] = useState<Network[]>(
    lastSel.networks.length ? (lastSel.networks as Network[]) : ["2G", "3G", "4G"],
  );
  const [states, setStates] = useState<string[]>(lastSel.states);
  const [threshold, setThreshold] = useState(99.0);
  const [flat, setFlat] = useState<SiteRow[]>([]);
  const [rcaText, setRcaText] = useState("");
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [voiceFilter, setVoiceFilter] = useState("");

  const [draftBanner, setDraftBanner] = useState<{ savedAt: number; step: number } | null>(null);
  const [savedAgo, setSavedAgo] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const { isOnline, queueSize } = useOnlineStatus();

  useEffect(() => {
    const draft = loadDraft();
    if (draft && draft.step > 1) {
      setDraftBanner({ savedAt: draft.savedAt, step: draft.step });
    }
  }, []);

  useEffect(() => {
    if (step === 0) { setSavedAgo(null); return; }
    function tick() {
      const draft = loadDraft();
      if (draft?.savedAt) setSavedAgo(formatDraftAge(draft.savedAt));
    }
    tick();
    savedTimer.current = setInterval(tick, 10_000);
    return () => { if (savedTimer.current) clearInterval(savedTimer.current); };
  }, [step]);

  function restoreDraft() {
    const draft = loadDraft();
    if (!draft) return;
    const s = draft.state;
    if (s.reportDate) setReportDate(s.reportDate);
    if (s.networks) setNetworks(s.networks as Network[]);
    if (s.states) setStates(s.states);
    if (s.threshold) setThreshold(s.threshold);
    if (s.rcaText) setRcaText(s.rcaText);
    if (s.reviewRows) setReviewRows(s.reviewRows);
    // File buffers can't be saved to localStorage so rnaSource is always
    // lost on refresh. Always restore to step 0 (Upload) so the user
    // re-uploads the file — everything else (states, networks, RCA text) is
    // pre-filled from the draft so they don't lose their work.
    setStep(0);
    setDraftBanner(null);
  }

  const sourceFileName =
    rnaSource?.mode === "single"
      ? rnaSource.name
      : rnaSource?.mode === "split"
        ? Object.values(rnaSource.files)
            .filter(Boolean)
            .map((f) => f!.name)
            .join(", ")
        : "";

  useWizardDraft(
    {
      rnaFile: null,
      rnaArrayBuffer: null,
      rnaFileName: sourceFileName,
      reportDate,
      networks,
      states,
      threshold,
      filtered: {} as any,
      flatSites: flat,
      rcaMode: "text",
      rcaText,
      rcaExcelFile: null,
      reviewRows,
    },
    step,
  );

  function reset() {
    clearDraft();
    setStep(0);
    setRnaSource(null);
    setStates([]);
    setFlat([]);
    setRcaText("");
    setReviewRows([]);
    setSavedAgo(null);
  }

  // ── step renderer — always renders something so back buttons never disappear
  function renderStep() {
    switch (step) {
      case 0:
        return (
          <Step1Upload
            current={rnaSource}
            onLoaded={(source) => setRnaSource(source)}
            onNext={() => setStep(1)}
          />
        );

      case 1:
        return (
          <Step2Configure
            reportDate={reportDate}
            networks={networks}
            states={states}
            threshold={threshold}
            onChange={(p) => {
              if (p.reportDate !== undefined) setReportDate(p.reportDate);
              if (p.networks) setNetworks(p.networks);
              if (p.states) setStates(p.states);
              if (p.threshold !== undefined) setThreshold(p.threshold);
            }}
            onBack={() => setStep(0)}
            onNext={() => setStep(2)}
          />
        );

      case 2:
        // rnaSource missing means user somehow got here without uploading
        // (e.g. draft restore with no file). Show a fallback with a back button
        // so they're never stuck on a blank card.
        if (!rnaSource) {
          return (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                No file loaded — please go back and upload a file first.
              </p>
              <button
                onClick={() => setStep(1)}
                className="rounded-lg border border-border px-5 py-2 text-muted-foreground hover:text-foreground"
              >
                ← Back
              </button>
            </div>
          );
        }
        return (
          <Step3Preview
            rnaSource={rnaSource}
            networks={networks}
            states={states}
            threshold={threshold}
            onReady={(_f, fl) => setFlat(fl)}
            onBack={() => setStep(1)}
            onNext={() => setStep(3)}
          />
        );

      case 3:
        return (
          <Step4RcaInput
            sites={flat}
            rcaText={rcaText}
            onTextChange={setRcaText}
            onComplete={(rows) => { setReviewRows(rows); setStep(4); }}
            onBack={() => setStep(2)}
          />
        );

      case 4:
        return (
          <Step5Review
            rows={reviewRows}
            onChange={setReviewRows}
            onBack={() => setStep(3)}
            onNext={() => setStep(5)}
            voiceFilter={voiceFilter}
            onVoiceFilterChange={setVoiceFilter}
          />
        );

      case 5:
        return (
          <Step6Export
            rows={reviewRows}
            reportDate={reportDate}
            onBack={() => setStep(4)}
            onRestart={reset}
          />
        );

      default:
        return null;
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <OnboardingTour />
      <header className="border-b border-border bg-sidebar/60 backdrop-blur">
        <div className="mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-3 px-4 md:px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[image:var(--gradient-primary)] font-bold text-primary-foreground shadow-[var(--shadow-glow)] shrink-0">
              R
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold leading-tight truncate">RCA Report Builder</h1>
              <p className="text-[10px] sm:text-xs text-muted-foreground truncate">Huawei Nigeria · Airtel Network</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-xs text-muted-foreground w-full md:w-auto overflow-x-auto">
            {savedAgo && step > 0 && (
              <span className="text-xs text-muted-foreground/60">Saved {savedAgo}</span>
            )}
            {!isOnline && (
              <span className="text-xs font-medium text-warning">
                Offline{queueSize > 0 ? ` - ${queueSize} pending` : ""}
              </span>
            )}
            {isOnline && queueSize > 0 && (
              <span className="text-xs text-success">Syncing {queueSize}…</span>
            )}
            <Link to="/dashboard" className="text-sm text-primary hover:underline">
              Dashboard
            </Link>
            <Link to="/settings" className="text-sm text-muted-foreground hover:text-foreground">
              Settings
            </Link>
            <Link
              to="/train"
              className="rounded-md border border-border px-2 sm:px-3 py-1.5 hover:text-foreground"
            >
              Train AI
            </Link>
            <span className="hidden sm:inline">v1.0 · AI-assisted</span>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="border-b border-warning/30 bg-warning/10 px-6 py-2 text-center text-xs text-warning">
          ⚠️ You're offline — changes are saved locally and will sync automatically when reconnected
          {queueSize > 0 && ` (${queueSize} write${queueSize === 1 ? "" : "s"} queued)`}
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 md:px-6 py-8">
        {draftBanner && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-5 py-3 text-sm">
            <span className="text-primary">
              ❗ Unfinished report from <strong>{formatDraftAge(draftBanner.savedAt)}</strong> —
              your states, networks and RCA text are saved.{" "}
              <span className="text-muted-foreground">Re-upload the file to continue.</span>
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => { clearDraft(); setDraftBanner(null); }}
                className="rounded-lg border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                Discard
              </button>
              <button
                onClick={restoreDraft}
                className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
              >
                Restore settings →
              </button>
            </div>
          </div>
        )}

        <div className="mb-8">
          <StepIndicator step={step} />
        </div>

        <div className="rounded-2xl border border-border bg-card/60 p-6 shadow-2xl backdrop-blur md:p-8">
          {renderStep()}
        </div>
      </main>

      <VoiceController
        step={step}
        setStep={setStep}
        states={states}
        setStates={setStates}
        threshold={threshold}
        setThreshold={setThreshold}
        reviewRows={reviewRows}
        setReviewRows={setReviewRows}
        setVoiceFilter={setVoiceFilter}
      />
    </div>
  );
}