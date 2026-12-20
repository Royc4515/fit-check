import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type CandidateOutfit, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import pairWeightsJson from "../__fixtures__/pair-weights.json";
import { DEFAULT_CONTEXT_RULES, FEEDBACK, FUSION_WEIGHTS, TASTE } from "./config";
import { generateCandidates } from "./candidates";
import { hardFilter } from "./filters";
import { savedPairBonus, withSavedPairs, type SavedOutfitSignal } from "./saved";
import { buildStyleModel, pairKey, pairScore, scoreOutfit, type PairWeights } from "./scoring";
import { swapOptions } from "./swap";
import { buildTaste, offsetKey, pairTaste } from "./taste";
import { duelState, withDuelPairs } from "./duel";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const weights: PairWeights = new Map(
  (pairWeightsJson as Array<{ item_a: string; item_b: string; weight: number }>).map((p) => [pairKey(p.item_a, p.item_b), p.weight])
);
const byId = new Map(wardrobe.map((i) => [i.id, i]));

function request(overrides: Partial<StylingRequest> = {}): StylingRequest {
  return StylingRequestSchema.parse({
    today: "2026-11-06",
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
    ...overrides,
  });
}

const ids = (c: CandidateOutfit) => c.items.map((i) => i.id);
const saved = (c: CandidateOutfit | string[], isFavorite = false): SavedOutfitSignal => ({
  itemIds: Array.isArray(c) ? c : ids(c),
  isFavorite,
});

describe("config", () => {
  it("a favourite counts more than a save, a save more than one wear, all under the bound", () => {
    expect(FEEDBACK.favorite_pair_delta).toBeGreaterThan(FEEDBACK.saved_pair_delta);
    expect(FEEDBACK.saved_pair_delta).toBeGreaterThan(FEEDBACK.worn_pair_delta);
    expect(FEEDBACK.favorite_pair_delta).toBeLessThan(FEEDBACK.max_pair_weight);
  });
});

describe("savedPairBonus", () => {
  it("gives every unordered pair of one saved outfit the saved delta", () => {
    const bonus = savedPairBonus([saved(["a", "b", "c"])]);
    expect([...bonus.entries()].sort()).toEqual([
      [pairKey("a", "b"), FEEDBACK.saved_pair_delta],
      [pairKey("a", "c"), FEEDBACK.saved_pair_delta],
      [pairKey("b", "c"), FEEDBACK.saved_pair_delta],
    ]);
  });

  it("a favourite gets the favourite delta instead of the saved one, not both", () => {
    const bonus = savedPairBonus([saved(["a", "b"], true)]);
    expect(bonus.get(pairKey("a", "b"))).toBe(FEEDBACK.favorite_pair_delta);
  });

  it("a pair in several saved outfits takes the largest single bonus, not the sum", () => {
    const near = [saved(["a", "b", "s1"]), saved(["a", "b", "s2"]), saved(["a", "b", "s3"])];
    expect(savedPairBonus(near).get(pairKey("a", "b"))).toBe(FEEDBACK.saved_pair_delta);
    const withFav = [...near, saved(["a", "b", "s4"], true)];
    expect(savedPairBonus(withFav).get(pairKey("a", "b"))).toBe(FEEDBACK.favorite_pair_delta);
    // Order does not matter: the favourite first gives the same.
    expect(savedPairBonus([...withFav].reverse()).get(pairKey("a", "b"))).toBe(FEEDBACK.favorite_pair_delta);
  });

  it("ignores duplicate ids and outfits with fewer than two garments", () => {
    expect(savedPairBonus([saved(["a", "a"]), saved(["b"]), saved([])]).size).toBe(0);
    expect(savedPairBonus([saved(["a", "b", "a"])]).size).toBe(1);
  });
});

describe("withSavedPairs", () => {
  it("returns the same map for no saved outfits, an empty list, or outfits with no pairs", () => {
    expect(withSavedPairs(weights, undefined)).toBe(weights);
    expect(withSavedPairs(weights, [])).toBe(weights);
    expect(withSavedPairs(weights, [saved(["105"])])).toBe(weights);
  });

  /** The pair taste the engine scores with for two fixture garments under `w`. */
  const tasteOf = (w: PairWeights, a: Item, b: Item) => pairTaste(buildTaste(wardrobe, w), a, b);
  const [ta, tb, tc] = wardrobe.filter((i) => i.status === "active").slice(0, 3) as [Item, Item, Item];

  it("adds the bonus on top of the learned weight as an offset, and never mutates the input", () => {
    const learned: PairWeights = new Map([[pairKey(ta.id, tb.id), 0.3]]);
    const out = withSavedPairs(learned, [saved([ta.id, tb.id, tc.id], true)]);
    // The learned weight itself stays as stored; the bonus rides beside it.
    expect(out.get(pairKey(ta.id, tb.id))).toBe(0.3);
    expect(out.get(offsetKey(pairKey(ta.id, tb.id)))).toBe(FEEDBACK.favorite_pair_delta);
    expect(out.has(pairKey(ta.id, tc.id))).toBe(false);
    expect(tasteOf(out, ta, tb)).toBeCloseTo(0.5, 10);
    expect(tasteOf(out, ta, tc) - tasteOf(learned, ta, tc)).toBeCloseTo(FEEDBACK.favorite_pair_delta, 10);
    expect(learned.get(pairKey(ta.id, tb.id))).toBe(0.3);
    expect(learned.size).toBe(1);
  });

  it("is bounded after the addition: worn and saved together never pass the bound wears alone have", () => {
    const learned: PairWeights = new Map([
      [pairKey(ta.id, tb.id), 0.95],
      [pairKey(ta.id, tc.id), 1],
    ]);
    const out = withSavedPairs(learned, [saved([ta.id, tb.id, tc.id], true)]);
    expect(tasteOf(out, ta, tb)).toBe(FEEDBACK.max_pair_weight);
    expect(tasteOf(out, ta, tc)).toBe(FEEDBACK.max_pair_weight);
  });

  it("a disliked pair inside a saved outfit is softened, not flipped", () => {
    const learned: PairWeights = new Map([[pairKey(ta.id, tb.id), -0.5]]);
    expect(tasteOf(withSavedPairs(learned, [saved([ta.id, tb.id])]), ta, tb)).toBeCloseTo(-0.4, 10);
  });

  // The bug of 2026-12-20: the bonus was written as the pair's exact weight, so a pair never worn together read 0.1
  // instead of the higher taste the engine inferred from the top's other wears, and saving lowered the outfit.
  it("raises a pair the engine only inferred, never replaces it, and leaves the averages alone", () => {
    const top = wardrobe.find((i) => i.tags.category === "top" && i.status === "active")!;
    const sub = wardrobe.filter((i) => i.tags.category === "bottom" && i.status === "active").map((i) => i.tags.subcategory);
    const kind = sub.find((k) => sub.filter((x) => x === k).length >= 4)!;
    const [b1, b2, b3, never] = wardrobe.filter((i) => i.tags.subcategory === kind && i.status === "active") as [Item, Item, Item, Item];
    const learned: PairWeights = new Map([b1, b2, b3].map((b) => [pairKey(top.id, b.id), 0.6]));
    const before = buildTaste(wardrobe, learned);
    const inferred = pairTaste(before, top, never);
    // The case that broke: what the engine infers is more than the bonus alone.
    expect(inferred).toBeGreaterThan(FEEDBACK.saved_pair_delta);
    for (const fav of [false, true]) {
      const delta = fav ? FEEDBACK.favorite_pair_delta : FEEDBACK.saved_pair_delta;
      const after = buildTaste(wardrobe, withSavedPairs(learned, [saved([top.id, never.id], fav)]));
      expect(pairTaste(after, top, never)).toBeCloseTo(inferred + delta, 10);
      expect(after.items).toEqual(before.items);
      expect(after.kinds).toEqual(before.kinds);
      // A pair outside the saved outfit is exactly as before.
      expect(pairTaste(after, top, b1)).toBe(pairTaste(before, top, b1));
    }
  });

  it("composes with the duels' offsets in either order", () => {
    const duels = duelState(
      [{ id: "r1", a: { itemIds: [ta.id, tb.id], score: 0.8 }, b: { itemIds: [ta.id, tc.id], score: 0.8 }, answer: "a", repeatOf: null, answeredOn: "2026-11-05" }],
      "2026-11-06"
    );
    const list = [saved([ta.id, tb.id, tc.id])];
    const savedThenDuels = withDuelPairs(withSavedPairs(weights, list), duels);
    const duelsThenSaved = withSavedPairs(withDuelPairs(weights, duels), list);
    expect(duelsThenSaved).toEqual(savedThenDuels);
    const k = offsetKey(pairKey(ta.id, tb.id));
    expect(savedThenDuels.get(k)).toBeCloseTo((withDuelPairs(weights, duels).get(k) ?? 0) + FEEDBACK.saved_pair_delta, 3);
  });
});

describe("saved outfits on the fixture wardrobe", () => {
  const req = request();
  const before = generateCandidates(wardrobe, req, weights);

  it("no saved outfits or an empty list: the same candidates and scores as before, to the byte", () => {
    expect(JSON.stringify(generateCandidates(wardrobe, req, withSavedPairs(weights, undefined)))).toBe(JSON.stringify(before));
    expect(JSON.stringify(generateCandidates(wardrobe, req, withSavedPairs(weights, [])))).toBe(JSON.stringify(before));
    const shabbat = request({ context: DEFAULT_CONTEXT_RULES.shabbat });
    expect(JSON.stringify(generateCandidates(wardrobe, shabbat, withSavedPairs(weights, [])))).toBe(
      JSON.stringify(generateCandidates(wardrobe, shabbat, weights))
    );
  });

  it("raises an outfit measurably and monotonically: favourite >= saved >= none", () => {
    const last = before.at(-1)!;
    const items = ids(last).map((id) => byId.get(id)!);
    const withSaved = withSavedPairs(weights, [saved(last)]);
    const withFav = withSavedPairs(weights, [saved(last, true)]);
    // Scored against the wardrobe's style model, as generateCandidates scores it.
    const score = (w: PairWeights) => scoreOutfit(items, req, w, buildStyleModel(wardrobe, w)).score;

    // No pair of it was learned before, so every pair gets exactly the delta, the mean pair weight is the delta, and
    // the score moves by tanh(delta * gain) / 2 * taste's share (taste -1..1 is mapped to 0..1).
    expect(pairScore(items, weights)).toBe(0);
    expect(score(withSaved) - score(weights)).toBeCloseTo((Math.tanh(FEEDBACK.saved_pair_delta * TASTE.gain) / 2) * FUSION_WEIGHTS.taste, 6);
    expect(score(withFav) - score(weights)).toBeCloseTo((Math.tanh(FEEDBACK.favorite_pair_delta * TASTE.gain) / 2) * FUSION_WEIGHTS.taste, 6);

    // Among the candidates the LOOK moves up: its top and bottom, with the saved shoes or with ones that suit the day
    // better (a candidate never repeats a top and bottom, so the closest sibling may stand for the saved outfit).
    const look = (c: CandidateOutfit) => c.items.filter((i) => i.slot === "top" || i.slot === "bottom").map((i) => i.id).sort().join("+");
    const lookRank = (out: CandidateOutfit[]) => {
      const i = out.findIndex((c) => look(c) === look(last));
      return i === -1 ? Infinity : i;
    };
    const asSaved = generateCandidates(wardrobe, req, withSaved);
    const asFav = generateCandidates(wardrobe, req, withFav);
    expect(lookRank(asSaved)).toBeLessThanOrEqual(lookRank(before));
    expect(lookRank(asFav)).toBeLessThanOrEqual(lookRank(asSaved));
    // Measurably: the favourite moves the last of eight up.
    expect(lookRank(asFav)).toBeLessThan(lookRank(before));
  });

  it("is deterministic and does not depend on the order of the saved list or the wardrobe", () => {
    const list = [saved(before[3]!), saved(before[5]!, true), saved(before[7]!)];
    const a = generateCandidates(wardrobe, req, withSavedPairs(weights, list));
    const b = generateCandidates([...wardrobe].reverse(), req, withSavedPairs(weights, [...list].reverse()));
    expect(b).toEqual(a);
  });

  it("raises the pair inside other outfits too: a saved outfit acts through its pairs", () => {
    const first = before[0]!;
    const top = first.items.find((i) => i.slot === "top")!.id;
    const bottom = first.items.find((i) => i.slot === "bottom")!.id;
    // A saved outfit of the top and bottom with some shoe; every candidate holding that top and bottom gains.
    const out = generateCandidates(wardrobe, req, withSavedPairs(weights, [saved([top, bottom, "no-such-shoe"], true)]));
    const same = out.find((c) => c.outfit_id === first.outfit_id)!;
    expect(same.breakdown.pair_weight).toBeGreaterThan(first.breakdown.pair_weight);
  });

  it("an id that is not in the wardrobe is ignored without throwing", () => {
    const real = before.at(-1)!;
    const withGhost = [saved([...ids(real), "deleted-garment"], true)];
    const withoutGhost = [saved([...ids(real)], true)];
    expect(() => generateCandidates(wardrobe, req, withSavedPairs(weights, withGhost))).not.toThrow();
    expect(generateCandidates(wardrobe, req, withSavedPairs(weights, withGhost))).toEqual(
      generateCandidates(wardrobe, req, withSavedPairs(weights, withoutGhost))
    );
    const allGhosts = [saved(["gone-1", "gone-2", "gone-3"], true)];
    expect(generateCandidates(wardrobe, req, withSavedPairs(weights, allGhosts))).toEqual(before);
  });
});

describe("a saved outfit never beats a rule", () => {
  /** A favourite of exactly these garments, saved as many times as it takes. */
  const favourite = (itemIds: string[]) => withSavedPairs(weights, [saved(itemIds, true), saved(itemIds)]);
  const offered = (out: CandidateOutfit[], id: string) => out.some((c) => c.items.some((i) => i.id === id));

  it("weather: a garment the day rules out is not offered, however favourite", () => {
    const hot = request({ weather: { temp_min_c: 27, temp_max_c: 35, rain_probability: 0 } });
    const cold = request({ weather: { temp_min_c: 8, temp_max_c: 14, rain_probability: 0.4 } });
    // A favourite made for a cold day: its layer (and anything else too warm) is gone on a hot one.
    const coldOutfit = generateCandidates(wardrobe, cold, weights)[0]!;
    const passHot = new Set(Object.values(hardFilter(wardrobe, hot)).flat().map((i) => i.id));
    const ruledOut = ids(coldOutfit).filter((id) => !passHot.has(id));
    expect(ruledOut.length).toBeGreaterThan(0);
    const out = generateCandidates(wardrobe, hot, favourite(ids(coldOutfit)));
    expect(out.length).toBeGreaterThan(0);
    for (const id of ruledOut) expect(offered(out, id)).toBe(false);
  });

  it("context: a favourite weekday outfit with sneakers and jeans brings neither back on Shabbat", () => {
    const sneakers = wardrobe.find((i) => i.tags.subcategory === "sneakers" && i.status === "active")!;
    const jeans = wardrobe.find((i) => i.tags.subcategory === "jeans" && i.status === "active")!;
    const shirt = wardrobe.find((i) => i.tags.subcategory === "button_down" && i.status === "active")!;
    const shabbat = request({ context: DEFAULT_CONTEXT_RULES.shabbat });
    const out = generateCandidates(wardrobe, shabbat, favourite([shirt.id, jeans.id, sneakers.id]));
    expect(out.length).toBeGreaterThan(0);
    expect(offered(out, sneakers.id)).toBe(false);
    expect(offered(out, jeans.id)).toBe(false);
    for (const c of out) {
      expect(c.items.every((i) => !["sneakers", "sandals", "jeans", "shorts"].includes(i.subcategory))).toBe(true);
    }
  });

  it("laundry and location: a favourite garment that is not at home is not offered, in candidates or swaps", () => {
    const fav = before0();
    const top = fav.items.find((i) => i.slot === "top")!.id;
    const away = wardrobe.map((i) => (i.id === top ? { ...i, availability: "laundry" as const } : i));
    const w = favourite(ids(fav));
    const out = generateCandidates(away, request(), w);
    expect(offered(out, top)).toBe(false);
    const current = out[0]!.items.map((i) => byId.get(i.id)!);
    expect(swapOptions(away, request(), w, current, "top", 10).map((i) => i.id)).not.toContain(top);
  });

  it("worn recently: a favourite outfit worn yesterday is not the first suggestion", () => {
    const fav = before0();
    const w = favourite(ids(fav));
    expect(generateCandidates(wardrobe, request(), w)[0]!.outfit_id).toBe(fav.outfit_id);
    const wornYesterday = request({ recent_wears: [{ date: "2026-11-05", item_ids: ids(fav), context_key: null }] });
    expect(generateCandidates(wardrobe, wornYesterday, w)[0]!.outfit_id).not.toBe(fav.outfit_id);
  });

  it("no repeat: a favourite worn on one of the last three dates is not offered for a date at all", () => {
    const date = request({ context: DEFAULT_CONTEXT_RULES.date });
    const fav = generateCandidates(wardrobe, date, weights)[0]!;
    const w = favourite(ids(fav));
    const lastDate = request({
      context: DEFAULT_CONTEXT_RULES.date,
      recent_wears: [{ date: "2026-10-01", item_ids: ids(fav), context_key: null, context_type: "date" }],
    });
    const out = generateCandidates(wardrobe, lastDate, w);
    expect(out.length).toBeGreaterThan(0);
    expect(out.some((c) => c.outfit_id === fav.outfit_id)).toBe(false);
  });

  it("the bonus is too small to outweigh one garment worn yesterday", () => {
    const fav = before0();
    const items = ids(fav).map((id) => byId.get(id)!);
    const w = favourite(ids(fav));
    const gain = scoreOutfit(items, request(), w).score - scoreOutfit(items, request(), weights).score;
    const oneWorn = request({ recent_wears: [{ date: "2026-11-05", item_ids: [ids(fav)[0]!], context_key: null }] });
    const loss = scoreOutfit(items, request(), weights).score - scoreOutfit(items, oneWorn, weights).score;
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(loss);
    // Every pair of the outfit reads the favourite's bonus over what the engine believed before.
    const model0 = buildStyleModel(wardrobe, weights);
    const model1 = buildStyleModel(wardrobe, w);
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        expect(model1.pairTaste(items[i]!, items[j]!) - model0.pairTaste(items[i]!, items[j]!)).toBeCloseTo(FEEDBACK.favorite_pair_delta, 6);
      }
    }
  });
});

/** The engine's own first weekday suggestion on the fixture, with no saved outfits. */
function before0(): CandidateOutfit {
  return generateCandidates(wardrobe, request(), weights)[0]!;
}
