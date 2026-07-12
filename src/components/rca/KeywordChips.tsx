import { memo } from "react";
import { cn } from "@/lib/utils";

type ChipDef = {
  label: string;
  keywords: string[];
  category: string;
  bucket: string;
};

const CHIPS: ChipDef[] = [
  { label: "DG fail to start", keywords: ["dg", "generator", "fail to start", "kickstarter"], category: "I H S PASSIVE FAULT", bucket: "I H S_GENERATOR" },
  { label: "DG emergency stop", keywords: ["emergency stop", "under frequency"], category: "I H S PASSIVE FAULT", bucket: "I H S_GENERATOR" },
  { label: "DG PPM", keywords: ["ppm", "dg ppm", "preventive", "maintenance"], category: "I H S PASSIVE FAULT", bucket: "I H S_PLANNED/PROJECT WORK" },
  { label: "Hybrid sync", keywords: ["hybrid", "sync", "synchronization"], category: "I H S PASSIVE FAULT", bucket: "I H S_AMF PANEL" },
  { label: "Rectifier/battery", keywords: ["rectifier", "battery", "bub", "csu"], category: "I H S PASSIVE FAULT", bucket: "I H S_DC POWER" },
  { label: "Theft", keywords: ["theft", "vandalism", "stolen", "burglary"], category: "I H S PASSIVE FAULT", bucket: "I H S_THEFT" },
  { label: "MW link degradation", keywords: ["mw", "link degradation", "rsl", "microwave", "idu"], category: "HUAWEI ACTIVE FAULT", bucket: "MICROWAVE" },
  { label: "Cell/sector fault", keywords: ["cell", "sector", "vswr", "ret", "alarm"], category: "HUAWEI ACTIVE FAULT", bucket: "BTS FAULT" },
  { label: "BBU/RRU fault", keywords: ["rru", "bbu", "dcdu", "sfp"], category: "HUAWEI ACTIVE FAULT", bucket: "BTS FAULT" },
  { label: "Fiber cut", keywords: ["fiber", "fibre", "cut fiber", "ipran"], category: "FIBER", bucket: "FIBER" },
  { label: "Power outage", keywords: ["power outage", "grid failure", "power failure"], category: "I H S PASSIVE FAULT", bucket: "I H S_GENERATOR" },
  { label: "Access", keywords: ["access", "gate", "fence"], category: "ACCESS", bucket: "ACCESS" },
  { label: "ATC Gen", keywords: ["dg", "generator"], category: "ATC PASSIVE FAULT", bucket: "ATC_GENERATOR" },
  { label: "ATC Hybrid", keywords: ["hybrid", "sync"], category: "ATC PASSIVE FAULT", bucket: "ATC_AMF PANEL" },
  { label: "ATC Theft", keywords: ["theft", "vandalism"], category: "ATC PASSIVE FAULT", bucket: "ATC_THEFT" },
  { label: "ATC Power", keywords: ["power outage", "grid"], category: "ATC PASSIVE FAULT", bucket: "ATC_GENERATOR" },
];

type Props = {
  detailsText?: string;
  onApply: (category: string, bucket: string) => void;
};

export const KeywordChips = memo(function KeywordChips({ detailsText, onApply }: Props) {
  const lower = (detailsText ?? "").toLowerCase();
  const matched = lower
    ? CHIPS.filter((c) => c.keywords.some((kw) => lower.includes(kw)))
    : [];

  if (matched.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {matched.map((c) => (
        <button
          key={`${c.category}|${c.bucket}`}
          onClick={() => onApply(c.category, c.bucket)}
          className={cn(
            "rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-colors",
            "border border-primary/30 bg-primary/5 text-primary hover:bg-primary/15",
          )}
          title={c.keywords.join(", ")}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
});
