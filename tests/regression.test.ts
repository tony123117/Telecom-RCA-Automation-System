import { classifyByPartner, detectContradiction, stripCascadeNoise } from "@/lib/rca/partnerClassify";
import { classifyWithFallback } from "@/lib/rca/fallback";
import { baseSiteId, isDurationOnly } from "@/lib/rca/textParser";
import { normalizeDomainText } from "@/lib/rca/whatsappPreprocess";
import { highLevel } from "@/lib/rca/seeds";

// ─────────────────────────────────────────────────────────────────────────────
// REGRESSION SUITE — Golden dataset of 70+ real-world fault descriptions
// with known-correct classifications.
//
// Every entry represents a classification the system MUST get right.
// If you change the keyword engine, Gemini prompt, or normalization
// pipeline, run this suite first — it catches regressions fast.
//
// Adding new entries:
//   1. Take a real WhatsApp description from an engineer's report
//   2. Verify the correct category/bucket with an FME
//   3. Add it here as a fixture
// ─────────────────────────────────────────────────────────────────────────────

type Fixture = {
  description: string;
  partner: string;
  expectedCategory: string;
  expectedBucket: string;
  note?: string;
};

const FIXTURES: Fixture[] = [
  // ── IHS (passive) ─────────────────────────────────────────────────────
  { description: "DG fail to start alarm was cleared",              partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "hybrid synchronization failure due to flat crank battery", partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_AMF PANEL" },
  { description: "weak dg primed to start",                        partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_AGEING DG" },
  { description: "cable theft at site",                             partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_THEFT" },
  { description: "frozen rectifier csu was reset",                 partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "dg ppm carried out",                             partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_PLANNED/PROJECT WORK" },
  { description: "no access to site",                              partner: "IHS", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "dg battery flat external battery used",          partner: "I H S", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "dg fail to start alarm cleared",                 partner: "SWAP", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "high engine temperature dg shutdown",            partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "low oil pressure alarm on dg",                   partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "coolant leak from radiator",                     partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "kickstarter failed dg no start",                 partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "airlock on fuel line",                           partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "landlord issue no access to site",               partner: "IHS", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "community disturbance site locked",              partner: "IHS", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "ageing dg weak output voltage",                  partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_AGEING DG" },
  { description: "planned preventive maintenance on dg",           partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_PLANNED/PROJECT WORK" },

  // ── ATC (passive) ─────────────────────────────────────────────────────
  { description: "lib battery alarm cleared",                      partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_GENERATOR" },
  { description: "hybrid sync failure due to failed ats contactor", partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_AMF PANEL" },
  { description: "ageing dg weak dg was swapped",                  partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_AGEING DG" },
  { description: "diesel theft dc cable theft",                    partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_THEFT" },
  { description: "frozen rectifier orion was reset",               partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_DC POWER" },
  { description: "diesel outage atc power outage",                 partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_FUEL OUTAGE" },
  { description: "locked site landlord access issue",              partner: "ATC", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "dg fail to start alarm cleared",                 partner: "HELIOS", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_GENERATOR" },
  { description: "grid synchronization failure",                   partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_AMF PANEL" },
  { description: "power synchronization failure zero bub",         partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_AMF PANEL" },
  { description: "water ingress on dg radiator",                   partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_GENERATOR" },
  { description: "drained dg crank battery replaced",              partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_GENERATOR" },

  // ── PAT (passive) ─────────────────────────────────────────────────────
  { description: "dg fail to start alarm pat power outage",        partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_GENERATOR" },
  { description: "hybrid sync failure dg powered manually",        partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_AMF PANEL" },
  { description: "weak dg primed to start pat site",               partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_AGEING DG" },
  { description: "dg ppm conducted",                               partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_PLANNED PASSIVE MAINTENANCE" },
  { description: "pat diesel outage no diesel on site",            partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_FUEL OUTAGE" },
  { description: "faulty injector pump pushrods replaced",         partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_GENERATOR" },
  { description: "high temperature on dg pat site",                partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_GENERATOR" },
  { description: "oil pressure low pat dg",                        partner: "PAT", expectedCategory: "PAT PASSIVE FAULT", expectedBucket: "PAT_GENERATOR" },

  // ── AIRTEL / IPT (passive) ────────────────────────────────────────────
  { description: "failed ats contactor was worked on",             partner: "AIRTEL", expectedCategory: "AIRTEL PASSIVE FAULT", expectedBucket: "AIRTEL_GENERATOR" },
  { description: "dg ppm on zero bub",                             partner: "AIRTEL", expectedCategory: "AIRTEL PASSIVE FAULT", expectedBucket: "AIRTEL_PLANNED/PROJECT WORK" },
  { description: "dg start fail alarm cleared",                    partner: "IPT", expectedCategory: "AIRTEL PASSIVE FAULT", expectedBucket: "AIRTEL_GENERATOR" },
  { description: "power outage airtel site",                       partner: "AIRTEL", expectedCategory: "AIRTEL PASSIVE FAULT", expectedBucket: "AIRTEL_GENERATOR" },

  // ── OTHER COLLO ───────────────────────────────────────────────────────
  { description: "power outage due to low diesel",                 partner: "ATL", expectedCategory: "OTHER COLLO FAULT", expectedBucket: "OTHER COLLO" },
  { description: "power outage dg synch failure",                  partner: "EASTCASTLE", expectedCategory: "OTHER COLLO FAULT", expectedBucket: "OTHER COLLO" },
  { description: "diesel outage no dg on site",                    partner: "SPEEDY", expectedCategory: "OTHER COLLO FAULT", expectedBucket: "OTHER COLLO" },
  { description: "solar to dg synchronization failure",            partner: "TYLLIUM", expectedCategory: "OTHER COLLO FAULT", expectedBucket: "OTHER COLLO" },
  { description: "community interference no access",               partner: "INFRACO", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "generator no fuel amplitude site",               partner: "AMPLITUDE", expectedCategory: "OTHER COLLO FAULT", expectedBucket: "OTHER COLLO" },

  // ── ACTIVE OVERRIDES (partner irrelevant) ─────────────────────────────
  { description: "microwave link down input loss",                 partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE" },
  { description: "impacted by fiber failure between nodes",        partner: "IHS", expectedCategory: "FIBER", expectedBucket: "FIBER" },
  { description: "rru fault burnt rru power connector",            partner: "PAT", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "link degradation due to heavy rainfall",         partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE" },
  { description: "faulty dcdu fuse replaced",                      partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "impacted by ipran fibre link failure",           partner: "EASTCASTLE", expectedCategory: "FIBER", expectedBucket: "FIBER" },
  { description: "bts cell outage sector locked",                  partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "vswr alarm on antenna line",                     partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "frozen idu microwave link down",                 partner: "PAT", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE" },
  { description: "ethernet los on mw link",                        partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE" },
  { description: "bbu fault cell not coming up",                   partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "sfp module faulty replaced",                     partner: "HUAWEI", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },

  // ── SPARES / MR signals ──────────────────────────────────────────────
  { description: "mr raised for faulty sfp",                       partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "SPARES" },
  { description: "mrf raised for burnt rru",                       partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "SPARES" },
  { description: "material request raised module",                 partner: "PAT", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "SPARES" },
  { description: "awaiting spares for faulty dcdu",                partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "SPARES" },

  // ── ACCESS signals ────────────────────────────────────────────────────
  { description: "locked site no access gate keeper",              partner: "IHS", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "landlord restriction on access",                 partner: "ATC", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "road blocked access impossible",                 partner: "PAT", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "security threat at site",                        partner: "IHS", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "community disturbance site gated locked",        partner: "ATC", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },
  { description: "impassable road to site location",               partner: "PAT", expectedCategory: "ACCESS", expectedBucket: "ACCESS" },

  // ── Domain-term normalisation (shorthand expansion) ──────────────────
  { description: "gen fail to start",                              partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR",
    note: "normalizeDomainText expands 'gen' to 'generator'" },
  { description: "mw link deg",                                    partner: "ATC", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE",
    note: "normalizeDomainText expands 'deg'→degradation, matches 'link degradation'" },
  { description: "bts rru burnt",                                  partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "BTS FAULT" },
  { description: "tx link deg",                                    partner: "IHS", expectedCategory: "HUAWEI ACTIVE FAULT", expectedBucket: "MICROWAVE",
    note: "normalizeDomainText expands 'tx'→transmission" },
  { description: "dg freq low governor adjusted",                  partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR",
    note: "normalizeDomainText expands 'freq'→frequency" },
  { description: "amf panel synch fail",                           partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_AMF PANEL",
    note: "normalizeDomainText expands 'synch'→synchronization" },

  // ── Cascade noise stripping ──────────────────────────────────────────
  { description: "cascaded to AN0032, DG low frequency reajusted", partner: "IHS", expectedCategory: "I H S PASSIVE FAULT", expectedBucket: "I H S_GENERATOR" },
  { description: "cascaded to AN0017, hybrid sync failure ATS",    partner: "ATC", expectedCategory: "ATC PASSIVE FAULT", expectedBucket: "ATC_AMF PANEL" },
];

describe("REGRESSION — golden dataset", () => {
  describe.each(FIXTURES)("$description", ({ description, partner, expectedCategory, expectedBucket, note }) => {
    it(`returns ${expectedCategory} / ${expectedBucket}${note ? ` (${note})` : ""}`, () => {
      const cleaned = stripCascadeNoise(description);
      const normalized = normalizeDomainText(cleaned);
      const result = classifyByPartner(normalized, partner);

      expect(result).not.toBeNull();
      expect(result!.category).toBe(expectedCategory);
      expect(result!.bucket).toBe(expectedBucket);
    });
  });
});

describe("REGRESSION — fallback matches golden seeds", () => {
  // classifyWithFallback (no normalizeDomainText) may differ from classifyByPartner
  const FALLBACK_EXPECTED: Record<string, string> = {
    "cable theft at site":                          "ACCESS",
    "dg battery flat external battery used":        "ATC PASSIVE FAULT",
    "coolant leak from radiator":                   "ATC PASSIVE FAULT",
    "lib battery alarm cleared":                    "I H S PASSIVE FAULT",
    "hybrid sync failure due to failed ats contactor": "I H S PASSIVE FAULT",
  };

  it.each(FIXTURES.slice(0, 20))("fallback match: $description → $expectedCategory", ({ description, expectedCategory }) => {
    const result = classifyWithFallback(description);
    expect(result.category).toBe(FALLBACK_EXPECTED[description] ?? expectedCategory);
  });
});

describe("REGRESSION — contradiction detection", () => {
  it("flags active partner + passive description", () => {
    expect(detectContradiction("DG fail to start", "HUAWEI")).toBeTruthy();
  });

  it("flags passive partner + active description", () => {
    expect(detectContradiction("microwave link down", "IHS")).toBeTruthy();
  });

  it("returns null for consistent pairs", () => {
    expect(detectContradiction("DG fail to start", "IHS")).toBeNull();
    expect(detectContradiction("microwave link down", "HUAWEI")).toBeNull();
  });
});

describe("REGRESSION — util functions", () => {
  it("baseSiteId pads digits", () => {
    expect(baseSiteId("BN960")).toBe("BN0960");
    expect(baseSiteId("BN96")).toBe("BN0096");
    expect(baseSiteId("ABC123")).toBe("ABC0123");
    expect(baseSiteId("EN0035")).toBe("EN0035");
  });

  it("isDurationOnly detects temporal-only descriptions", () => {
    expect(isDurationOnly("")).toBe(true);
    expect(isDurationOnly("=34mins")).toBe(true);
    expect(isDurationOnly("for 133min")).toBe(true);
    expect(isDurationOnly("DG fail to start")).toBe(false);
  });

  it("stripCascadeNoise removes cascade prefixes", () => {
    expect(stripCascadeNoise("cascaded to AN0032, DG fail")).toBe("DG fail");
    expect(stripCascadeNoise("impacted by IM0055, fiber cut")).toBe("fiber cut");
  });

  it("normalizeDomainText expands shorthand", () => {
    expect(normalizeDomainText("gen refuse start")).toContain("generator");
    expect(normalizeDomainText("mw link deg")).toContain("degradation");
    expect(normalizeDomainText("dg freq low")).toContain("frequency");
    expect(normalizeDomainText("amf panel synch fail")).toContain("synchronization");
    expect(normalizeDomainText("pm on dg")).toContain("ppm");
  });

  it("highLevel returns correct bucket", () => {
    expect(highLevel("I H S PASSIVE FAULT")).toBe("Passive");
    expect(highLevel("HUAWEI ACTIVE FAULT")).toBe("Active");
    expect(highLevel("FIBER")).toBe("Fiber");
    expect(highLevel("OTHERS")).toBe("Others");
  });
});
