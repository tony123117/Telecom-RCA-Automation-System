import { useState, useRef, useCallback, useEffect } from "react";
import { RCA_BUCKETS, highLevel } from "@/lib/rca/seeds";
import type { ReviewRow } from "@/lib/rca/types";

type Props = {
  rows: ReviewRow[];
  onApply: (rows: ReviewRow[]) => void;
  onClose: () => void;
};

type Step = "idle" | "intro" | "asking" | "listening" | "confirming" | "done" | "error";

const SpeechRecognition =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

const CATEGORY_VOICE_MAP: [RegExp, string][] = [
  [/ihs passive|i h s passive|ihs fault|i h s fault/, "I H S PASSIVE FAULT"],
  [/atc passive|a t c passive|atc fault|a t c fault|american tower|helios/, "ATC PASSIVE FAULT"],
  [/pat passive|p a t passive|pat fault|p a t fault/, "PAT PASSIVE FAULT"],
  [/airtel passive|airtel fault/, "AIRTEL PASSIVE FAULT"],
  [/huawei active|huawei fault|active fault/, "HUAWEI ACTIVE FAULT"],
  [/other collo|collo|other colo/, "OTHER COLLO FAULT"],
  [/fibre|fiber/, "FIBER"],
  [/other|others/, "OTHERS"],
  [/access/, "ACCESS"],
];

const BUCKET_KEYWORDS: [RegExp, string][] = [
  [/generator|dg |d\.g|kickstart|fail to start|ageing dg|ageing/, "I H S_GENERATOR"],
  [/rectifier|dc power|dcdb|rect/, "I H S_DC POWER"],
  [/amf|sync|hybrid|synchronization|synch/, "I H S_AMF PANEL"],
  [/theft|stolen|vandal/, "I H S_THEFT"],
  [/planned|project work|ppm|preventive|maintenance/, "I H S_PLANNED/PROJECT WORK"],
  [/access|locked|no access/, "I H S_ACCESS"],
  [/bts fault|rru|bbu|dcdu|sfp|vswr|cell outage/, "BTS FAULT"],
  [/microwave|mw |transmission|link|ipran|idu|odu|rtn/, "MICROWAVE"],
  [/spares|spare/, "SPARES"],
  [/fuel|fuel outage/, "ATC_FUEL OUTAGE"],
];

function matchSpoken(text: string, map: [RegExp, string][]): string | null {
  const lower = text.toLowerCase();
  for (const [re, val] of map) {
    if (re.test(lower)) return val;
  }
  return null;
}

function pickDefaultBucket(category: string): string {
  const buckets = RCA_BUCKETS[category];
  return buckets?.[0] ?? "OTHERS";
}

function voiceBucketForCategory(spokenBucket: string, category: string): string {
  const buckets = RCA_BUCKETS[category] ?? [];
  const lower = spokenBucket.toLowerCase();

  const preferred: [RegExp, string][] = BUCKET_KEYWORDS.filter(([, v]) =>
    buckets.some((b) => b.endsWith(v.split("_").pop()!) || b === v)
  );

  const match = matchSpoken(lower, preferred);
  if (match && buckets.includes(match)) return match;

  const fallback = matchSpoken(lower, BUCKET_KEYWORDS);
  if (fallback) {
    const prefix = category.split(" ")[0];
    const candidate = `${prefix}_${fallback.split("_").pop()}`;
    if (buckets.includes(candidate)) return candidate;
  }

  return pickDefaultBucket(category);
}

export function VoiceAssistant({ rows, onApply, onClose }: Props) {
  const [step, setStep] = useState<Step>("idle");
  const [message, setMessage] = useState("");
  const [currentIdx, setCurrentIdx] = useState(0);
  const [partial, setPartial] = useState("");

  const recognitionRef = useRef<InstanceType<any> | null>(null);

  const unmatched = rows
    .map((r, i) => ({ row: r, idx: i }))
    .filter(({ row }) => !row["RCA CATEGORY"]);

  const speak = useCallback((text: string) => {
    return new Promise<void>((resolve) => {
      try { window.speechSynthesis.cancel(); } catch {}
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.9;
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      u.onend = finish;
      u.onerror = finish;
      // Fallback: some browsers (Chrome tab-backgrounded, autoplay-blocked,
      // or after cancel()) never fire onend. Estimate speech time and
      // resolve anyway so listening always starts.
      const estMs = Math.min(15000, Math.max(1500, text.length * 70));
      setTimeout(finish, estMs + 500);
      try { window.speechSynthesis.speak(u); } catch { finish(); }
    });
  }, []);

  const listen = useCallback(
    (timeoutMs = 8000): Promise<string> => {
      return new Promise((resolve, reject) => {
        if (!SpeechRecognition) {
          reject(new Error("Speech recognition not supported"));
          return;
        }
        const rec = new SpeechRecognition();
        recognitionRef.current = rec;
        rec.lang = "en-US";
        rec.continuous = false;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        let final = "";
        let timer = setTimeout(() => {
          rec.stop();
          reject(new Error("timeout"));
        }, timeoutMs);

        rec.onresult = (e: any) => {
          clearTimeout(timer);
          timer = setTimeout(() => rec.stop(), 2000);
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (e.results[i].isFinal) {
              final = e.results[i][0].transcript.trim();
              setPartial("");
            } else {
              setPartial(e.results[i][0].transcript);
            }
          }
        };

        rec.onerror = (e: any) => {
          clearTimeout(timer);
          reject(new Error(e.error));
        };

        rec.onend = () => {
          clearTimeout(timer);
          setPartial("");
          resolve(final || "");
        };

        rec.start();
      });
    },
    [],
  );

  const cancelListen = useCallback(() => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
    setPartial("");
  }, []);

  const classifyNext = useCallback(async () => {
    if (currentIdx >= unmatched.length) {
      setStep("done");
      await speak("All unmatched sites have been processed.");
      return;
    }

    const { row, idx } = unmatched[currentIdx];
    const siteId = String(row["Site ID"]);
    const desc = row.DETAILS?.trim() || "no description";

    setStep("asking");
    const msg = `Site ${siteId}. ${desc}. What category should this be?`;
    setMessage(msg);
    await speak(msg);

    setStep("listening");
    let heard: string;
    try {
      heard = await listen(10000);
    } catch {
      setStep("error");
      setMessage("I didn't catch that. Please try again.");
      await speak("Sorry, I didn't catch that. Say next to skip, or say the category.");
      const retry = await listen(10000).catch(() => "");
      if (!retry) {
        setCurrentIdx((i) => i + 1);
        classifyNext();
        return;
      }
      heard = retry;
    }

    if (!heard) {
      setCurrentIdx((i) => i + 1);
      classifyNext();
      return;
    }

    const lower = heard.toLowerCase();
    if (lower.includes("skip") || lower.includes("next") || lower.includes("pass")) {
      setCurrentIdx((i) => i + 1);
      classifyNext();
      return;
    }
    if (lower.includes("stop") || lower.includes("exit") || lower.includes("quit")) {
      setStep("done");
      await speak("Voice assistant stopped.");
      return;
    }

    const category = matchSpoken(heard, CATEGORY_VOICE_MAP) || guessCategory(heard);

    if (!category) {
      setStep("error");
      const retryMsg = `I couldn't find a category in "${heard}". Please say the category again, or say skip.`;
      setMessage(retryMsg);
      await speak(retryMsg);
      const retry = await listen(10000).catch(() => "");
      if (retry) {
        const cat2 = matchSpoken(retry, CATEGORY_VOICE_MAP) || guessCategory(retry);
        if (cat2) {
          applyClassification(idx, cat2, voiceBucketForCategory(retry, cat2));
          return;
        }
      }
      setCurrentIdx((i) => i + 1);
      classifyNext();
      return;
    }

    const bucket = voiceBucketForCategory(heard, category);
    applyClassification(idx, category, bucket);
  }, [currentIdx, unmatched, speak, listen]);

  function guessCategory(text: string): string | null {
    const lower = text.toLowerCase();
    if (lower.includes("ihs") || lower.includes("passive")) return "I H S PASSIVE FAULT";
    if (lower.includes("atc") || lower.includes("american") || lower.includes("helios")) return "ATC PASSIVE FAULT";
    if (lower.includes("pat")) return "PAT PASSIVE FAULT";
    if (lower.includes("airtel")) return "AIRTEL PASSIVE FAULT";
    if (lower.includes("huawei") || lower.includes("active") || lower.includes("bts") || lower.includes("microwave")) return "HUAWEI ACTIVE FAULT";
    if (lower.includes("fiber") || lower.includes("fibre")) return "FIBER";
    if (lower.includes("collo") || lower.includes("colo")) return "OTHER COLLO FAULT";
    if (lower.includes("access")) return "ACCESS";
    if (lower.includes("other")) return "OTHERS";
    return null;
  }

  function applyClassification(idx: number, category: string, bucket: string) {
    const next = rows.slice();
    next[idx] = {
      ...next[idx],
      "RCA CATEGORY": category,
      "RCA BUCKET": bucket,
      "High Level Bucket": highLevel(category),
      _source: "voice",
      _confidence: 0.95,
    } as ReviewRow;
    onApply(next);
    setCurrentIdx((i) => i + 1);
    setStep("confirming");
    const confirmMsg = `Set ${category}, ${bucket}. Moving to next.`;
    setMessage(confirmMsg);
    speak(confirmMsg).then(() => classifyNext());
  }

  function start() {
    cancelListen();
    window.speechSynthesis.cancel();
    setStep("intro");
    setCurrentIdx(0);

    const count = unmatched.length;
    if (count === 0) {
      setStep("done");
      speak("No unmatched sites found.");
      return;
    }

    const introMsg = `You have ${count} unmatched site${count > 1 ? "s" : ""}. I will read each one out. Just say the category name, for example: IHS passive fault generator. Say "skip" to move on, or "stop" to quit.`;
    setMessage(introMsg);
    speak(introMsg).then(() => classifyNext());
  }

  function stop() {
    cancelListen();
    window.speechSynthesis.cancel();
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
    }
    setStep("done");
  }

  useEffect(() => {
    return () => {
      cancelListen();
      window.speechSynthesis.cancel();
    };
  }, [cancelListen]);

  const isActive = step !== "idle" && step !== "done";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold">Voice Assistant</h3>
            <p className="text-xs text-muted-foreground mt-1">
              {unmatched.length} unmatched
              {isActive && ` · ${currentIdx + 1} of ${unmatched.length}`}
            </p>
          </div>
          {isActive && (
            <button
              onClick={stop}
              className="rounded-lg bg-destructive/15 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/25"
            >
              Stop
            </button>
          )}
        </div>

        {step === "idle" && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              I&apos;ll read each unmatched site out loud. You tell me what category and
              bucket to assign — just speak naturally, like &quot;IHS passive fault generator&quot;
              or &quot;Huawei active BTS fault&quot;.
            </p>
            <button
              onClick={start}
              disabled={unmatched.length === 0}
              className="w-full rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground disabled:opacity-40 hover:bg-primary/90"
            >
              {unmatched.length === 0 ? "No unmatched sites" : `Start — ${unmatched.length} site${unmatched.length > 1 ? "s" : ""}`}
            </button>
          </div>
        )}

        {isActive && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/50 p-4 min-h-[80px]">
              <p className="text-sm">{message}</p>
              {partial && (
                <p className="text-xs text-muted-foreground mt-2 italic">
                  Hearing: &quot;{partial}&quot;
                </p>
              )}
            </div>

            {step === "listening" && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground animate-pulse">
                <span className="inline-block h-2 w-2 rounded-full bg-primary" />
                Listening...
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => { cancelListen(); setCurrentIdx((i) => i + 1); classifyNext(); }}
                disabled={step !== "listening" && step !== "error"}
                className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
              >
                Skip
              </button>
              <button
                onClick={stop}
                className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Stop
              </button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Done. {rows.filter((r) => r["RCA CATEGORY"]).length} of {rows.length} sites classified.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={onClose}
                className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
              >
                Close
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Try saying:</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">IHS passive generator</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">ATC passive theft</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">Huawei active BTS fault</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">skip</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">stop</span>
        </div>
      </div>
    </div>
  );
}
