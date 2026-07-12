import { cn } from "@/lib/utils";

const STEPS = ["Upload", "Configure", "Preview", "RCA Input", "Review", "Export"];

export function StepIndicator({ step }: { step: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-1 sm:gap-2 text-sm">
      {STEPS.map((label, i) => {
        const active = i === step;
        const done = i < step;
        return (
          <li key={label} className="flex items-center gap-1 sm:gap-2">
            <span
              className={cn(
                "flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full border text-[10px] sm:text-xs font-semibold transition-colors",
                done && "border-success bg-success/15 text-success",
                active &&
                  "border-primary bg-primary text-primary-foreground shadow-[var(--shadow-glow)]",
                !done && !active && "border-border bg-muted text-muted-foreground",
              )}
            >
              {done ? "✓" : i + 1}
            </span>
            <span
              className={cn(
                "text-[10px] sm:text-sm font-medium",
                active ? "text-foreground" : "text-muted-foreground",
                !active && !done && "hidden sm:inline",
              )}
            >
              {label}
            </span>
            {i < STEPS.length - 1 && <span className="mx-0.5 sm:mx-1 h-px w-3 sm:w-6 bg-border" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
