// partnerClassify.ts
// Partner-first classification engine — STRICT VERSION
//
// Rule order:
//   1. FIBER check first  — any fiber/fibre signal → FIBER / FIBER (full stop)
//   2. ACTIVE check second — microwave/BTS signals → HUAWEI ACTIVE FAULT
//   3. Partner LOCKS the category family (IHS → only IHS buckets, ATC → only ATC, etc.)
//   4. Description picks the bucket within that locked category
//   5. If no partner known → return null (caller sends to Gemini)

import { highLevel, type ClassifyResult } from "./seeds";

// ─────────────────────────────────────────────────────────────────────────────
// 1. FIBER — absolute override, checked before everything else
// ─────────────────────────────────────────────────────────────────────────────
const FIBER_SIGNALS = [
  "fiber failure", "fibre failure",
  "affected by fiber", "impacted by fiber",
  "suspected fiber", "impacted by fibre",
  "fiber cut", "fibre cut",
  "fiber link", "fibre link",
  "fiber break", "fibre break",
  "ipran fibre", "ipran fiber",
  "fiber", "fibre",
];

// ─────────────────────────────────────────────────────────────────────────────
// 2a. ACCESS SIGNALS — override partner category (after active, before partner lock)
// ─────────────────────────────────────────────────────────────────────────────
const ACCESS_SIGNALS = [
  "no access to site", "no access to landlord", "restricted access",
  "access restriction", "access denied", "gate keeper",
  "gate keeper issue", "community disturbance", "community blockage",
  "landlord issue", "landlord restriction", "landlord problem",
  "landlord access", "security threat", "security issue",
  "impassable road", "road blocked", "road access blocked",
  "locked site", "locked gate", "site locked", "gate locked",
  "no access", "landlord", "community",
];

// ─────────────────────────────────────────────────────────────────────────────
// 2b. ACTIVE SIGNALS — override partner category but NOT fiber or access
// ─────────────────────────────────────────────────────────────────────────────
const MICROWAVE_SIGNALS = [
  "input loss", "link degradation", "link congestion", "mw link", "mw congestion",
  "microwave", "transmission", "lan cable", "rtn", "idu", "frozen idu",
  "frozen bts", "ip config", "bss", "ipran", "bb link", "heavy rain",
  "rainfall", "rain storm", "bad weather", "link failure", "link down",
  "suspected link", "degraded link", "sdh", "tx fluctuation", "vlan mismatch",
  "eth_los", "ethernet los", "faulty odu", "link miss alignment", "frozen ism8",
  "cell config issue", "locked sector", "auto restored",
];

// ─────────────────────────────────────────────────────────────────────────────
// 2c. SPARES / MATERIAL-REQUEST — anything mentioning MR/MRF/material request
//     forces HUAWEI ACTIVE FAULT / SPARES regardless of partner.
//     Checked BEFORE BTS / MW so "mr raised" takes priority over equipment
//     keywords in the same description.
// ─────────────────────────────────────────────────────────────────────────────
const SPARES_SIGNALS = [
  "mr raised", "mr raised.", "mr raised,",
  "mrf raised", "material request", "material request raised",
  "request raised", "spare request", "spares request",
  "local sourcing", "awaiting spare", "awaiting spares",
  "spare not available", "spares not available",
  "mr in progress", "mrf in progress",
];

const BTS_SIGNALS = [
  "rru", "bbu", "dcdu", "sfp", "cell outage",
  "burnt rru", "burnt dcdu", "burnt dcdb", "burnt bts",
  "burnt fuse", "blown fuse", "blown dcdu",
  "csu alarm", "dcdu alarm", "vswr alarm", "bts fault",
  "faulty umpt", "frozen umpt", "faulty ubbp", "faulty mrfu", "degraded mrfu",
  "faulty sfp", "frozen dcdu", "power cable connector",
  "burnt cable", "burnt connector", "burnt load cable", "burnt bts power",
  "degraded ism8", "faulty ism8",
];

function matchesAny(description: string, signals: string[]): string | null {
  const d = description.toLowerCase();
  const sorted = [...signals].sort((a, b) => b.length - a.length);
  for (const sig of sorted) {
    if (d.includes(sig)) return sig;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Partner → Category lock
// ─────────────────────────────────────────────────────────────────────────────
const PARTNER_CATEGORY: Record<string, string> = {
  "I H S": "I H S PASSIVE FAULT",
  "IHS": "I H S PASSIVE FAULT",
  "IHS MANAGED": "I H S PASSIVE FAULT",
  "IHS HUAWEI": "I H S PASSIVE FAULT",
  "IHS HUAWEI MANAGED": "I H S PASSIVE FAULT",
  "SWAP": "I H S PASSIVE FAULT",

  "ATC": "ATC PASSIVE FAULT",
  "ATC MANAGED": "ATC PASSIVE FAULT",
  "HELIOS": "ATC PASSIVE FAULT",
  "AMERICAN TOWER": "ATC PASSIVE FAULT",

  "PAT": "PAT PASSIVE FAULT",
  "PAT MANAGED": "PAT PASSIVE FAULT",

  "ATL": "OTHER COLLO FAULT",
  "EASTCASTLE": "OTHER COLLO FAULT",
  "EAST CASTLE": "OTHER COLLO FAULT",
  "AMPLITUDE": "OTHER COLLO FAULT",
  "MOYTEL": "OTHER COLLO FAULT",
  "CTL": "OTHER COLLO FAULT",
  "COLO PLUS": "OTHER COLLO FAULT",
  "COLOPLUS": "OTHER COLLO FAULT",
  "LL POWERED": "OTHER COLLO FAULT",
  "LLPOWERED": "OTHER COLLO FAULT",
  "EXTENDED NETWORK": "OTHER COLLO FAULT",
  "EXTENDEDNETWORK": "OTHER COLLO FAULT",
  "SPEEDY": "OTHER COLLO FAULT",
  "INFRACO": "OTHER COLLO FAULT",
  "TYLLIUM": "OTHER COLLO FAULT",

  "IPT": "AIRTEL PASSIVE FAULT",
  "AIRTEL": "AIRTEL PASSIVE FAULT",
  "AIRTEL MANAGED": "AIRTEL PASSIVE FAULT",

  "HUAWEI": "HUAWEI ACTIVE FAULT",
  "HUAWEI MANAGED": "HUAWEI ACTIVE FAULT",
  "HUAWEI CELL": "HUAWEI ACTIVE FAULT",
  "ZTE": "HUAWEI ACTIVE FAULT",
  "NOKIA": "HUAWEI ACTIVE FAULT",
  "ERICSSON": "HUAWEI ACTIVE FAULT",
};

// ─────────────────────────────────────────────────────────────────────────────
// 4. Bucket rules per locked category
// ─────────────────────────────────────────────────────────────────────────────
type BucketRule = { keywords: string[]; bucket: string };

const IHS_BUCKET_RULES: BucketRule[] = [
  { keywords: ["weak dg"],                   bucket: "I H S_AGEING DG" },
  { keywords: ["ageing dg"],                 bucket: "I H S_AGEING DG" },
  { keywords: ["old dg"],                    bucket: "I H S_AGEING DG" },
  { keywords: ["theft"],                     bucket: "I H S_THEFT" },
  { keywords: ["stolen"],                    bucket: "I H S_THEFT" },
  { keywords: ["vandal"],                    bucket: "I H S_THEFT" },
  { keywords: ["no access"],                 bucket: "I H S_ACCESS" },
  { keywords: ["locked site"],               bucket: "I H S_ACCESS" },
  { keywords: ["rectifier module"],          bucket: "I H S_DC POWER" },
  { keywords: ["rectifier load"],            bucket: "I H S_DC POWER" },
  { keywords: ["rectifier lvd"],             bucket: "I H S_DC POWER" },
  { keywords: ["dc power"],                  bucket: "I H S_DC POWER" },
  { keywords: ["planned maintenance"],       bucket: "I H S_PLANNED/PROJECT WORK" },
  { keywords: ["project work"],              bucket: "I H S_PLANNED/PROJECT WORK" },
  { keywords: ["planned preventive"],        bucket: "I H S_PLANNED/PROJECT WORK" },
  { keywords: ["ppm"],                       bucket: "I H S_PLANNED/PROJECT WORK" },
  { keywords: ["dg pm"],                     bucket: "I H S_PLANNED/PROJECT WORK" },
  { keywords: ["hybrid sync"],               bucket: "I H S_AMF PANEL" },
  { keywords: ["hybrid synch"],              bucket: "I H S_AMF PANEL" },
  { keywords: ["hybrid synchronization"],    bucket: "I H S_AMF PANEL" },
  { keywords: ["sync delay"],                bucket: "I H S_AMF PANEL" },
  { keywords: ["synch delay"],               bucket: "I H S_AMF PANEL" },
  { keywords: ["sync failure"],              bucket: "I H S_AMF PANEL" },
  { keywords: ["synch failure"],             bucket: "I H S_AMF PANEL" },
  { keywords: ["synchronization failure"],   bucket: "I H S_AMF PANEL" },
  { keywords: ["synchronization delay"],     bucket: "I H S_AMF PANEL" },
  { keywords: ["hybrid delay"],              bucket: "I H S_AMF PANEL" },
  { keywords: ["hybird delay"],              bucket: "I H S_AMF PANEL" },
  { keywords: ["amf"],                       bucket: "I H S_AMF PANEL" },
  { keywords: ["bub"],                       bucket: "I H S_AMF PANEL" },
  { keywords: ["charging alternator"],       bucket: "I H S_AMF PANEL" },
  { keywords: ["insufficient rectifier"],    bucket: "I H S_AMF PANEL" },
  { keywords: ["fail to start"],             bucket: "I H S_GENERATOR" },
  { keywords: ["failed to start"],           bucket: "I H S_GENERATOR" },
  { keywords: ["start fail"],                bucket: "I H S_GENERATOR" },
  { keywords: ["kickstarter"],               bucket: "I H S_GENERATOR" },
  { keywords: ["dg battery"],                bucket: "I H S_GENERATOR" },
  { keywords: ["flat battery"],              bucket: "I H S_GENERATOR" },
  { keywords: ["crank battery"],             bucket: "I H S_GENERATOR" },
  { keywords: ["dg frequency"],              bucket: "I H S_GENERATOR" },
  { keywords: ["low frequency"],             bucket: "I H S_GENERATOR" },
  { keywords: ["high frequency"],            bucket: "I H S_GENERATOR" },
  { keywords: ["under frequency"],           bucket: "I H S_GENERATOR" },
  { keywords: ["emergency stop"],            bucket: "I H S_GENERATOR" },
  { keywords: ["high temperature"],          bucket: "I H S_GENERATOR" },
  { keywords: ["coolant"],                   bucket: "I H S_GENERATOR" },
  { keywords: ["radiator"],                  bucket: "I H S_GENERATOR" },
  { keywords: ["injector pump"],             bucket: "I H S_GENERATOR" },
  { keywords: ["injector"],                  bucket: "I H S_GENERATOR" },
  { keywords: ["fuel line"],                 bucket: "I H S_GENERATOR" },
  { keywords: ["blocked fuel"],              bucket: "I H S_GENERATOR" },
  { keywords: ["diesel line"],               bucket: "I H S_GENERATOR" },
  { keywords: ["low diesel"],                bucket: "I H S_GENERATOR" },
  { keywords: ["water level"],               bucket: "I H S_GENERATOR" },
  { keywords: ["water topped"],              bucket: "I H S_GENERATOR" },
  { keywords: ["oil pressure"],              bucket: "I H S_GENERATOR" },
  { keywords: ["oil was topped"],            bucket: "I H S_GENERATOR" },
  { keywords: ["csu"],                       bucket: "I H S_GENERATOR" },
  { keywords: ["avr"],                       bucket: "I H S_GENERATOR" },
  { keywords: ["ats contactor"],             bucket: "I H S_GENERATOR" },
  { keywords: ["load breaker"],              bucket: "I H S_GENERATOR" },
  { keywords: ["lift pump"],                 bucket: "I H S_GENERATOR" },
  { keywords: ["airlock"],                   bucket: "I H S_GENERATOR" },
  { keywords: ["water ingress"],             bucket: "I H S_GENERATOR" },
  { keywords: ["power outage"],              bucket: "I H S_GENERATOR" },
  { keywords: ["dg"],                        bucket: "I H S_GENERATOR" },
  { keywords: ["generator"],                 bucket: "I H S_GENERATOR" },
  { keywords: ["spot check"],                bucket: "I H S_GENERATOR" },
];

const ATC_BUCKET_RULES: BucketRule[] = [
  { keywords: ["weak dg"],                        bucket: "ATC_AGEING DG" },
  { keywords: ["ageing dg"],                      bucket: "ATC_AGEING DG" },
  { keywords: ["theft"],                          bucket: "ATC_THEFT" },
  { keywords: ["stolen"],                         bucket: "ATC_THEFT" },
  { keywords: ["site vandalism"],                 bucket: "ATC_THEFT" },
  { keywords: ["diesel theft"],                   bucket: "ATC_THEFT" },
  { keywords: ["locked site"],                    bucket: "ATC_ACCESS" },
  { keywords: ["no access"],                      bucket: "ATC_ACCESS" },
  { keywords: ["landlord access"],                bucket: "ATC_ACCESS" },
  { keywords: ["diesel outage"],                  bucket: "ATC_FUEL OUTAGE" },
  { keywords: ["fuel outage"],                    bucket: "ATC_FUEL OUTAGE" },
  { keywords: ["rectifier module"],               bucket: "ATC_DC POWER" },
  { keywords: ["rectifier csu"],                  bucket: "ATC_DC POWER" },
  { keywords: ["rectifier orion"],                bucket: "ATC_DC POWER" },
  { keywords: ["insufficient rectifier"],         bucket: "ATC_DC POWER" },
  { keywords: ["dc power"],                       bucket: "ATC_DC POWER" },
  { keywords: ["planned maintenance"],            bucket: "ATC_PLANNED/PROJECT WORK" },
  { keywords: ["project work"],                   bucket: "ATC_PLANNED/PROJECT WORK" },
  { keywords: ["hybrid sync"],                    bucket: "ATC_AMF PANEL" },
  { keywords: ["hybrid synch"],                   bucket: "ATC_AMF PANEL" },
  { keywords: ["hybrid synchronization"],         bucket: "ATC_AMF PANEL" },
  { keywords: ["grid synchronization"],           bucket: "ATC_AMF PANEL" },
  { keywords: ["power synchronization"],          bucket: "ATC_AMF PANEL" },
  { keywords: ["sync delay"],                     bucket: "ATC_AMF PANEL" },
  { keywords: ["sync failure"],                   bucket: "ATC_AMF PANEL" },
  { keywords: ["synch failure"],                  bucket: "ATC_AMF PANEL" },
  { keywords: ["synchronization failure"],        bucket: "ATC_AMF PANEL" },
  { keywords: ["synchronization delay"],          bucket: "ATC_AMF PANEL" },
  { keywords: ["amf"],                            bucket: "ATC_AMF PANEL" },
  { keywords: ["charging alternator"],            bucket: "ATC_AMF PANEL" },
  { keywords: ["ats contactor"],                  bucket: "ATC_AMF PANEL" },
  { keywords: ["lib battery"],                    bucket: "ATC_GENERATOR" },
  { keywords: ["lib alarm"],                      bucket: "ATC_GENERATOR" },
  { keywords: ["fail to start"],                  bucket: "ATC_GENERATOR" },
  { keywords: ["failed to start"],                bucket: "ATC_GENERATOR" },
  { keywords: ["kickstarter"],                    bucket: "ATC_GENERATOR" },
  { keywords: ["oil pressure"],                   bucket: "ATC_GENERATOR" },
  { keywords: ["water level"],                    bucket: "ATC_GENERATOR" },
  { keywords: ["radiator"],                       bucket: "ATC_GENERATOR" },
  { keywords: ["coolant"],                        bucket: "ATC_GENERATOR" },
  { keywords: ["high temperature"],               bucket: "ATC_GENERATOR" },
  { keywords: ["fuel line"],                      bucket: "ATC_GENERATOR" },
  { keywords: ["injector"],                       bucket: "ATC_GENERATOR" },
  { keywords: ["load breaker"],                   bucket: "ATC_GENERATOR" },
  { keywords: ["dg battery"],                     bucket: "ATC_GENERATOR" },
  { keywords: ["flat dg battery"],                bucket: "ATC_GENERATOR" },
  { keywords: ["drained dg battery"],             bucket: "ATC_GENERATOR" },
  { keywords: ["avr"],                            bucket: "ATC_GENERATOR" },
  { keywords: ["gasket"],                         bucket: "ATC_GENERATOR" },
  { keywords: ["burnt ac"],                       bucket: "ATC_GENERATOR" },
  { keywords: ["burnt load cable"],               bucket: "ATC_GENERATOR" },
  { keywords: ["airlock"],                        bucket: "ATC_GENERATOR" },
  { keywords: ["water ingress"],                  bucket: "ATC_GENERATOR" },
  { keywords: ["low frequency"],                  bucket: "ATC_GENERATOR" },
  { keywords: ["under voltage"],                  bucket: "ATC_GENERATOR" },
  { keywords: ["voltage fluctuation"],            bucket: "ATC_GENERATOR" },
  { keywords: ["zero bub"],                       bucket: "ATC_GENERATOR" },
  { keywords: ["power outage"],                   bucket: "ATC_GENERATOR" },
  { keywords: ["ppm"],                            bucket: "ATC_GENERATOR" },
  { keywords: ["spot check"],                     bucket: "ATC_GENERATOR" },
  { keywords: ["dg"],                             bucket: "ATC_GENERATOR" },
  { keywords: ["generator"],                      bucket: "ATC_GENERATOR" },
];

const PAT_BUCKET_RULES: BucketRule[] = [
  { keywords: ["weak dg"],                   bucket: "PAT_AGEING DG" },
  { keywords: ["ageing dg"],                 bucket: "PAT_AGEING DG" },
  { keywords: ["theft"],                     bucket: "PAT_THEFT" },
  { keywords: ["rectifier"],                 bucket: "PAT_DC POWER" },
  { keywords: ["diesel outage"],             bucket: "PAT_FUEL OUTAGE" },
  { keywords: ["ppm"],                       bucket: "PAT_PLANNED PASSIVE MAINTENANCE" },
  { keywords: ["pm"],                       bucket: "PAT_PLANNED PASSIVE MAINTENANCE" },
  { keywords: ["planned maintenance"],       bucket: "PAT_PLANNED PASSIVE MAINTENANCE" },
  { keywords: ["project work"],              bucket: "PAT_PLANNED/PROJECT WORK" },
  { keywords: ["hybrid sync"],               bucket: "PAT_AMF PANEL" },
  { keywords: ["hybrid synchronization"],    bucket: "PAT_AMF PANEL" },
  { keywords: ["sync failure"],              bucket: "PAT_AMF PANEL" },
  { keywords: ["synchronization failure"],   bucket: "PAT_AMF PANEL" },
  { keywords: ["amf"],                       bucket: "PAT_AMF PANEL" },
  { keywords: ["fail to start"],             bucket: "PAT_GENERATOR" },
  { keywords: ["failed to start"],           bucket: "PAT_GENERATOR" },
  { keywords: ["injector pump"],             bucket: "PAT_GENERATOR" },
  { keywords: ["injector"],                  bucket: "PAT_GENERATOR" },
  { keywords: ["pushrods"],                  bucket: "PAT_GENERATOR" },
  { keywords: ["high temperature"],          bucket: "PAT_GENERATOR" },
  { keywords: ["oil pressure"],              bucket: "PAT_GENERATOR" },
  { keywords: ["water level"],               bucket: "PAT_GENERATOR" },
  { keywords: ["radiator"],                  bucket: "PAT_GENERATOR" },
  { keywords: ["load breaker"],              bucket: "PAT_GENERATOR" },
  { keywords: ["power outage"],              bucket: "PAT_GENERATOR" },
  { keywords: ["dg"],                        bucket: "PAT_GENERATOR" },
  { keywords: ["generator"],                 bucket: "PAT_GENERATOR" },
  { keywords: ["spot check"],                bucket: "PAT_GENERATOR" },
];

const HUAWEI_BUCKET_RULES: BucketRule[] = [
  { keywords: ["mr raised"],                 bucket: "SPARES" },
  { keywords: ["mrf raised"],                bucket: "SPARES" },
  { keywords: ["material request"],          bucket: "SPARES" },
  { keywords: ["request raised"],            bucket: "SPARES" },
  { keywords: ["project activity"],          bucket: "HUAWEI_PLANNED/PROJECT WORK" },
  { keywords: ["project team"],              bucket: "HUAWEI_PLANNED/PROJECT WORK" },
  { keywords: ["expansion"],                 bucket: "HUAWEI_PLANNED/PROJECT WORK" },
  { keywords: ["rru"],                       bucket: "BTS FAULT" },
  { keywords: ["bbu"],                       bucket: "BTS FAULT" },
  { keywords: ["dcdu"],                      bucket: "BTS FAULT" },
  { keywords: ["sfp"],                       bucket: "BTS FAULT" },
  { keywords: ["cell outage"],               bucket: "BTS FAULT" },
  { keywords: ["bts fault"],                 bucket: "BTS FAULT" },
  { keywords: ["vswr alarm"],                bucket: "BTS FAULT" },
  { keywords: ["umpt"],                      bucket: "BTS FAULT" },
  { keywords: ["ubbp"],                      bucket: "BTS FAULT" },
  { keywords: ["mrfu"],                      bucket: "BTS FAULT" },
  { keywords: ["burnt rru"],                 bucket: "BTS FAULT" },
  { keywords: ["burnt dcdu"],                bucket: "BTS FAULT" },
  { keywords: ["burnt fuse"],                bucket: "BTS FAULT" },
  { keywords: ["blown fuse"],                bucket: "BTS FAULT" },
  { keywords: ["degraded ism8"],             bucket: "BTS FAULT" },
  { keywords: ["faulty ism8"],               bucket: "BTS FAULT" },
  { keywords: ["frozen dcdu"],               bucket: "BTS FAULT" },
  { keywords: ["input loss"],                bucket: "MICROWAVE" },
  { keywords: ["link degradation"],          bucket: "MICROWAVE" },
  { keywords: ["link congestion"],           bucket: "MICROWAVE" },
  { keywords: ["mw link"],                   bucket: "MICROWAVE" },
  { keywords: ["microwave"],                 bucket: "MICROWAVE" },
  { keywords: ["lan cable"],                 bucket: "MICROWAVE" },
  { keywords: ["rtn"],                       bucket: "MICROWAVE" },
  { keywords: ["idu"],                       bucket: "MICROWAVE" },
  { keywords: ["frozen idu"],                bucket: "MICROWAVE" },
  { keywords: ["ip config"],                 bucket: "MICROWAVE" },
  { keywords: ["bss"],                       bucket: "MICROWAVE" },
  { keywords: ["heavy rain"],                bucket: "MICROWAVE" },
  { keywords: ["tx fluctuation"],            bucket: "MICROWAVE" },
  { keywords: ["vlan mismatch"],             bucket: "MICROWAVE" },
  { keywords: ["eth_los"],                   bucket: "MICROWAVE" },
  { keywords: ["cell config"],               bucket: "MICROWAVE" },
  { keywords: ["locked sector"],             bucket: "MICROWAVE" },
];

const OTHER_COLLO_BUCKET_RULES: BucketRule[] = [
  { keywords: ["diesel outage"],             bucket: "OTHER COLLO" },
  { keywords: ["no diesel"],                 bucket: "OTHER COLLO" },
  { keywords: ["low fuel"],                  bucket: "OTHER COLLO" },
  { keywords: ["drained bub"],               bucket: "OTHER COLLO" },
  { keywords: ["power outage"],              bucket: "OTHER COLLO" },
  { keywords: ["dg"],                        bucket: "OTHER COLLO" },
  { keywords: ["generator"],                 bucket: "OTHER COLLO" },
];

const AIRTEL_BUCKET_RULES: BucketRule[] = [
  { keywords: ["planned"],                   bucket: "AIRTEL_PLANNED/PROJECT WORK" },
  { keywords: ["ppm"],                       bucket: "AIRTEL_PLANNED/PROJECT WORK" },
  { keywords: ["pm"],                       bucket: "AIRTEL_PLANNED/PROJECT WORK" },
  { keywords: ["ats contactor"],             bucket: "AIRTEL_GENERATOR" },
  { keywords: ["fail to start"],             bucket: "AIRTEL_GENERATOR" },
  { keywords: ["radiator"],                  bucket: "AIRTEL_GENERATOR" },
  { keywords: ["injector"],                  bucket: "AIRTEL_GENERATOR" },
  { keywords: ["generator"],                 bucket: "AIRTEL_GENERATOR" },
  { keywords: ["dg"],                        bucket: "AIRTEL_GENERATOR" },
  { keywords: ["power"],                     bucket: "AIRTEL_GENERATOR" },
];

const ACCESS_BUCKET_RULES: BucketRule[] = [
  { keywords: ["no access"],                 bucket: "ACCESS" },
  { keywords: ["locked"],                     bucket: "ACCESS" },
  { keywords: ["landlord"],                   bucket: "ACCESS" },
  { keywords: ["community"],                  bucket: "ACCESS" },
  { keywords: ["gate keeper"],               bucket: "ACCESS" },
  { keywords: ["gate"],                       bucket: "ACCESS" },
  { keywords: ["security threat"],            bucket: "ACCESS" },
  { keywords: ["security"],                   bucket: "ACCESS" },
  { keywords: ["road blocked"],               bucket: "ACCESS" },
  { keywords: ["road access"],                bucket: "ACCESS" },
  { keywords: ["impassable"],                 bucket: "ACCESS" },
  { keywords: ["restricted access"],          bucket: "ACCESS" },
  { keywords: ["access denied"],              bucket: "ACCESS" },
  { keywords: ["access restriction"],         bucket: "ACCESS" },
];

const DEFAULT_BUCKET: Record<string, string> = {
  "ACCESS":               "ACCESS",
  "I H S PASSIVE FAULT":  "I H S_GENERATOR",
  "ATC PASSIVE FAULT":    "ATC_GENERATOR",
  "PAT PASSIVE FAULT":    "PAT_GENERATOR",
  "HUAWEI ACTIVE FAULT":  "MICROWAVE",
  "OTHER COLLO FAULT":    "OTHER COLLO",
  "AIRTEL PASSIVE FAULT": "AIRTEL_GENERATOR",
  "OTHERS":               "OTHERS",
};

const CATEGORY_BUCKET_RULES: Record<string, BucketRule[]> = {
  "ACCESS":               ACCESS_BUCKET_RULES,
  "I H S PASSIVE FAULT":  IHS_BUCKET_RULES,
  "ATC PASSIVE FAULT":    ATC_BUCKET_RULES,
  "PAT PASSIVE FAULT":    PAT_BUCKET_RULES,
  "HUAWEI ACTIVE FAULT":  HUAWEI_BUCKET_RULES,
  "OTHER COLLO FAULT":    OTHER_COLLO_BUCKET_RULES,
  "AIRTEL PASSIVE FAULT": AIRTEL_BUCKET_RULES,
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers — EXPORTED so Step4RcaInput and other callers can use them
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalize a partner string — uppercase, trim, strip common suffixes.
 * Handles slashes, hyphens, dots: "IHS/Huawei" → "IHS HUAWEI"
 * Exported so Step4RcaInput can use it for RNA tracker values.
 */
export function normalizePartner(raw: string): string {
  return (raw || "")
    .toUpperCase()
    .trim()
    .replace(/[\/\-\.]/g, " ")   // slash, hyphen, dot → space
    .replace(/\s+/g, " ")
    .replace(/\s*(MANAGED|TOWER|CO\.?|PARTNER|LTD\.?|NIG\.?|NIGERIA|PLC)$/g, "")
    .trim();
}

/**
 * Strip cascade noise from a description before classifying.
 * "CASCADED TO AN0032, DG fail to start" → "DG fail to start"
 * "impacted by IM0055 fiber failure" → handled by fiber check
 * Exported so Step4RcaInput can clean descriptions.
 */
export function stripCascadeNoise(description: string): string {
  if (!description) return "";
  let s = description;
  // "CASCADED TO XXXX, <actual fault>" — keep everything after the comma
  s = s.replace(/^cascaded\s+to\s+[A-Z]{2}\d{3,4}[A-Z]?[,\s]+/i, "");
  // "impacted by XXXX, <actual fault>"
  s = s.replace(/^impacted\s+by\s+[A-Z]{2}\d{3,4}[A-Z]?[,\s]+/i, "");
  // Leading site IDs: "AN0032 DG fail to start" → "DG fail to start"
  s = s.replace(/^[A-Z]{2}\d{4}[A-Z]?\s+/i, "");
  return s.trim();
}

function pickBucket(description: string, rules: BucketRule[]): string | null {
  const dl = description.toLowerCase();
  for (const rule of rules) {
    if (rule.keywords.every((kw) => dl.includes(kw))) return rule.bucket;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN EXPORT: strict partner-first classification
// ─────────────────────────────────────────────────────────────────────────────
export function classifyByPartner(
  description: string,
  partner: string,
): ClassifyResult | null {
  const desc      = (description || "").trim();
  const descLower = desc.toLowerCase();

  // Step 1: FIBER — absolute override
  const fiberMatch = matchesAny(descLower, FIBER_SIGNALS);
  if (fiberMatch) {
    return {
      category:   "FIBER",
      bucket:     "FIBER",
      high_level: "Others",
      source:     "seed",
      kw:         `fiber-signal:${fiberMatch}`,
    };
  }

  // Step 2: Active signals — override passive partner
  if (desc) {
    // SPARES / MR signals checked FIRST — anything mentioning MR/MRF/material
    // request is classified as HUAWEI ACTIVE FAULT / SPARES regardless of
    // other equipment keywords in the description.
    const sparesMatch = matchesAny(descLower, SPARES_SIGNALS);
    if (sparesMatch) {
      return {
        category:   "HUAWEI ACTIVE FAULT",
        bucket:     "SPARES",
        high_level: "Active",
        source:     "seed",
        kw:         `spares-signal:${sparesMatch}`,
      };
    }
  }
  if (desc) {
    const btsMatch = matchesAny(descLower, BTS_SIGNALS);
    if (btsMatch) {
      return {
        category:   "HUAWEI ACTIVE FAULT",
        bucket:     "BTS FAULT",
        high_level: "Active",
        source:     "seed",
        kw:         `bts-signal:${btsMatch}`,
      };
    }
    const mwMatch = matchesAny(descLower, MICROWAVE_SIGNALS);
    if (mwMatch) {
      return {
        category:   "HUAWEI ACTIVE FAULT",
        bucket:     "MICROWAVE",
        high_level: "Active",
        source:     "seed",
        kw:         `mw-signal:${mwMatch}`,
      };
    }
  }

  // Step 2a: ACCESS — override passive partner (but not fiber or active)
  if (desc) {
    const accessMatch = matchesAny(descLower, ACCESS_SIGNALS);
    if (accessMatch) {
      return {
        category:   "ACCESS",
        bucket:     "ACCESS",
        high_level: "Passive",
        source:     "seed",
        kw:         `access-signal:${accessMatch}`,
      };
    }
  }

  // Step 3: Partner lock
  const p = normalizePartner(partner);
  if (!p) return null;

  // Try exact match, then prefix/contains match for variants
  const category =
    PARTNER_CATEGORY[p] ??
    Object.entries(PARTNER_CATEGORY).find(([k]) => p.startsWith(k) || p.includes(k))?.[1];
  if (!category) return null;

  // Step 4: Pick bucket within locked category
  const rules  = CATEGORY_BUCKET_RULES[category];
  const bucket = rules
    ? (pickBucket(desc, rules) ?? DEFAULT_BUCKET[category] ?? "OTHERS")
    : (DEFAULT_BUCKET[category] ?? "OTHERS");

  return {
    category,
    bucket,
    high_level: highLevel(category),
    source:     "seed",
    kw:         `partner:${p}`,
  };
}

export const KNOWN_PARTNERS = Object.keys(PARTNER_CATEGORY);

// Contradiction detection
// Returns a warning string when partner and description don't align, or null if consistent.

const PASSIVE_KEYWORDS = [
  "generator", "dg ", "d.g", "rectifier", "rect", "lvd",
  "battery", "acdb", "dcdb", "blown fuse", "burnt fuse",
  "changeover", "cos", "cable cut", "theft", "vandal",
  "no access", "locked site", "fuel", "air conditioner",
  "acu", "hybrid", "sync delay", "ageing dg",
];

const ACTIVE_KEYWORDS = [
  "rru", "bbu", "dcdu", "sfp", "vswr", "bts fault",
  "microwave", "mw ", "idu", "odu", "rtn", "ipran",
  "transmission", "cell outage", "eth_los", "frozen",
];

const ACTIVE_PARTNERS = ["HUAWEI", "ZTE", "NOKIA", "ERICSSON"];
const PASSIVE_PARTNERS = ["IHS", "ATC", "PAT", "AIRTEL", "IPT", "HELIOS", "SWAP",
  "EASTCASTLE", "EAST CASTLE", "COLOPLUS", "COLO PLUS", "LL POWERED", "LLPOWERED",
  "EXTENDED NETWORK", "EXTENDEDNETWORK", "SPEEDY", "INFRACO", "TYLLIUM",
  "ATL", "AMPLITUDE", "MOYTEL", "CTL"];

function descContainsAny(desc: string, keywords: string[]): boolean {
  const d = desc.toLowerCase();
  return keywords.some((kw) => d.includes(kw));
}

export function detectContradiction(description: string, partner: string): string | null {
  const desc = (description || "").toLowerCase().trim();
  const p = (partner || "").toUpperCase().trim();

  if (!desc || !p) return null;

  const isActive = ACTIVE_PARTNERS.some((v) => p.includes(v));
  const isPassive = PASSIVE_PARTNERS.some((v) => p.includes(v));
  if (!isActive && !isPassive) return null;

  const hasPassive = descContainsAny(desc, PASSIVE_KEYWORDS);
  const hasActive = descContainsAny(desc, ACTIVE_KEYWORDS);
  const preview = desc.length > 60 ? desc.slice(0, 57) + "..." : desc;

  if (isActive && hasPassive && !hasActive) {
    return `Active partner "${partner}" but description suggests a passive fault: "${preview}"`;
  }
  if (isPassive && hasActive && !hasPassive) {
    return `Passive partner "${partner}" but description suggests an active fault: "${preview}"`;
  }

  return null;
}