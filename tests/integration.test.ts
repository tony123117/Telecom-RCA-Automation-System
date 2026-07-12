import { describe, it, expect, beforeAll } from "vitest";

// localStorage mock (same as storage.test.ts)
const store: Record<string, string> = {};
beforeAll(() => {
  globalThis.localStorage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    length: 0,
    key: () => null,
    clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
  } as any;
});

import { parseRcaText, parseRcaTextFull, baseSiteId } from "@/lib/rca/textParser";
import { classifyByPartner, detectContradiction } from "@/lib/rca/partnerClassify";
import { buildPreviewRows, buildWorkbook } from "@/lib/rca/exporter";
import type { ReviewRow, RcaEvent } from "@/lib/rca/types";

// Sample WhatsApp-style RCA text with various formats
const SAMPLE_RCA_TEXT = [
  "IHS",
  "EN0035 +25(EN0707, EN0377): ATC Power Outage =34mins",
  "ATC",
  "BN0001 + BN0487 link degradation for 223min",
  "HUAWEI",
  "AB1234 MW link down =15mins",
  "CD5678 RRU fault =45mins",
  "EN0490+1(EN0490) Hybrid synchronization failure=36mins",
  "IHS",
  "4 sites (EF0012, GH3456): DG fail to start =20mins",
].join("\n");

function makeReviewRow(overrides: Partial<ReviewRow> = {}): ReviewRow {
  return {
    "Site ID": "AB1234",
    "Cell ID": "CELL1",
    BSC: "BSC01",
    "Site Classification": "Outdoor",
    "Tower Partner": "IHS",
    State: "Lagos",
    Zone: "Zone1",
    Region: "South-West",
    availability: 98.5,
    DOWNTIME: 34,
    Vendor: "Huawei",
    Network: "4G",
    "RCA CATEGORY": "",
    "RCA BUCKET": "",
    "High Level Bucket": "",
    DETAILS: "test details",
    FME: "FME001",
    "ACTION PLAN": "",
    "LINKS AFFECTING": "",
    _source: "test",
    ...overrides,
  };
}

describe("Full integration: parse / classify / export", () => {
  let events: RcaEvent[];
  let unparsed: string[];

  it("1. parses RCA text correctly", () => {
    const result = parseRcaTextFull(SAMPLE_RCA_TEXT);
    events = result.events;
    unparsed = result.unparsedCascadeLines;
    expect(events.length).toBeGreaterThan(0);
  });

  it("2. detects cascade structure", () => {
    const cascade = events.filter((e) => e.is_cascaded);
    expect(cascade.length).toBeGreaterThan(0);
    const root = events.find((e) => e.site_id === "EN0035");
    expect(root).toBeTruthy();
    expect(root!.is_cascaded).toBe(false);
    const cascaded = events.find((e) => e.site_id === "EN0707");
    expect(cascaded).toBeTruthy();
    expect(cascaded!.is_cascaded).toBe(true);
    expect(cascaded!.root_site).toBe("EN0035");
  });

  it("3. associates partner from headers", () => {
    const ihsEvents = events.filter((e) =>
      ["EN0035", "EN0707", "EN0377", "EF0012", "GH3456"].includes(e.site_id),
    );
    for (const e of ihsEvents) expect(e.partner).toBe("IHS");
    const atcEvent = events.find((e) => e.site_id === "BN0001");
    expect(atcEvent?.partner).toBe("ATC");
    const hwEvents = events.filter((e) =>
      ["AB1234", "CD5678", "EN0490"].includes(e.site_id),
    );
    for (const e of hwEvents) expect(e.partner).toBe("HUAWEI");
  });

  it("4. classifies by partner", () => {
    const hwEvent = events.find((e) => e.site_id === "AB1234");
    const result = classifyByPartner(hwEvent!.description, hwEvent!.partner);
    expect(result).not.toBeNull();
    expect(result!.category).toBe("HUAWEI ACTIVE FAULT");
    expect(result!.bucket).toBe("MICROWAVE");
    const ihsEvent = events.find((e) => e.site_id === "EF0012");
    const ihsResult = classifyByPartner(ihsEvent!.description, ihsEvent!.partner);
    expect(ihsResult).not.toBeNull();
    expect(ihsResult!.category).toBe("I H S PASSIVE FAULT");
    expect(ihsResult!.bucket).toBe("I H S_GENERATOR");
  });

  it("5. detects contradictions", () => {
    const warning = detectContradiction("MW link down", "IHS");
    expect(warning).not.toBeNull();
    expect(warning).toContain("Passive partner");
    expect(warning).toContain("active fault");
    const noWarning = detectContradiction("DG fail to start", "IHS");
    expect(noWarning).toBeNull();
  });

  it("6. builds preview rows", () => {
    const reviewRows: ReviewRow[] = events.map((e) =>
      makeReviewRow({
        "Site ID": e.site_id,
        availability: 97.5,
        DOWNTIME: e.duration_mins ?? 30,
        DETAILS: e.description,
        "Tower Partner": e.partner,
      }),
    );
    const preview = buildPreviewRows(reviewRows, "2026-07-03");
    const sheetNames = Object.keys(preview);
    expect(sheetNames.length).toBeGreaterThan(0);
    let total = 0;
    for (const rows of Object.values(preview)) total += rows.length;
    expect(total).toBe(events.length);
  });

  it("7. builds workbook without error", () => {
    const reviewRows: ReviewRow[] = events.map((e) =>
      makeReviewRow({
        "Site ID": e.site_id,
        availability: 97.5,
        DOWNTIME: e.duration_mins ?? 30,
        DETAILS: e.description,
        "Tower Partner": e.partner,
      }),
    );
    const wb = buildWorkbook(reviewRows, "2026-07-03");
    expect(wb.SheetNames.length).toBeGreaterThanOrEqual(1);
  });
});

describe("baseSiteId normalization", () => {
  it("normalizes missing leading zeros", () => {
    expect(baseSiteId("BN960")).toBe("BN0960");
    expect(baseSiteId("BN96")).toBe("BN0096");
    expect(baseSiteId("BN0986")).toBe("BN0986");
  });

  it("handles 3-letter prefixes", () => {
    expect(baseSiteId("ABC123")).toBe("ABC0123");
  });

  it("handles 4-letter prefixes", () => {
    expect(baseSiteId("ABCD12")).toBe("ABCD0012");
  });
});

describe("classifyByPartner edge cases", () => {
  it("returns FIBER for fiber keywords regardless of partner", () => {
    const result = classifyByPartner("fiber cut main link", "IHS");
    expect(result?.category).toBe("FIBER");
    expect(result?.bucket).toBe("FIBER");
  });

  it("returns null for unknown partner", () => {
    const result = classifyByPartner("some fault", "UNKNOWN_CO");
    expect(result).toBeNull();
  });

  it("classifies active signals as HUAWEI ACTIVE FAULT", () => {
    const result = classifyByPartner("RRU fault cell outage", "PAT");
    expect(result?.category).toBe("HUAWEI ACTIVE FAULT");
    expect(result?.bucket).toBe("BTS FAULT");
  });
});
