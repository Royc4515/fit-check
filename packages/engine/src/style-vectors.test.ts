import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type ItemTags, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import ratedJson from "../__fixtures__/rated-outfits.json";
import { DEFAULT_CONTEXT_RULES, DIVERSITY, RAIN } from "./config";
import { generateCandidates } from "./candidates";
import { harmonyParts, hexToLab } from "./color";
import { applyPairUpdates, feedbackUpdates, type Feedback } from "./feedback";
import { hardFilter, slotOf } from "./filters";
import { pairFit, pairHarmony } from "./pairing";
import { withSavedPairs } from "./saved";
import { buildStyleModel, contextFit, outfitVector, scoreOutfit, type PairWeights } from "./scoring";
import { buildTaste, pairKey, pairTaste } from "./taste";
import { styleAffinity, vectorOf } from "./vector";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const NONE: PairWeights = new Map();

let seq = 0;
function garment(tags: Partial<ItemTags> & Pick<ItemTags, "category" | "subcategory">, id = `g${++seq}`): Item {
  return ItemSchema.parse({
    id,
    name: id,
    brand: null,
    tags: {
      color_hex: "#808080",
      color_name: "grey",
      secondary_color_hex: null,
      pattern: "solid",
      material: "cotton",
      fit: "regular",
      sleeve: "long",
      formality: 4,
      seasons: ["transition"],
      temp_min_c: 10,
      temp_max_c: 25,
      modesty_flags: [],
      style_tags: [],
      ...tags,
    },
    status: "active",
    availability: "home",
    source: "photo",
    price: null,
    currency: null,
    purchased_at: null,
    cutout_path: null,
    notes: null,
  });
}

function request(weather: Partial<StylingRequest["weather"]> = {}, context = DEFAULT_CONTEXT_RULES.weekday): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-12-06",
    context,
    weather: { temp_min_c: 14, temp_max_c: 19, rain_probability: 0, ...weather },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
  });
}

const tee = (t: Partial<ItemTags> = {}) => garment({ category: "top", subcategory: "tshirt", sleeve: "short", ...t });
const shirt = (t: Partial<ItemTags> = {}) => garment({ category: "top", subcategory: "button_down", formality: 6, ...t });
const polo = (t: Partial<ItemTags> = {}) => garment({ category: "top", subcategory: "polo", formality: 5, sleeve: "short", ...t });
const knit = (t: Partial<ItemTags> = {}) => garment({ category: "layer", subcategory: "knit", formality: 5, ...t });
const overshirt = (t: Partial<ItemTags> = {}) => garment({ category: "layer", subcategory: "overshirt", formality: 5, ...t });
const chinos = (t: Partial<ItemTags> = {}) => garment({ category: "bottom", subcategory: "chinos", formality: 6, color_hex: "#1C2536", color_name: "navy", ...t });
const sneakers = (t: Partial<ItemTags> = {}) => garment({ category: "shoes", subcategory: "sneakers", color_hex: "#F2F1EC", color_name: "white", material: "leather", ...t });

describe("colour (CIELAB, Ou & Luo 2006)", () => {
  it("converts sRGB hex to CIELAB like the reference values", () => {
    const white = hexToLab("#FFFFFF");
    expect(white.L).toBeCloseTo(100, 1);
    expect(white.C).toBeLessThan(0.01);
    const red = hexToLab("#FF0000");
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 0);
    expect(red.b).toBeCloseTo(67.2, 0);
  });

  it("follows the model's published patterns: same hue at different lightness beats close lightness, blue beats red", () => {
    const navy = hexToLab("#1F2A44");
    const lightBlue = hexToLab("#A9CBE8");
    const denim = hexToLab("#2E4A6E");
    // (a) and (c): a lightness step in one hue is harmonious; nearly equal lightness loses harmony.
    expect(harmonyParts(navy, lightBlue).lightnessGap).toBeGreaterThan(harmonyParts(navy, denim).lightnessGap);
    // (d): blue is the hue most likely to harmonise, red the least.
    expect(harmonyParts(navy, lightBlue).hue).toBeGreaterThan(harmonyParts(hexToLab("#A8323E"), hexToLab("#E3A7B0")).hue);
  });
});

describe("garment vectors", () => {
  it("reads navy, olive and denim as neutrals and a saturated red as a colour", () => {
    expect(vectorOf(chinos()).neutral).toBe(1);
    expect(vectorOf(garment({ category: "bottom", subcategory: "jeans", pattern: "denim", material: "denim", color_hex: "#9FC3DB", color_name: "light_blue" })).neutral).toBeGreaterThan(0.9);
    expect(vectorOf(tee({ color_hex: "#A8323E", color_name: "red" })).neutral).toBe(0);
  });

  it("falls back on the kind's usual style when a garment has no style tags, and the vector sums to 1", () => {
    const v = vectorOf(tee());
    expect(v.style.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(Math.max(...v.style)).toBeGreaterThan(0);
  });

  it("scores the style affinity of one family with itself as 1 and of sport with formal low", () => {
    const formal = vectorOf(chinos({ style_tags: ["formal"] })).style;
    const sport = vectorOf(sneakers({ style_tags: ["sport"] })).style;
    expect(styleAffinity(formal, formal)).toBeCloseTo(1, 9);
    expect(styleAffinity(formal, sport)).toBeLessThan(0.2);
  });
});

describe("pairs: what matters depends on the two slots", () => {
  const score = (a: Item, b: Item) => pairHarmony(vectorOf(a), vectorOf(b))!;

  it("a knit goes over a T-shirt or a collared shirt, not over a polo", () => {
    const k = knit({ color_hex: "#3D4A36", color_name: "olive" });
    expect(score(k, tee({ color_hex: "#F4F4F2", color_name: "white" }))).toBeGreaterThan(score(k, polo({ color_hex: "#F4F4F2", color_name: "white" })));
    expect(score(k, shirt({ color_hex: "#F4F4F2", color_name: "white" }))).toBeGreaterThan(score(k, polo({ color_hex: "#F4F4F2", color_name: "white" })));
  });

  it("an overshirt goes over a T-shirt, not over a button-down", () => {
    const o = overshirt();
    expect(score(o, tee({ color_hex: "#1C1C1C", color_name: "black" }))).toBeGreaterThan(score(o, shirt({ color_hex: "#1C1C1C", color_name: "black" })) + 0.2);
  });

  it("check on check loses to check on solid", () => {
    const check = overshirt({ pattern: "check" });
    expect(pairFit(vectorOf(check), vectorOf(shirt({ pattern: "check" }))).pattern).toBeLessThan(pairFit(vectorOf(check), vectorOf(shirt())).pattern);
  });

  it("hiking trousers and a dress shirt do not belong to one style", () => {
    const hiking = garment({ category: "bottom", subcategory: "trousers", formality: 2, style_tags: ["outdoor", "sport"], color_hex: "#3C3D42", color_name: "grey" });
    const smart = chinos({ style_tags: ["smart_casual", "preppy"] });
    const s = shirt({ color_hex: "#F2F0EA", color_name: "white", style_tags: ["preppy", "smart_casual"] });
    expect(score(s, smart)).toBeGreaterThan(score(s, hiking) + 0.2);
  });

  it("two garments of one slot are not a pair", () => {
    expect(pairHarmony(vectorOf(tee()), vectorOf(shirt()))).toBeNull();
  });
});

describe("the outfit's parts", () => {
  it("context fit is flat inside the band: no formality inside it is 'more right' (PRD 5.2)", () => {
    const req = request();
    const low = [tee({ formality: 3 }), chinos({ formality: 3 }), sneakers({ formality: 3 })];
    const mid = [tee({ formality: 5 }), chinos({ formality: 5 }), sneakers({ formality: 5 })];
    expect(contextFit(low, req)).toBe(1);
    expect(contextFit(mid, req)).toBe(1);
    expect(contextFit([tee({ formality: 9 }), chinos({ formality: 9 }), sneakers({ formality: 9 })], req)).toBe(0);
  });

  it("rain: a canvas shoe and pale trousers cost weather fit; a leather shoe costs nothing", () => {
    const leather = [tee(), chinos(), sneakers()];
    const canvas = [tee(), chinos(), sneakers({ material: "cotton" })];
    const pale = [tee(), chinos({ color_hex: "#F4F1EA", color_name: "white" }), sneakers()];
    const wet = request({ rain_probability: 0.9 });
    expect(outfitVector(leather, wet, NONE).weather).toBeGreaterThan(outfitVector(canvas, wet, NONE).weather);
    expect(outfitVector(leather, wet, NONE).weather).toBeGreaterThan(outfitVector(pale, wet, NONE).weather);
    expect(outfitVector(canvas, request(), NONE).weather).toBe(outfitVector(leather, request(), NONE).weather);
  });

  it("rain past the gate keeps suede and canvas out of the shoes, unless nothing else is left", () => {
    const suede = sneakers({ material: "suede" });
    const leather = sneakers();
    const wet = request({ rain_probability: RAIN.gate });
    expect(hardFilter([suede, leather], wet).shoes.map((i) => i.id)).toEqual([leather.id]);
    expect(hardFilter([suede], wet).shoes.map((i) => i.id)).toEqual([suede.id]);
    expect(hardFilter([suede, leather], request({ rain_probability: RAIN.gate - 0.01 })).shoes).toHaveLength(2);
  });

  it("one clash sinks an outfit that is fine everywhere else (the weakest pair counts extra)", () => {
    const base = [tee({ color_hex: "#F4F4F2", color_name: "white" }), chinos()];
    const good = [...base, sneakers()];
    const clash = [...base, sneakers({ subcategory: "sandals", formality: 1, style_tags: ["sport"] })];
    expect(outfitVector(good, request(), NONE).harmony).toBeGreaterThan(outfitVector(clash, request(), NONE).harmony);
  });
});

describe("taste generalises beyond the exact pairs", () => {
  it("a dislike of a polo under one knit lowers a polo under another knit, shrunk while evidence is thin", () => {
    const p = polo();
    const k1 = knit();
    const k2 = knit();
    const disliked: PairWeights = new Map([[pairKey(p.id, k1.id), -0.1]]);
    const taste = buildTaste([p, k1, k2], disliked);
    expect(pairTaste(taste, p, k1)).toBe(-0.1);
    expect(pairTaste(taste, p, k2)).toBeLessThan(0);
    expect(pairTaste(taste, p, k2)).toBeGreaterThan(-0.1);
  });

  it("ignores pairs that name a garment outside the wardrobe when generalising", () => {
    const p = polo();
    const k = knit();
    const ghost: PairWeights = new Map([[pairKey(p.id, "gone"), -1]]);
    expect(pairTaste(buildTaste([p, k], ghost), p, k)).toBe(0);
  });
});

describe("diversity", () => {
  it("no garment is in more than its slot's share of the candidates while the wardrobe allows it", () => {
    for (const temp of [12, 22]) {
      const out = generateCandidates(wardrobe, request({ temp_min_c: temp, temp_max_c: temp + 6 }), NONE);
      const uses = new Map<string, number>();
      for (const c of out) for (const i of c.items) uses.set(`${i.slot}:${i.id}`, (uses.get(`${i.slot}:${i.id}`) ?? 0) + 1);
      for (const [key, n] of uses) expect(n).toBeLessThanOrEqual(DIVERSITY.max_uses[key.split(":")[0] as keyof typeof DIVERSITY.max_uses]);
    }
  });
});

describe("against the owner's own answers (anonymised, 2026-11)", () => {
  const rated = ratedJson as { items: unknown[]; answers: Array<{ kind: "wear" | "saved"; feedback?: Feedback; favorite?: boolean; item_ids: string[]; context_type: "weekday" | "shabbat" }> };
  const items = rated.items.map((r) => ItemSchema.parse(r));
  const byId = new Map(items.map((i) => [i.id, i]));
  const key = (ids: readonly string[]) => [...ids].sort().join("+");
  const outfits = new Map<string, { label: 0 | 1; ids: string[]; context: "weekday" | "shabbat" }>();
  for (const a of rated.answers) {
    const label = a.kind === "saved" || a.feedback === "worn" ? 1 : 0;
    outfits.set(`${label}${key(a.item_ids)}`, { label, ids: a.item_ids, context: a.context_type });
  }
  const auc = (scored: Array<{ label: 0 | 1; score: number }>) => {
    const pos = scored.filter((s) => s.label === 1);
    const neg = scored.filter((s) => s.label === 0);
    let wins = 0;
    for (const p of pos) for (const n of neg) wins += p.score > n.score ? 1 : p.score === n.score ? 0.5 : 0;
    return wins / (pos.length * neg.length);
  };
  // A dry day inside every piece's range, in the context he answered in: the test is of taste, not of the forecast.
  const score = (o: { ids: string[]; context: "weekday" | "shabbat" }, w: PairWeights) =>
    scoreOutfit(o.ids.map((id) => byId.get(id)!), request({ temp_min_c: 14, temp_max_c: 19 }, DEFAULT_CONTEXT_RULES[o.context]), w, buildStyleModel(items, w)).score;

  it("the styling prior alone, with nothing learned, ranks what he wore or saved above what he rejected", () => {
    // 0.5 is a coin; the engine before the style vectors scored 0.19 on the same outfits (it preferred the rejected).
    expect(auc([...outfits.values()].map((o) => ({ label: o.label, score: score(o, NONE) })))).toBeGreaterThan(0.65);
  });

  it("taste learned from his OTHER answers predicts each held-out one (leave-one-out)", () => {
    const scored = [...outfits.values()].map((o) => {
      let w: PairWeights = new Map();
      for (const a of rated.answers) {
        if (a.kind !== "wear" || key(a.item_ids) === key(o.ids)) continue;
        w = applyPairUpdates(w, feedbackUpdates(a.item_ids, a.feedback!, w));
      }
      const saved = rated.answers.filter((a) => a.kind === "saved" && key(a.item_ids) !== key(o.ids)).map((a) => ({ itemIds: a.item_ids, isFavorite: !!a.favorite }));
      return { label: o.label, score: score(o, withSavedPairs(w, saved)) };
    });
    expect(auc(scored)).toBeGreaterThan(0.8);
  });

  it("every rated garment fills a slot the engine composes", () => {
    expect(items.every((i) => slotOf(i) !== null)).toBe(true);
  });
});
