import { useState, useEffect, useRef, useCallback } from "react";
import { RCA_BUCKETS } from "@/lib/rca/seeds";
import type { ReviewRow } from "@/lib/rca/types";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  step: number;
  setStep: (s: number) => void;
  states: string[];
  setStates: (s: string[]) => void;
  threshold: number;
  setThreshold: (t: number) => void;
  reviewRows: ReviewRow[];
  setReviewRows: (r: ReviewRow[]) => void;
  setVoiceFilter: (f: string) => void;
};

const SpeechRecognition =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

const STEP_NAMES: Record<string, number> = {
  upload: 0, "step one": 0, "step 1": 0,
  configure: 1, "step two": 1, "step 2": 1, settings: 1,
  preview: 2, "step three": 2, "step 3": 2,
  "rca input": 3, "step four": 3, "step 4": 3, classify: 3,
  review: 4, "step five": 4, "step 5": 4,
  export: 5, "step six": 5, "step 6": 5,
};

const KNOWN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue",
  "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu",
  "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi",
  "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo",
  "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara", "FCT",
];

function extractStates(text: string): string[] {
  const lower = text.toLowerCase();
  return KNOWN_STATES.filter((s) => {
    const sl = s.toLowerCase();
    return lower.includes(sl) || lower.includes(sl.replace(" ", ""));
  });
}

function extractNumber(text: string): number | null {
  const m = text.match(/(\d+\.?\d*)/);
  return m ? parseFloat(m[0]) : null;
}

function matchStep(text: string): number | null {
  const lower = text.toLowerCase();
  for (const [name, idx] of Object.entries(STEP_NAMES)) {
    if (lower.includes(name)) return idx;
  }
  if (lower.includes("next") || lower.includes("continue") || lower.includes("proceed"))
    return -1; // special: go forward
  if (lower.includes("back") || lower.includes("previous") || lower.includes("go back"))
    return -2; // special: go backward
  return null;
}

const CATEGORY_VOICE_MAP: [RegExp, string][] = [
  [/ihs passive|i h s passive|ihs fault/, "I H S PASSIVE FAULT"],
  [/atc passive|a t c passive|atc fault|american tower|helios/, "ATC PASSIVE FAULT"],
  [/pat passive|p a t passive|pat fault/, "PAT PASSIVE FAULT"],
  [/airtel passive|airtel fault/, "AIRTEL PASSIVE FAULT"],
  [/huawei active|huawei fault|active fault/, "HUAWEI ACTIVE FAULT"],
  [/other collo|collo|other colo/, "OTHER COLLO FAULT"],
  [/fibre|fiber/, "FIBER"],
  [/other|others/, "OTHERS"],
  [/access/, "ACCESS"],
];

function matchCategory(text: string): string | null {
  const lower = text.toLowerCase();
  for (const [re, val] of CATEGORY_VOICE_MAP) {
    if (re.test(lower)) return val;
  }
  return null;
}

export function VoiceController({
  step, setStep, states, setStates, threshold, setThreshold,
  reviewRows, setReviewRows, setVoiceFilter,
}: Props) {
  const [active, setActive] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [status, setStatus] = useState<"idle" | "listening" | "speaking" | "thinking">("idle");
  const [transcript, setTranscript] = useState("");
  const recognitionRef = useRef<any>(null);

  const speak = useCallback((text: string): Promise<void> => {
    return new Promise((resolve) => {
      window.speechSynthesis.cancel();
      setStatus("speaking");
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.9;
      u.onend = () => { setStatus("listening"); resolve(); };
      window.speechSynthesis.speak(u);
    });
  }, []);

  const processCommand = useCallback(async (text: string) => {
    const lower = text.toLowerCase().trim();
    setTranscript(text);
    setStatus("thinking");

    // Step navigation
    const targetStep = matchStep(lower);
    if (targetStep === -1) {
      if (step < 5) { setStep(step + 1); await speak(`Moving to step ${step + 2}`); }
      else await speak("You are already on the last step.");
      return;
    }
    if (targetStep === -2) {
      if (step > 0) { setStep(step - 1); await speak(`Going back to step ${step}`); }
      else await speak("You are on the first step.");
      return;
    }
    if (targetStep !== null && targetStep !== step) {
      setStep(targetStep);
      const names = Object.keys(STEP_NAMES).find((k) => STEP_NAMES[k] === targetStep);
      await speak(`Going to ${names || `step ${targetStep + 1}`}.`);
      return;
    }

    // States
    const foundStates = extractStates(text);
    if (foundStates.length > 0 && (lower.includes("pick") || lower.includes("select") || lower.includes("choose") || lower.includes("filter") || lower.includes("show"))) {
      setStates(foundStates);
      await speak(`Selected ${foundStates.join(", ")}.`);
      return;
    }
    // States - remove
    if (foundStates.length > 0 && (lower.includes("remove") || lower.includes("deselect") || lower.includes("drop") || lower.includes("clear"))) {
      const remaining = states.filter((s) => !foundStates.includes(s));
      setStates(remaining);
      await speak(`Removed ${foundStates.join(", ")}.`);
      return;
    }

    // Threshold / availability
    const num = extractNumber(text);
    if (num !== null && (lower.includes("availability") || lower.includes("threshold") || lower.includes("avail") || lower.includes("set"))) {
      const clamped = Math.min(Math.max(num, 0), 100);
      setThreshold(clamped);
      await speak(`Availability threshold set to ${clamped} percent.`);
      return;
    }

    // Filter within review table
    if (lower.includes("show") || lower.includes("find") || lower.includes("search") || lower.includes("filter")) {
      const targets = extractStates(text);
      if (targets.length > 0) {
        setVoiceFilter(targets.join(" "));
        await speak(`Filtering by ${targets.join(", ")}.`);
        return;
      }
      // Try site ID pattern
      const siteMatch = text.match(/\b([A-Za-z]{2}\s*\d{3,4})\b/);
      if (siteMatch) {
        setVoiceFilter(siteMatch[1].replace(/\s+/g, ""));
        await speak(`Showing site ${siteMatch[1]}.`);
        return;
      }
      // Show only unmatched
      if (lower.includes("unmatched") || lower.includes("uncategorized") || lower.includes("no category")) {
        setVoiceFilter("");
        const el = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
        if (el) el.checked = true;
        await speak("Showing only unmatched sites.");
        return;
      }
    }

    // Clear filter
    if (lower.includes("clear filter") || lower.includes("show all") || lower.includes("reset filter")) {
      setVoiceFilter("");
      (window as any).__voiceSetOnlyUnmatched?.(false);
      await speak("Filter cleared.");
      return;
    }

    // Only unmatched toggle
    if (lower.includes("only unmatched") || lower.includes("unmatched only")) {
      (window as any).__voiceSetOnlyUnmatched?.(true);
      await speak("Showing only unmatched sites.");
      return;
    }

    // Read unmatched sites aloud
    if (lower.includes("read unmatched") || lower.includes("what's unmatched") || lower.includes("what is unmatched") || lower.includes("tell me the unmatched") || lower.includes("list unmatched") || lower.includes("issues")) {
      const unmatched = reviewRows.filter((r) => !r["RCA CATEGORY"]);
      if (unmatched.length === 0) {
        await speak("All sites are classified. No unmatched sites.");
        return;
      }
      const msg = `You have ${unmatched.length} unmatched sites. ` +
        unmatched.slice(0, 5).map((r) =>
          `Site ${r["Site ID"]}: ${r.DETAILS?.trim() || "no description"}.`
        ).join(" ") +
        (unmatched.length > 5 ? ` And ${unmatched.length - 5} more.` : "");
      await speak(msg);
      return;
    }

    // Classification (on review step)
    if (step === 4) {
      const siteMatch = text.match(/\b([A-Za-z]{2}\s*\d{3,4})\b/);
      const category = matchCategory(text);
      if (siteMatch && category) {
        const sid = siteMatch[1].replace(/\s+/g, "").toUpperCase();
        const bucket = pickBucket(text, category);
        const next = reviewRows.map((r) => {
          if (String(r["Site ID"]).toUpperCase().trim() === sid) {
            return { ...r, "RCA CATEGORY": category, "RCA BUCKET": bucket, "High Level Bucket": "", _source: "voice", _confidence: 0.95 } as ReviewRow;
          }
          return r;
        });
        setReviewRows(next);
        await speak(`Set site ${sid} to ${category}, ${bucket}.`);
        return;
      }
      // Bulk classify unmatched
      if ((lower.includes("classify all") || lower.includes("auto correct all")) && category) {
        const bucket = pickBucket(text, category);
        const next = reviewRows.map((r) => {
          if (!r["RCA CATEGORY"]) {
            return { ...r, "RCA CATEGORY": category, "RCA BUCKET": bucket, "High Level Bucket": "", _source: "voice", _confidence: 0.7 } as ReviewRow;
          }
          return r;
        });
        const classified = next.filter((r) => r["RCA CATEGORY"]).length - reviewRows.filter((r) => r["RCA CATEGORY"]).length;
        setReviewRows(next);
        await speak(`Classified ${classified} unmatched sites as ${category}.`);
        return;
      }
    }

    // Summary / status (works on any step)
    if (lower.includes("how many") || lower.includes("summary") || lower.includes("count") || lower.includes("status") || lower.includes("where did i leave") || lower.includes("my progress") || lower.includes("how far")) {
      const total = reviewRows.length;
      const matched = reviewRows.filter((r) => r["RCA CATEGORY"]).length;
      const unmatched = total - matched;
      const stepNames = ["Upload", "Configure", "Preview", "RCA Input", "Review", "Export"];
      const stepMsg = `You are on step ${step + 1}: ${stepNames[step]}.`;
      if (total > 0) {
        await speak(`${stepMsg} You have ${total} total sites. ${matched} classified, ${unmatched} unmatched.`);
      } else {
        await speak(`${stepMsg} No sites loaded yet.`);
      }
      return;
    }

    // Supabase count
    if (lower.includes("supabase") || lower.includes("database") || lower.includes("stored") || lower.includes("saved")) {
      try {
        const { count } = await supabase.from("rca_learned_mappings").select("*", { count: "exact", head: true });
        await speak(`There are ${count ?? 0} learned mappings stored in the database.`);
      } catch {
        await speak("I could not reach the database. Check your connection.");
      }
      return;
    }

    // General commands
    if (lower.includes("hello") || lower.includes("hi ") || lower.includes("hey")) {
      await speak("Hello! I am your RCA assistant. I can navigate steps, pick states, set thresholds, filter and classify sites, read out unmatched sites, and check the database. Try saying: pick Anambra and Lagos, or set availability to 95.");
      return;
    }
    if (lower.includes("stop listening") || lower.includes("go silent") || lower.includes("shut up")) {
      setActive(false);
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
      window.speechSynthesis.cancel();
      return;
    }
    if (lower.includes("start listening") || lower.includes("wake up") || lower.includes("come back")) {
      setActive(true);
      await speak("Listening again.");
      return;
    }
    if (lower.includes("help") || lower.includes("what can you") || lower.includes("commands")) {
      await speak("I can navigate steps, pick or remove states, set availability threshold, filter the review table, classify sites by voice, read unmatched sites out loud, give status summaries, and check the database. Just speak naturally.");
      return;
    }

    await speak(`I heard: "${text}". I didn't understand that. Say "help" for commands.`);
  }, [step, setStep, states, setStates, threshold, setThreshold, reviewRows, setReviewRows, setVoiceFilter, speak]);

  const restartCountRef = useRef(0);
  const startListening = useCallback(() => {
    if (!SpeechRecognition || !activeRef.current) return;
    const rec = new SpeechRecognition();
    recognitionRef.current = rec;
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;

    let finalTranscript = "";

    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          finalTranscript = e.results[i][0].transcript.trim();
          setTranscript(finalTranscript);
          setStatus("thinking");
          rec.stop();
          processCommand(finalTranscript);
          return;
        }
      }
    };

    rec.onend = () => {
      if (activeRef.current) {
        restartCountRef.current = 0;
        startListening();
      }
    };

    rec.onerror = () => {
      if (activeRef.current && restartCountRef.current < 5) {
        restartCountRef.current++;
        setTimeout(startListening, 1000);
      } else if (activeRef.current) {
        console.warn("[Voice] Max restarts reached, stopping voice controller");
        setActive(false);
      }
    };

    setStatus("listening");
    rec.start();
  }, [processCommand]);

  // Auto-start on mount
  useEffect(() => {
    if (!SpeechRecognition) return;
    setActive(true);
    const init = async () => {
      await speak("Welcome to the RCA Report Builder. I am your voice assistant. Say help to see what I can do.");
      startListening();
    };
    const timer = setTimeout(init, 500);
    return () => { clearTimeout(timer); window.speechSynthesis.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startListening]);

  // Restart listening when active changes
  useEffect(() => {
    if (activeRef.current && !recognitionRef.current) startListening();
    if (!activeRef.current && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
  }, [active, startListening]);

  if (!SpeechRecognition) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-start gap-2">
      <button
        onClick={() => {
          const next = !active;
          setActive(next);
          if (!next) {
            try { recognitionRef.current?.stop(); } catch {}
            recognitionRef.current = null;
            window.speechSynthesis.cancel();
          }
        }}
        className={`flex items-center gap-2 rounded-full px-3 sm:px-4 py-2 text-[10px] sm:text-xs font-semibold shadow-xl backdrop-blur transition ${
          active
            ? "bg-primary text-primary-foreground"
            : "bg-card/80 text-muted-foreground border border-border"
        }`}
      >
        <span
          className={`inline-block h-2 w-2 rounded-full shrink-0 ${
            status === "listening" ? "bg-success animate-pulse" :
            status === "speaking" ? "bg-primary" :
            status === "thinking" ? "bg-warning" : "bg-muted"
          }`}
        />
        {active ? (status === "listening" ? "Listening..." : status === "speaking" ? "Speaking..." : status === "thinking" ? "Thinking..." : "Voice active") : "Voice off"}
      </button>
      {transcript && active && (
        <div className="absolute bottom-full right-0 mb-2 max-w-[160px] sm:max-w-xs rounded-xl border border-border bg-card/95 px-3 py-2 text-xs text-muted-foreground shadow-xl backdrop-blur whitespace-nowrap overflow-hidden text-ellipsis">
          &quot;{transcript}&quot;
        </div>
      )}
    </div>
  );
}

function pickBucket(text: string, category: string): string {
  const buckets = RCA_BUCKETS[category] ?? [];
  if (!buckets.length) return "OTHERS";
  const lower = text.toLowerCase();
  const kw: [RegExp, string][] = [
    [/generator|dg |d\.g|kickstart|fail to start|ageing/, "GENERATOR"],
    [/rectifier|dc power|dcdb|rect/, "DC POWER"],
    [/amf|sync|hybrid|synchronization|synch/, "AMF PANEL"],
    [/theft|stolen|vandal/, "THEFT"],
    [/planned|project|ppm|preventive|maintenance/, "PLANNED/PROJECT WORK"],
    [/access|locked|no access/, "ACCESS"],
    [/bts|rru|bbu|dcdu|sfp|vswr|cell outage/, "BTS FAULT"],
    [/microwave|mw|transmission|link|ipran|idu|odu|rtn/, "MICROWAVE"],
    [/spare/, "SPARES"],
    [/fuel/, "FUEL OUTAGE"],
  ];
  for (const [re, suffix] of kw) {
    if (re.test(lower)) {
      const prefix = category.split(" ")[0];
      const candidate = `${prefix}_${suffix}`;
      if (buckets.includes(candidate)) return candidate;
      const direct = buckets.find((b) => b.endsWith(suffix) || b === suffix);
      if (direct) return direct;
    }
  }
  return buckets[0];
}
