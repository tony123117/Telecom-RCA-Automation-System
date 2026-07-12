import { describe, it, expect, beforeEach } from "vitest";

const store: Record<string, string> = {};
beforeEach(() => {
  Object.keys(store).forEach((k) => delete store[k]);
});

globalThis.localStorage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => { store[key] = value; },
  removeItem: (key: string) => { delete store[key]; },
  length: 0,
  key: () => null,
  clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
} as any;

import { normaliseDescription, getLearnedMap, getFmeMap } from "@/lib/rca/storage";

describe("normaliseDescription", () => {
  it("expands abbreviations", () => {
    const result = normaliseDescription("dg faulty at site");
    expect(result.toLowerCase()).toContain("generator");
    expect(result.toLowerCase()).toContain("faulty");
  });

  it("corrects phonetic typos", () => {
    const result = normaliseDescription("batery diesal problem");
    expect(result.toLowerCase()).toContain("battery");
    expect(result.toLowerCase()).toContain("diesel");
  });

  it("handles empty string", () => {
    expect(normaliseDescription("")).toBe("");
  });
});

describe("getLearnedMap", () => {
  it("returns empty map when nothing stored", () => {
    const map = getLearnedMap();
    expect(Object.keys(map).length).toBe(0);
  });
});

describe("getFmeMap", () => {
  it("returns empty map when nothing stored", () => {
    const map = getFmeMap();
    expect(Object.keys(map).length).toBe(0);
  });
});
