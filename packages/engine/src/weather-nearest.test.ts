import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest, type Subcategory } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, WEATHER_NEAREST, WEATHER_SLACK } from "./config";
import { generateCandidates } from "./candidates";
import { fitsWeather, hardFilter, slotOf } from "./filters";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const template = wardrobe.find((i) => slotOf(i) === "shoes")!;

/** A weekday-formality shoe with its own rated range; everything else from a fixture shoe. */
function shoe(id: string, subcategory: Subcategory, temp_min_c: number, temp_max_c: number, formality = 4): Item {
  return ItemSchema.parse({
    ...template,
    id,
    tags: { ...template.tags, subcategory, temp_min_c, temp_max_c, formality, material: "leather" },
  });
}

// The real wardrobe on 2026-12-21 (Tel Aviv, feels like 3-19C): the boots are too warm for the afternoon, every
// sneaker too cold for the morning, the dress shoes above the weekday band. The screen said no outfit at all.
const BOOTS = shoe("00000000-0000-4000-8000-00000000b001", "boots", -5, 15, 2);
const SNEAKERS = shoe("00000000-0000-4000-8000-00000000b002", "sneakers", 10, 30);
const RUNNERS = shoe("00000000-0000-4000-8000-00000000b003", "sneakers", 10, 30);
const CANVAS = shoe("00000000-0000-4000-8000-00000000b004", "sneakers", 12, 30);
const SANDALS = shoe("00000000-0000-4000-8000-00000000b005", "sandals", -10, 40);
const DERBY = shoe("00000000-0000-4000-8000-00000000b006", "dress_shoes", 0, 38, 9);
const WINTER = [BOOTS, SNEAKERS, RUNNERS, CANVAS, SANDALS, DERBY];

const noShoes = wardrobe.filter((i) => slotOf(i) !== "shoes");
const pool = (shoes: Item[]) => [...noShoes, ...shoes];

function request(temp_min_c: number, temp_max_c: number): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-12-21",
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c, temp_max_c, rain_probability: 0 },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
  });
}
const WIDE = request(3, 19);
const ids = (items: Item[]) => items.map((i) => i.id).sort();

describe("a base slot is never emptied by the weather (2026-12-21: no outfit on a 3-19C day)", () => {
  it("no shoe covers the day, so the ones that miss it by the least are offered", () => {
    // Boots miss the afternoon by 19 - 15 - 2 = 2; the sneakers miss the morning by 10 - 4 - 3 = 3, inside the band.
    expect(WEATHER_SLACK).toEqual({ cold_c: 4, warm_c: 2 });
    expect(WEATHER_NEAREST.band_c).toBe(2);
    expect(ids(hardFilter(pool(WINTER), WIDE).shoes)).toEqual(ids([BOOTS, SNEAKERS, RUNNERS]));
  });

  it("the day gets its outfits, and each fits the weather it was drawn for", () => {
    const items = pool(WINTER);
    const byId = new Map(items.map((i) => [i.id, i]));
    const candidates = generateCandidates(items, WIDE, new Map());
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      const outfit = c.items.map((p) => byId.get(p.id)!);
      expect(outfit.some((i) => slotOf(i) === "shoes")).toBe(true);
      expect(fitsWeather(outfit, items, WIDE)).toBe(true);
    }
  });

  it("the fallback never brings back a warm-day-only shoe or one the context forbids", () => {
    const shoes = hardFilter(pool(WINTER), WIDE).shoes;
    expect(shoes.some((s) => s.id === SANDALS.id)).toBe(false);
    expect(shoes.some((s) => s.id === DERBY.id)).toBe(false);
    // Only sandals and dress shoes: nothing is offered, as before.
    expect(hardFilter(pool([SANDALS, DERBY]), WIDE).shoes).toEqual([]);
  });

  it("one shoe that covers the whole day wins over any number that nearly do", () => {
    const fits = shoe("00000000-0000-4000-8000-00000000b007", "sneakers", 5, 25);
    expect(ids(hardFilter(pool([...WINTER, fits]), WIDE).shoes)).toEqual([fits.id]);
  });

  it("a fallback shoe is wrong once the pool has a shoe that fits", () => {
    const outfitWith = (s: Item) => [...generateCandidates(pool(WINTER), WIDE, new Map())[0]!.items]
      .map((p) => pool(WINTER).find((i) => i.id === p.id)!)
      .map((i) => (slotOf(i) === "shoes" ? s : i));
    const fits = shoe("00000000-0000-4000-8000-00000000b007", "sneakers", 5, 25);
    expect(fitsWeather(outfitWith(SNEAKERS), pool(WINTER), WIDE)).toBe(true);
    expect(fitsWeather(outfitWith(SNEAKERS), pool([...WINTER, fits]), WIDE)).toBe(false);
    // Missing the day by more than the band is wrong even when nothing fits.
    expect(fitsWeather(outfitWith(CANVAS), pool(WINTER), WIDE)).toBe(false);
  });
});
