import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, RECENCY } from "./config";
import { recencyPenalty } from "./scoring";

/**
 * `recencyPenalty` reads a per-request index of the wears (made fast on 2026-12-06: it was most of a skip's time).
 * These tests hold it to the plain scan it replaced, to the bit, and check that the index is never stale.
 */

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
type Wear = StylingRequest["recent_wears"][number];

/** The plain scan, as it was before the index: the reference. */
function plainScan(items: Item[], req: StylingRequest): number {
  const days = (a: string, b: string) => {
    const [ay, am, ad] = a.split("-").map(Number) as [number, number, number];
    const [by, bm, bd] = b.split("-").map(Number) as [number, number, number];
    return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
  };
  let penalty = 0;
  const ids = new Set(items.map((i) => i.id));
  for (const wear of req.recent_wears) {
    const age = days(req.today, wear.date);
    if (age < 0) continue;
    const overlap = wear.item_ids.filter((id) => ids.has(id)).length;
    if (age <= RECENCY.item_window_days) penalty -= overlap * RECENCY.item_penalty;
    const sameOutfit = overlap === ids.size && wear.item_ids.length === ids.size;
    if (sameOutfit && age <= RECENCY.outfit_window_days) penalty -= RECENCY.outfit_penalty;
  }
  return penalty;
}

const wear = (date: string, ids: string[]): Wear => ({ date, item_ids: ids, context_type: "weekday", context_key: null });
const request = (today: string, recent_wears: Wear[]): StylingRequest =>
  StylingRequestSchema.parse({
    today,
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c: 14, temp_max_c: 22, rain_probability: 0 },
    recent_wears,
    anchor_item_id: null,
    max_candidates: 8,
  });
const pickN = (seed: number, n: number) => Array.from({ length: n }, (_, k) => wardrobe[(seed * 31 + k * 17) % wardrobe.length]!);

describe("recencyPenalty", () => {
  // 40 wears over 50 days, some in the future, one with a garment listed twice, one with no garments.
  const wears: Wear[] = [
    ...Array.from({ length: 40 }, (_, d) => wear(`2026-11-${String(28 - (d % 28)).padStart(2, "0")}`, pickN(d, 3 + (d % 2)).map((i) => i.id))),
    wear("2026-11-20", [wardrobe[3]!.id, wardrobe[3]!.id, wardrobe[9]!.id]),
    wear("2026-11-19", []),
    wear("2026-12-30", pickN(2, 4).map((i) => i.id)),
  ];

  it("gives the plain scan's number, to the bit, for 300 outfits", () => {
    const req = request("2026-11-24", wears);
    for (let k = 0; k < 300; k++) {
      const outfit = pickN(k, 3 + (k % 2));
      expect(recencyPenalty(outfit, req)).toBe(plainScan(outfit, req));
    }
  });

  it("counts a garment the wear lists twice twice, as before", () => {
    const req = request("2026-11-24", wears);
    const outfit = [wardrobe[3]!, wardrobe[9]!];
    expect(recencyPenalty(outfit, req)).toBe(plainScan(outfit, req));
  });

  it("an outfit with no garments is still 'the same outfit' as a wear with none", () => {
    const req = request("2026-11-24", wears);
    expect(recencyPenalty([], req)).toBe(plainScan([], req));
    expect(recencyPenalty([], req)).toBe(-RECENCY.outfit_penalty);
  });

  it("works the ages out again when the same wear list is used for another day", () => {
    const list = [wear("2026-11-20", pickN(1, 3).map((i) => i.id))];
    const outfit = pickN(1, 3);
    const near = request("2026-11-21", list);
    const far = request("2026-12-30", list);
    near.recent_wears = list;
    far.recent_wears = list;
    expect(recencyPenalty(outfit, near)).toBeLessThan(0);
    expect(recencyPenalty(outfit, far)).toBe(plainScan(outfit, far));
    expect(recencyPenalty(outfit, near)).toBe(plainScan(outfit, near));
  });

  it("sees a wear added to the same list in place", () => {
    const req = request("2026-11-24", [wear("2026-11-01", pickN(5, 3).map((i) => i.id))]);
    const outfit = pickN(7, 3);
    expect(recencyPenalty(outfit, req)).toBe(0);
    req.recent_wears.push(wear("2026-11-23", outfit.map((i) => i.id)));
    expect(recencyPenalty(outfit, req)).toBe(plainScan(outfit, req));
    expect(recencyPenalty(outfit, req)).toBeLessThan(0);
  });
});
