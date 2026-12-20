import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, REST, RECENT_WEARS_DAYS } from "./config";
import { generateCandidates, restedness } from "./candidates";
import { dueForLaundry } from "./laundry";

/**
 * Rest is counted in days since the last wear (REST.full_days), not in wears. The old count called anything worn
 * seven wears ago fully rested, so a shirt from last week tied with one not worn for a month.
 */

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row)).filter((i) => i.status === "active");
const shirt = wardrobe.find((i) => i.tags.category === "top")!;
type Wear = StylingRequest["recent_wears"][number];

function request(today: string, recent_wears: Wear[], weather = { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 }): StylingRequest {
  return StylingRequestSchema.parse({ today, context: DEFAULT_CONTEXT_RULES.weekday, weather, recent_wears, anchor_item_id: null, max_candidates: 8 });
}
const wear = (date: string, ids: string[]): Wear => ({ date, item_ids: ids, context_key: null });

describe("restedness", () => {
  it("is full for a garment the wears never mention", () => {
    expect(restedness(shirt, request("2026-11-30", [wear("2026-11-29", ["other"])]))).toBe(1);
  });

  it("grows with the days since the last wear, not with the number of wears in between", () => {
    const tenDays = restedness(shirt, request("2026-11-30", [wear("2026-11-20", [shirt.id])]));
    const twentyDays = restedness(shirt, request("2026-11-30", [wear("2026-11-10", [shirt.id])]));
    expect(tenDays).toBeCloseTo(10 / REST.full_days);
    expect(twentyDays).toBeGreaterThan(tenDays);
    // Seven other wears since does not make it rested, as the old count did.
    const busy = [1, 2, 3, 4, 5, 6, 7].map((d) => wear(`2026-11-${String(29 - d).padStart(2, "0")}`, ["other"]));
    expect(restedness(shirt, request("2026-11-30", [...busy, wear("2026-11-20", [shirt.id])]))).toBeCloseTo(10 / REST.full_days);
  });

  it("reads the latest wear, whatever the order of the list", () => {
    const req = request("2026-11-30", [wear("2026-11-01", [shirt.id]), wear("2026-11-25", [shirt.id])]);
    expect(restedness(shirt, req)).toBeCloseTo(5 / REST.full_days);
  });

  it("ignores a wear dated after today", () => {
    expect(restedness(shirt, request("2026-11-20", [wear("2026-11-27", [shirt.id])]))).toBe(1);
  });

  it("is full by REST.full_days, which stays under the window of wears the engine is told about", () => {
    expect(REST.full_days).toBeLessThan(RECENT_WEARS_DAYS);
    expect(restedness(shirt, request("2026-11-30", [wear("2026-11-01", [shirt.id])]))).toBe(1);
  });
});

describe("rotation over a simulated month", () => {
  it("brings more of the weekday tops into the candidates and caps how often the favourite comes back", () => {
    // 40 weekdays, the first candidate worn each day, a week in the wash when the laundry rule says so.
    const day = (n: number) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);
    const wears: Wear[] = [];
    const since = new Map<string, number>();
    const back = new Map<string, number>();
    const offered = new Set<string>();
    const worn = new Map<string, number>();
    for (let n = 0; n < 40; n++) {
      const items = wardrobe.map((i) => ((back.get(i.id) ?? -1) > n ? { ...i, availability: "laundry" as const } : i));
      const pick = generateCandidates(items, request(day(n), [...wears]), new Map());
      for (const c of pick) for (const i of c.items) if (i.slot === "top") offered.add(i.id);
      const chosen = pick[0]!;
      for (const i of chosen.items) {
        since.set(i.id, (since.get(i.id) ?? 0) + 1);
        if (i.slot === "top") worn.set(i.id, (worn.get(i.id) ?? 0) + 1);
      }
      for (const d of dueForLaundry(items, since)) {
        back.set(d.id, n + 7);
        since.set(d.id, 0);
      }
      wears.unshift(wear(day(n), chosen.items.map((i) => i.id)));
    }
    // Measured 2026-12-19: 18 tops offered and one top worn 9 times with rest counted in wears; 22 and 5 in days.
    expect(offered.size).toBeGreaterThanOrEqual(21);
    expect(Math.max(...worn.values())).toBeLessThanOrEqual(6);
  });
});
