import { memo, useState, useCallback } from "react";
import { loadTemplates, addTemplate, removeTemplate, bumpTemplateUse, type FaultTemplate } from "@/lib/rca/templates";
import { cn } from "@/lib/utils";

type Props = {
  onApply: (t: FaultTemplate) => void;
  currentCategory?: string;
  currentBucket?: string;
  currentDetails?: string;
};

export const FaultTemplates = memo(function FaultTemplates({ onApply, currentCategory, currentBucket, currentDetails }: Props) {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<FaultTemplate[]>(() => loadTemplates());
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveLabel, setSaveLabel] = useState("");

  const refresh = useCallback(() => {
    setTemplates(loadTemplates());
  }, []);

  function handleApply(t: FaultTemplate) {
    bumpTemplateUse(t.id);
    onApply(t);
  }

  function handleSave() {
    if (!saveLabel.trim() || !currentCategory) return;
    addTemplate(saveLabel.trim(), currentCategory, currentBucket ?? "", currentDetails ?? "");
    setSaveLabel("");
    setShowSaveForm(false);
    refresh();
  }

  function handleRemove(id: string) {
    removeTemplate(id);
    refresh();
  }

  const sorted = [...templates].sort((a, b) => b.useCount - a.useCount || b.updated - a.updated);

  return (
    <div className="rounded-xl border border-border">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
      >
        <span>Fault templates {templates.length > 0 && `(${templates.length})`}</span>
        <span className="text-muted-foreground">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="space-y-2 border-t border-border px-4 py-3">
          {sorted.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No templates saved yet. Classify a row, then click <strong>+ Save as template</strong> to save it.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {sorted.map((t) => (
              <div
                key={t.id}
                className="group relative rounded-lg border border-border bg-card/50 px-3 py-2 text-xs hover:bg-card"
              >
                <button
                  onClick={() => handleApply(t)}
                  className="block text-left font-semibold text-foreground hover:text-primary"
                >
                  {t.label}
                </button>
                <div className="mt-0.5 text-muted-foreground">
                  {t.category} / {t.bucket}
                </div>
                {t.details && (
                  <div className="mt-0.5 max-w-[200px] truncate text-muted-foreground/60">{t.details}</div>
                )}
                <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted-foreground/50">
                  <span>Used {t.useCount}x</span>
                  <button
                    onClick={() => handleRemove(t.id)}
                    className="text-destructive hover:text-destructive/80"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          {currentCategory && (
            <div className="border-t border-border pt-2">
              {showSaveForm ? (
                <div className="flex items-center gap-2">
                  <input
                    value={saveLabel}
                    onChange={(e) => setSaveLabel(e.target.value)}
                    placeholder="Template name…"
                    className="flex-1 rounded border border-border bg-input px-2 py-1 text-xs outline-none focus:border-primary"
                    onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
                    autoFocus
                  />
                  <button
                    onClick={handleSave}
                    disabled={!saveLabel.trim()}
                    className="rounded bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setShowSaveForm(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowSaveForm(true)}
                  className="text-xs font-semibold text-primary hover:text-primary/80"
                >
                  + Save current row as template
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
