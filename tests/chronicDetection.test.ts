import { describe, it, expect } from "vitest";
import { detectChronicSites } from "@/lib/rca/chronicDetection";

describe("chronicDetection", () => {
  const rows = [
    { "Site ID": "AB123" },
    { "Site ID": "AB123" },
    { "Site ID": "AB123" },
    { "Site ID": "CD456" },
    { "Site ID": "CD456" },
    { "Site ID": "EF789" },
  ] as any[];

  it("detectChronicSites returns sites appearing >= 3 times", () => {
    const result = detectChronicSites(rows);
    expect(result.has("AB123")).toBe(true);
    expect(result.has("CD456")).toBe(false);
    expect(result.has("EF789")).toBe(false);
  });

  it("returns empty set for empty rows", () => {
    expect(detectChronicSites([]).size).toBe(0);
  });

  it("handles missing Site ID gracefully", () => {
    const bad = [{ "Site ID": undefined }, {}] as any[];
    expect(detectChronicSites(bad).size).toBe(0);
  });
});
