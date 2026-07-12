import { describe, it, expect } from "vitest";
import { classifyByPartner, normalizePartner, stripCascadeNoise, detectContradiction } from "@/lib/rca/partnerClassify";
import { classifyWithFallback } from "@/lib/rca/fallback";
import { highLevel, bucketsFor } from "@/lib/rca/seeds";
import { preprocessWhatsApp } from "@/lib/rca/whatsappPreprocess";
import { isDurationOnly, baseSiteId, parseRcaTextFull } from "@/lib/rca/textParser";

// ── normalizePartner ──────────────────────────────────────────────────────

describe("normalizePartner", () => {
  it("passes 'I H S' through and uppercases variants", () => {
    expect(normalizePartner("I H S")).toBe("I H S");
    expect(normalizePartner("IHS")).toBe("IHS");
    expect(normalizePartner("ihs")).toBe("IHS");
    expect(normalizePartner("I H S MANAGED")).toBe("I H S");
  });

  it("passes 'ATC' through", () => {
    expect(normalizePartner("ATC")).toBe("ATC");
    expect(normalizePartner("HELIOS")).toBe("HELIOS");
  });

  it("uppercases 'PAT'", () => {
    expect(normalizePartner("pat")).toBe("PAT");
  });

  it("uppercases 'AIRTEL'", () => {
    expect(normalizePartner("airtel")).toBe("AIRTEL");
  });

  it("uppercases 'HUAWEI'", () => {
    expect(normalizePartner("HUAWEI")).toBe("HUAWEI");
  });

  it("returns trimmed unknown input as-is", () => {
    expect(normalizePartner("UNKNOWN")).toBe("UNKNOWN");
    expect(normalizePartner("")).toBe("");
  });
});

// ── classifyByPartner ─────────────────────────────────────────────────────

describe("classifyByPartner", () => {
  it("returns FIBER for fiber-related descriptions (partner-agnostic)", () => {
    const result = classifyByPartner("fiber cut between nodes", "ATC");
    expect(result?.category).toBe("FIBER");
    expect(result?.bucket).toBe("FIBER");
  });

  it("returns HUAWEI ACTIVE FAULT for microwave/BTS descriptions", () => {
    const mw = classifyByPartner("microwave link down", "I H S");
    expect(mw?.category).toBe("HUAWEI ACTIVE FAULT");

    const bts = classifyByPartner("bts faulty antenna", "PAT");
    expect(bts?.category).toBe("HUAWEI ACTIVE FAULT");
  });

  it("returns I H S PASSIVE FAULT for IHS partner with matching keywords", () => {
    const result = classifyByPartner("rectifier faulty", "I H S");
    expect(result?.category).toBe("I H S PASSIVE FAULT");
    expect(result?.bucket).toContain("I H S_");
  });

  it("returns ATC PASSIVE FAULT for ATC partner with matching keywords", () => {
    const result = classifyByPartner("dg fail to start", "ATC");
    expect(result?.category).toBe("ATC PASSIVE FAULT");
    expect(result?.bucket).toContain("ATC_");
  });

  it("returns empty for empty description and no partner", () => {
    const result = classifyByPartner("", "");
    expect(result).toBeNull();
  });

  it("returns partner category for descriptions with matching keywords", () => {
    const result = classifyByPartner("dg fail to start", "ATC");
    expect(result?.category).toBe("ATC PASSIVE FAULT");
  });
});

// ── stripCascadeNoise ─────────────────────────────────────────────────────

describe("stripCascadeNoise", () => {
  it("strips cascade prefixes", () => {
    expect(stripCascadeNoise("cascaded to IM0032, sync delay")).toBe("sync delay");
  });

  it("passes through descriptions without cascade prefixes", () => {
    expect(stripCascadeNoise("dg fail to start")).toBe("dg fail to start");
  });
});

// ── detectContradiction ───────────────────────────────────────────────────

describe("detectContradiction", () => {
  it("returns truthy for passive description on active partner", () => {
    expect(detectContradiction("rectifier faulty", "HUAWEI")).toBeTruthy();
  });

  it("returns truthy for active description on passive partner", () => {
    expect(detectContradiction("microwave link down", "IHS")).toBeTruthy();
  });

  it("returns null for matching partner + description", () => {
    expect(detectContradiction("rectifier faulty", "IHS")).toBeNull();
    expect(detectContradiction("bts faulty", "HUAWEI")).toBeNull();
  });
});

// ── classifyWithFallback ──────────────────────────────────────────────────

describe("classifyWithFallback", () => {
  it("returns a result with category, bucket, high_level, confidence", () => {
    const result = classifyWithFallback("sync delay on hybrid unit");
    expect(result).toHaveProperty("category");
    expect(result).toHaveProperty("bucket");
    expect(result).toHaveProperty("high_level");
    expect(result).toHaveProperty("confidence");
    expect(result).toHaveProperty("reason");
    expect(result.confidence).toBeGreaterThanOrEqual(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it("returns OTHERS for truly unknown descriptions", () => {
    const result = classifyWithFallback("xyzabc unusual fault");
    expect(result.category).toBe("OTHERS");
  });
});

// ── highLevel / bucketsFor ────────────────────────────────────────────────

describe("highLevel", () => {
  it("maps I H S PASSIVE FAULT to Passive", () => {
    expect(highLevel("I H S PASSIVE FAULT")).toBe("Passive");
  });

  it("maps HUAWEI ACTIVE FAULT to Active", () => {
    expect(highLevel("HUAWEI ACTIVE FAULT")).toBe("Active");
  });

  it("maps FIBER to Fiber", () => {
    expect(highLevel("FIBER")).toBe("Fiber");
  });

  it("maps OTHERS to Others", () => {
    expect(highLevel("OTHERS")).toBe("Others");
  });

  it("returns Others for unknown category (fallback)", () => {
    expect(highLevel("UNKNOWN")).toBe("Others");
  });
});

describe("bucketsFor", () => {
  it("returns buckets for I H S PASSIVE FAULT", () => {
    const buckets = bucketsFor("I H S PASSIVE FAULT");
    expect(buckets.length).toBeGreaterThan(0);
    expect(buckets).toContain("I H S_GENERATOR");
  });

  it("returns empty for unknown category", () => {
    expect(bucketsFor("UNKNOWN")).toEqual([]);
  });
});

// ── preprocessWhatsApp ────────────────────────────────────────────────────

describe("preprocessWhatsApp", () => {
  it("strips emoji from text", () => {
    const result = preprocessWhatsApp("IM0032 🔴 sync delay = 45mins");
    expect(result.cleaned).not.toContain("🔴");
    expect(result.cleaned).toContain("IM0032");
    expect(result.changes.length).toBeGreaterThan(0);
  });

  it("unwraps bold markdown", () => {
    const result = preprocessWhatsApp("*ATC MANAGED*\nIM0032 sync delay");
    expect(result.cleaned).not.toContain("*");
    expect(result.cleaned).toContain("ATC");
    expect(result.cleaned).toContain("IM0032");
  });

  it("normalises partner headers", () => {
    const result = preprocessWhatsApp("IHS MANAGED\nIM0032 sync delay");
    expect(result.cleaned).toContain("I H S");
  });

  it("normalises duration formats", () => {
    const result = preprocessWhatsApp("IM0032 sync delay = 1hr 20mins");
    expect(result.cleaned).toContain("80mins");
  });

  it("normalises site IDs with spaces", () => {
    const result = preprocessWhatsApp("IM 0308 sync delay = 45mins");
    expect(result.cleaned).toContain("IM0308");
  });

  it("drops separator lines", () => {
    const result = preprocessWhatsApp("IM0032 sync delay\n----------\nIM0044 dg fail");
    expect(result.cleaned).not.toContain("----------");
    expect(result.cleaned).toContain("IM0032");
    expect(result.cleaned).toContain("IM0044");
  });

  it("returns correct line counts", () => {
    const result = preprocessWhatsApp("IM0032 sync delay\nIM0044 dg fail");
    expect(result.linesBefore).toBe(2);
    expect(result.linesAfter).toBe(2);
  });
});

// ── classify as ACCESS ────────────────────────────────────────────────────

describe("classifyByPartner — ACCESS category", () => {
  it("classifies 'no access to site' as ACCESS", () => {
    const r = classifyByPartner("no access to site", "IHS");
    expect(r?.category).toBe("ACCESS");
    expect(r?.bucket).toBe("ACCESS");
    expect(r?.high_level).toBe("Passive");
  });

  it("classifies 'locked site' as ACCESS", () => {
    const r = classifyByPartner("locked site, community issue", "ATC");
    expect(r?.category).toBe("ACCESS");
    expect(r?.bucket).toBe("ACCESS");
  });

  it("classifies 'landlord issue' as ACCESS regardless of partner", () => {
    const r = classifyByPartner("landlord issue", "PAT");
    expect(r?.category).toBe("ACCESS");
  });

  it("classifies 'gate keeper not available' as ACCESS", () => {
    const r = classifyByPartner("gate keeper not available", "ATC MANAGED");
    expect(r?.category).toBe("ACCESS");
  });

  it("classifies 'security threat' as ACCESS", () => {
    const r = classifyByPartner("security threat at site", "IHS");
    expect(r?.category).toBe("ACCESS");
  });

  it("classifies 'impassable road' as ACCESS", () => {
    const r = classifyByPartner("impassable road to site", "AIRTEL");
    expect(r?.category).toBe("ACCESS");
  });

  it("does NOT override FIBER when both access and fiber signals present", () => {
    const r = classifyByPartner("fiber cut, no access to site", "IHS");
    expect(r?.category).toBe("FIBER");
  });

  it("does NOT override ACTIVE when both access and BTS signals present", () => {
    const r = classifyByPartner("locked site, faulty rru", "HUAWEI");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
  });

  it("falls through to partner lock when no access signal matches", () => {
    const r = classifyByPartner("dg fail to start", "IHS");
    expect(r?.category).toBe("I H S PASSIVE FAULT");
  });
});

describe("classifyWithFallback — ACCESS heuristic", () => {
  it("matches 'no access to landlord' via seed", () => {
    const r = classifyWithFallback("no access to landlord");
    expect(r?.category).toBe("ACCESS");
    expect(r?.bucket).toBe("ACCESS");
    expect(r?.source).toBe("seed");
  });

  it("matches 'community disturbance' via seed", () => {
    const r = classifyWithFallback("community disturbance");
    expect(r?.category).toBe("ACCESS");
  });

  it("returns OTHERS for truly unrelated description", () => {
    const r = classifyWithFallback("nothing matches this random text");
    expect(r?.category).toBe("OTHERS");
  });
});

// ── MR / SPARES classification ──────────────────────────────────────────

describe("classifyByPartner — MR / SPARES", () => {
  it("classifies 'mr raised' as HUAWEI ACTIVE FAULT / SPARES regardless of partner", () => {
    const r = classifyByPartner("MR raised", "IHS");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
    expect(r?.high_level).toBe("Active");
  });

  it("classifies 'mrf raised' as HUAWEI ACTIVE FAULT / SPARES", () => {
    const r = classifyByPartner("mrf raised", "ATC");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
  });

  it("classifies 'material request' as HUAWEI ACTIVE FAULT / SPARES", () => {
    const r = classifyByPartner("material request raised for module", "PAT");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
  });

  it("classifies 'Faulty SFP module MR raised Local sourcing ongoing' as SPARES", () => {
    const r = classifyByPartner("Faulty SFP module MR raised Local sourcing ongoing", "IHS");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
  });

  it("does NOT override FIBER when both MR and fiber signals present", () => {
    const r = classifyByPartner("fiber cut, mr raised", "IHS");
    expect(r?.category).toBe("FIBER");
  });
});

describe("classifyWithFallback — MR / SPARES seeds", () => {
  it("matches 'mr raised' via seed", () => {
    const r = classifyWithFallback("mr raised");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
    expect(r?.source).toBe("seed");
  });

  it("matches 'awaiting spares' via seed", () => {
    const r = classifyWithFallback("awaiting spares");
    expect(r?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(r?.bucket).toBe("SPARES");
  });
});

// ── Real-world cascade lines that were previously unparseable ────────────

describe("parseRcaTextFull — previously unparseable cascade lines", () => {
  it("parses numbered +N() cascade lines", () => {
    const text = "1. IM0064+3(IM0713+IM0663+IM0977): Low diesel pressure diesel was topped=51mins\n2. IM0111+2(IM0930+IM0656): Low diesel pressure site was sustained=56mins";
    const r = parseRcaTextFull(text);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.unparsedCascadeLines.length).toBe(0);
    const roots = r.events.filter((e) => !e.is_cascaded);
    expect(roots.length).toBe(2);
    expect(roots[0].site_id).toBe("IM0064");
    expect(roots[0].duration_mins).toBe(51);
    expect(roots[0].description).toMatch(/low diesel pressure/i);
  });

  it("parses numbered +N(ids with commas) cascade lines", () => {
    const text = "10. IM0068+4(IM0345,IM0940,IM0961,IM0346) - Diesel outage =158mins";
    const r = parseRcaTextFull(text);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.unparsedCascadeLines.length).toBe(0);
    const cascaded = r.events.filter((e) => e.is_cascaded);
    expect(cascaded.length).toBe(4);
  });

  it("parses numbered lines with spaced +", () => {
    const text = "11. IM0079 +1(IM0622) - Airlock due to low diesel pressure =131mins";
    const r = parseRcaTextFull(text);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.unparsedCascadeLines.length).toBe(0);
  });

  it("does not divert 'cascade failure from hub' to unparsed", () => {
    const text = "8. IM0950- cascade failure from the hub IM0322 insufficient Rectifier module, module added=36mins";
    const r = parseRcaTextFull(text);
    expect(r.unparsedCascadeLines.length).toBe(0);
    // Falls through to single-site parsing — IM0950 should appear
    expect(r.events.some((e) => e.site_id === "IM0950")).toBe(true);
  });

  it("parses bullet-dot prefixed cascade lines", () => {
    const text = ". IM0064+3(IM0713+IM0663+IM0977): Low diesel pressure diesel was topped=51mins";
    const r = parseRcaTextFull(text);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.unparsedCascadeLines.length).toBe(0);
    expect(r.events[0].site_id).toBe("IM0064");
  });

  it("parses all 10 real-world lines (incl bullet-dot) with zero unparsed", () => {
    const text = [
      ". IM0064+3(IM0713+IM0663+IM0977): Low diesel pressure diesel was topped=51mins",
      "2. IM0111+2(IM0930+IM0656): Low diesel pressure site was sustained=56mins",
      "8. IM0950- cascade failure from the hub IM0322 insufficient Rectifier module, module added=36mins",
      "10. IM0068+4(IM0345,IM0940,IM0961,IM0346) - Diesel outage =158mins",
      "11. IM0079 +1(IM0622) - Airlock due to low to low diesel pressure was cleared on the diesel line =131mins",
      "12. IM0112+3(IM0306,IM0132,IM0981) - low diesel pressure, site sustained =18mins",
      "14. IM0429+1(IM0972) - low diesel pressure, site was sustained =47mins",
      "15. IM0433+1(IM0673) - Diesel outage =98mins",
      "12. IM0485 +2(IM0699,IM0754)-DG high temperature coolant was added=47mins",
      "13. IM0568 +2(IM0897,IM0645)-DG PPM was conducted =14mins",
    ].join("\n");
    const r = parseRcaTextFull(text);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.unparsedCascadeLines.length).toBe(0);
  });
});

// ── isDurationOnly / baseSiteId ───────────────────────────────────────────

describe("isDurationOnly", () => {
  it("returns true for duration-only descriptions", () => {
    expect(isDurationOnly("= 45mins")).toBe(true);
  });

  it("returns false for descriptions with fault info", () => {
    expect(isDurationOnly("sync delay = 45mins")).toBe(false);
  });
});

describe("baseSiteId", () => {
  it("trims and uppercases site IDs", () => {
    expect(baseSiteId(" im0308 ")).toBe("IM0308");
  });

  it("normalises glued site IDs (extracts first match)", () => {
    expect(baseSiteId("EN0608EN0064")).toBe("EN0608");
  });
});
