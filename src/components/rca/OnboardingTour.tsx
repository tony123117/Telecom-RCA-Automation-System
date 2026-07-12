import { useState, useEffect } from "react";

const STORAGE_KEY = "rca:onboarding-done";

const STEPS = [
  {
    title: "Upload RNA data",
    description:
      "Upload the RNA Tracker file (.xlsb) from Airtel. This contains site-by-site availability and downtime data for the last 24 hours. You can upload a single file or split files per network (2G/3G/4G).",
  },
  {
    title: "Configure filters",
    description:
      "Set the report date, select which networks (2G/3G/4G) and states to include, and adjust the availability threshold. Sites below this threshold are flagged for RCA.",
  },
  {
    title: "Preview filtered sites",
    description:
      "Review the sites that match your filters. Check per-network tabs to see Site ID, Cell ID, State, Partner, and downtime before proceeding.",
  },
  {
    title: "Paste WhatsApp & classify",
    description:
      "This is the core step. Paste WhatsApp fault descriptions from the field team. The app auto-normalises messy text and runs a 7-layer classification pipeline: short duration → learned corrections → fiber check → active signal check → partner lock → Gemini AI → fuzzy fallback. Upload RCA Excel files too if available.",
  },
  {
    title: "Review & correct",
    description:
      "Check every site's classification in the review table. Edit categories and buckets inline, bulk-fill unmatched sites, use Smart Fill to group similar sites, or click 'Learn' to teach the AI. Keyboard shortcuts: Ctrl+F to search, Ctrl+B for bulk fill, Ctrl+Enter to confirm.",
  },
  {
    title: "Export report",
    description:
      "Download a styled Excel workbook with per-network sheets, chronic sites, and a summary. The app auto-learns all confirmed rows so the AI gets smarter over time. A WhatsApp summary is generated for sharing with the team.",
  },
];

export function OnboardingTour() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const done = localStorage.getItem(STORAGE_KEY);
    if (!done) setOpen(true);
  }, []);

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, "1");
    setOpen(false);
  }

  function next() {
    if (step < STEPS.length - 1) setStep((s) => s + 1);
    else dismiss();
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-background/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Welcome to the RCA Report Builder</h2>
          <span className="text-xs text-muted-foreground">
            {step + 1} of {STEPS.length}
          </span>
        </div>

        {/* Step indicator dots */}
        <div className="flex gap-1.5 justify-center">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30"
              }`}
            />
          ))}
        </div>

        <div className="space-y-2 min-h-[160px]">
          <h3 className="text-base font-semibold text-foreground">
            Step {step + 1}: {STEPS[step].title}
          </h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {STEPS[step].description}
          </p>
        </div>

        <div className="flex justify-between items-center pt-2">
          <button
            onClick={dismiss}
            className="text-xs text-muted-foreground underline hover:text-foreground"
          >
            Skip tour
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button
                onClick={() => setStep((s) => s - 1)}
                className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
              >
                ← Back
              </button>
            )}
            <button
              onClick={next}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
            >
              {step < STEPS.length - 1 ? "Next →" : "Got it!"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
