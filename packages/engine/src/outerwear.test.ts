import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, OUTERWEAR_C, RAIN } from "./config";
import { generateCandidates } from "./candidates";
import { fitsWeather, hardFilter, outerwearNeeded, slotOf } from "./filters";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const byId = new Map(wardrobe.map((i) => [i.id, i]));

function request(temp_min_c: number, temp_max_c: number, rain_probability = 0, over: Partial<StylingRequest> = {}): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-11-20",
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c, temp_max_c, rain_probability },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
    ...over,
  });
}
const outfits = (req: StylingRequest, items = wardrobe) => generateCandidates(items, req, new Map()).map((c) => c.items.map((p) => byId.get(p.id)!));
const coats = (o: Item[]) => o.filter((i) => slotOf(i) === "outerwear");

describe("a coat when it is needed (Roy, 2026-12-06)", () => {
  it("needed under 10 degrees, and on a rainy day that is not warm", () => {
    const need = (min: number, rain: number) => outerwearNeeded({ temp_min_c: min, temp_max_c: min + 6, rain_probability: rain });
    expect(OUTERWEAR_C.required_below).toBe(10);
    expect([need(5, 0), need(9.9, 0), need(10, 0), need(16, 0)]).toEqual([true, true, false, false]);
    expect([need(16, RAIN.gate), need(16, RAIN.gate - 0.01), need(18.9, 0.9), need(19, 0.9)]).toEqual([true, false, true, false]);
  });

  it("a cold day: every outfit has exactly one coat, over a layer", () => {
    const os = outfits(request(6, 12));
    expect(os.length).toBe(8);
    for (const o of os) {
      expect(coats(o)).toHaveLength(1);
      expect(o.some((i) => slotOf(i) === "layer")).toBe(true);
    }
  });

  it("a dry mild day and a warm rainy day have none, and the slot is empty", () => {
    for (const req of [request(12, 18), request(20, 26, 0.9)]) {
      expect(hardFilter(wardrobe, req).outerwear).toEqual([]);
      expect(outfits(req).some((o) => coats(o).length > 0)).toBe(false);
    }
  });

  it("a mild rainy day: a coat in every outfit, every outfit fits the day", () => {
    const req = request(15, 19, 0.8);
    const os = outfits(req);
    expect(os.length).toBeGreaterThan(0);
    for (const o of os) {
      expect(coats(o)).toHaveLength(1);
      expect(fitsWeather(o, wardrobe, req)).toBe(true);
    }
  });

  it("rain keeps a coat that cannot take it out, unless it is the only one", () => {
    const coat = wardrobe.find((i) => slotOf(i) === "outerwear")!;
    const suede = ItemSchema.parse({ ...coat, id: "suede-coat", tags: { ...coat.tags, material: "suede" } });
    expect(hardFilter([...wardrobe, suede], request(15, 19, 0.9)).outerwear.some((i) => i.id === "suede-coat")).toBe(false);
    expect(hardFilter([...wardrobe, suede], request(15, 19, 0.1)).outerwear).toEqual([]);
    const only = [...wardrobe.filter((i) => slotOf(i) !== "outerwear"), suede];
    expect(hardFilter(only, request(15, 19, 0.9)).outerwear.map((i) => i.id)).toEqual(["suede-coat"]);
  });

  it("no coat in the wardrobe: a cold day still has outfits, without one", () => {
    const os = outfits(request(6, 12), wardrobe.filter((i) => slotOf(i) !== "outerwear"));
    expect(os.length).toBe(8);
    expect(os.some((o) => coats(o).length > 0)).toBe(false);
  });

  it("an anchored coat is in every outfit on a coat day", () => {
    const coat = hardFilter(wardrobe, request(6, 12)).outerwear.at(-1)!;
    const os = outfits(request(6, 12, 0, { anchor_item_id: coat.id }));
    expect(os.length).toBeGreaterThan(0);
    expect(os.every((o) => o.some((i) => i.id === coat.id))).toBe(true);
  });

  it("a formal overcoat may go over a weekday outfit (headroom), a sport jacket does not reach a wedding-level band", () => {
    const admitted = hardFilter(wardrobe, request(6, 12)).outerwear.map((i) => i.tags.formality);
    expect(Math.max(...admitted)).toBeGreaterThan(DEFAULT_CONTEXT_RULES.weekday.formality_range[1] + 1);
  });
});

describe("rain prefers a coat that takes it (2026-12-06)", () => {
  const base = wardrobe.filter((i) => slotOf(i) !== "outerwear");
  const coat = wardrobe.find((i) => slotOf(i) === "outerwear")!;
  const as = (id: string, material: Item["tags"]["material"]): Item => ({ ...coat, id, tags: { ...coat.tags, material } });
  // Two coats that differ only in material; the wool one sorts first by id, so a tie would pick it.
  const wool = as("00000000-0000-4000-8000-0000000000a1", "wool");
  const shell = as("00000000-0000-4000-8000-0000000000b2", "synthetic");
  const pool = [...base, wool, shell];
  const ids = new Map(pool.map((i) => [i.id, i]));
  const coatsOf = (req: StylingRequest) => generateCandidates(pool, req, new Map()).map((c) => c.items.map((p) => ids.get(p.id)!).find((i) => slotOf(i) === "outerwear")!.id);

  it("a rainy mild day: the shell over the wool coat in every outfit", () => {
    const chosen = coatsOf(request(15, 18, 0.9));
    expect(chosen.length).toBe(8);
    expect(new Set(chosen)).toEqual(new Set([shell.id]));
  });

  it("a dry cold day: material changes nothing, the tie goes to the first id", () => {
    expect(new Set(coatsOf(request(5, 9, 0)))).toEqual(new Set([wool.id]));
  });
});
