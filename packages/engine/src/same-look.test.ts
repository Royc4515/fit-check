import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type Slot, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES } from "./config";
import { generateCandidates, isSameLook } from "./candidates";
import { slotOf } from "./filters";
import type { PairWeights } from "./scoring";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const NONE: PairWeights = new Map();
const slotById = new Map<string, Slot>();
for (const item of wardrobe) {
  const slot = slotOf(item);
  if (slot) slotById.set(item.id, slot);
}

function request(weather: StylingRequest["weather"]): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-11-20",
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather,
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
  });
}

const MILD = { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 };
const idsOf = (c: { items: { id: string }[] }) => c.items.map((i) => i.id);

describe("isSameLook", () => {
  const slots = new Map<string, Slot>([
    ["t1", "top"],
    ["t2", "top"],
    ["b1", "bottom"],
    ["b2", "bottom"],
    ["s1", "shoes"],
    ["s2", "shoes"],
    ["l1", "layer"],
  ]);

  it("the same top and trousers is the same look, whatever the shoes and the layer", () => {
    expect(isSameLook(["t1", "b1", "s2", "l1"], ["t1", "b1", "s1"], slots)).toBe(true);
  });

  it("one piece apart is the same look: the look shown before a swap that was then skipped", () => {
    // Skipped: the top swapped to t2. The base with t1 must not come back.
    expect(isSameLook(["t1", "b1", "s1"], ["t2", "b1", "s1"], slots)).toBe(true);
    // A layer added or dropped, everything else shared.
    expect(isSameLook(["t2", "b2", "s1", "l1"], ["t2", "b2", "s1"], slots)).toBe(true);
  });

  it("two pieces apart with a new top or new trousers is a new look", () => {
    expect(isSameLook(["t2", "b1", "s2"], ["t1", "b1", "s1"], slots)).toBe(false);
    expect(isSameLook(["t2", "b2", "s1"], ["t1", "b1", "s1"], slots)).toBe(false);
  });

  it("an answered look with a garment no longer in the wardrobe still counts it as a piece", () => {
    expect(isSameLook(["t1", "b2", "s1"], ["gone", "b1", "s1"], slots)).toBe(false);
  });
});

describe("generateCandidates with today's answered looks", () => {
  const req = request(MILD);

  it("without any answered look the result is exactly as before", () => {
    expect(generateCandidates(wardrobe, req, NONE, [])).toEqual(generateCandidates(wardrobe, req, NONE));
  });

  it("skipping the whole first page still returns a full page of new looks", () => {
    const first = generateCandidates(wardrobe, req, NONE);
    expect(first).toHaveLength(8);
    const answered = first.map(idsOf);
    const next = generateCandidates(wardrobe, req, NONE, answered);
    expect(next).toHaveLength(8);
    for (const c of next) expect(answered.some((ids) => isSameLook(idsOf(c), ids, slotById))).toBe(false);
  });

  it("skip after skip: the top suggestion is never a look already answered, and the page stays full", () => {
    const answered: string[][] = [];
    for (let round = 0; round < 12; round++) {
      const page = generateCandidates(wardrobe, req, NONE, answered);
      expect(page).toHaveLength(8);
      const top = idsOf(page[0]!);
      expect(answered.some((ids) => isSameLook(top, ids, slotById))).toBe(false);
      answered.push(top);
    }
  });

  it("a swapped look that was skipped takes the look before the swap with it", () => {
    const base = generateCandidates(wardrobe, req, NONE)[0]!;
    const top = base.items.find((i) => i.slot === "top")!;
    const other = wardrobe.find((i) => slotOf(i) === "top" && i.id !== top.id && i.status === "active")!;
    const swapped = idsOf(base).map((id) => (id === top.id ? other.id : id));
    const next = generateCandidates(wardrobe, req, NONE, [swapped]);
    expect(next.map((c) => c.outfit_id)).not.toContain(base.outfit_id);
  });
});
