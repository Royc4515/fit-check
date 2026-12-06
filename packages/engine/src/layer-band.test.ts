import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, LAYER_BAND_C } from "./config";
import { generateCandidates } from "./candidates";
import { fitsWeather, hardFilter, layerBand, slotOf, topWarmAlone } from "./filters";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const byId = new Map(wardrobe.map((i) => [i.id, i]));

function request(temp_min_c: number, temp_max_c: number, over: Partial<StylingRequest> = {}): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-11-20",
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c, temp_max_c, rain_probability: 0 },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
    ...over,
  });
}
const outfits = (req: StylingRequest) => generateCandidates(wardrobe, req, new Map()).map((c) => c.items.map((p) => byId.get(p.id)!));
const layered = (o: Item[]) => o.some((i) => slotOf(i) === "layer");

describe("layer bands (Roy, 2026-12-06: no top layer when it is warm)", () => {
  it("bands by the day's minimum: required below 15, optional to 19, none from 19", () => {
    const band = (min: number) => layerBand({ temp_min_c: min, temp_max_c: min + 8, rain_probability: 0 });
    expect([band(9), band(14.9), band(15), band(18.9), band(19), band(25)]).toEqual(["required", "required", "optional", "optional", "none", "none"]);
    expect(LAYER_BAND_C.none_from).toBe(19);
  });

  it("required: every outfit has a layer", () => {
    const os = outfits(request(10, 17));
    expect(os.length).toBeGreaterThan(0);
    expect(os.every(layered)).toBe(true);
  });

  it("none: no outfit has a layer and none is admitted", () => {
    const req = request(21, 29);
    expect(hardFilter(wardrobe, req).layer).toEqual([]);
    expect(outfits(req).some(layered)).toBe(false);
  });

  it("optional: both kinds are offered, and a top worn alone is warm enough for the morning", () => {
    const req = request(17, 25);
    const os = outfits(req);
    expect(os.some(layered)).toBe(true);
    expect(os.some((o) => !layered(o))).toBe(true);
    for (const o of os.filter((x) => !layered(x))) {
      const top = o.find((i) => slotOf(i) === "top")!;
      expect(topWarmAlone(top, req)).toBe(true);
      expect(fitsWeather(o, wardrobe, req)).toBe(true);
    }
  });

  it("optional: an outfit whose top is too light to go alone fits only with its layer", () => {
    const req = request(15, 22);
    const withLayer = outfits(req).find((o) => layered(o) && !topWarmAlone(o.find((i) => slotOf(i) === "top")!, req));
    // The fixture has light tops under layers on such a day; without one the case is not exercised.
    expect(withLayer).toBeDefined();
    expect(fitsWeather(withLayer!, wardrobe, req)).toBe(true);
    expect(fitsWeather(withLayer!.filter((i) => slotOf(i) !== "layer"), wardrobe, req)).toBe(false);
  });

  it("optional: an anchored layer stays in every outfit", () => {
    const layer = hardFilter(wardrobe, request(17, 25)).layer[0]!;
    const os = outfits(request(17, 25, { anchor_item_id: layer.id }));
    expect(os.length).toBeGreaterThan(0);
    expect(os.every((o) => o.some((i) => i.id === layer.id))).toBe(true);
  });
});
