import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type Item, type StylingRequest } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import pairWeightsJson from "../__fixtures__/pair-weights.json";
import { DEFAULT_CONTEXT_RULES, DUEL, FEEDBACK, OUTFIT_FORMALITY_TOLERANCE } from "./config";
import { generateCandidates, outfitFormality } from "./candidates";
import { feedbackUpdates } from "./feedback";
import {
  duelCandidates,
  duelInformation,
  duelKey,
  duelProbability,
  duelRecordsFromRows,
  duelState,
  duelStats,
  duelStatus,
  lookKey,
  nextDuel,
  withDuelPairs,
  type Duel,
  type DuelAnswer,
  type DuelLook,
  type DuelRecord,
} from "./duel";
import { buildStyleModel, pairKey, scoreOutfit, type PairWeights } from "./scoring";
import { buildTaste, offsetKey, pairTaste } from "./taste";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const learned: PairWeights = new Map(
  (pairWeightsJson as Array<{ item_a: string; item_b: string; weight: number }>).map((p) => [pairKey(p.item_a, p.item_b), p.weight])
);
const byId = new Map(wardrobe.map((i) => [i.id, i]));
const everything = new Set(wardrobe.map((i) => i.id));
const TODAY = "2026-11-06";

function request(overrides: Partial<StylingRequest> = {}): StylingRequest {
  return StylingRequestSchema.parse({
    today: TODAY,
    context: DEFAULT_CONTEXT_RULES.weekday,
    weather: { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 },
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
    ...overrides,
  });
}

/** A deterministic stand-in for Math.random. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const look = (itemIds: string[], score = 0.8): DuelLook => ({ itemIds, score });
let n = 0;
const rec = (a: DuelLook, b: DuelLook, answer: DuelAnswer, extra: Partial<DuelRecord> = {}): DuelRecord => ({
  id: `r${n++}`,
  a,
  b,
  answer,
  repeatOf: null,
  answeredOn: TODAY,
  ...extra,
});
const w = (state: { weights: PairWeights }, x: string, y: string) => state.weights.get(pairKey(x, y)) ?? 0;

// Two looks that differ in the top only: t1 vs t2 over the same bottom and shoes.
const A = ["t1", "b", "s"];
const B = ["t2", "b", "s"];

describe("keys", () => {
  it("a look's key ignores the order of its garments, a duel's the side of its looks", () => {
    expect(lookKey(["b", "a", "c"])).toBe(lookKey(["c", "b", "a"]));
    expect(duelKey(A, B)).toBe(duelKey([...B].reverse(), A));
    expect(duelKey(A, B)).not.toBe(duelKey(A, ["t3", "b", "s"]));
  });
});

describe("duelProbability", () => {
  it("is even when the scores are equal and favours the higher score", () => {
    expect(duelProbability(look(A, 0.8), look(B, 0.8))).toBe(0.5);
    expect(duelProbability(look(A, 0.85), look(B, 0.8))).toBeGreaterThan(0.5);
    expect(duelProbability(look(A, 0.85), look(B, 0.8)) + duelProbability(look(B, 0.8), look(A, 0.85))).toBeCloseTo(1, 12);
  });
});

describe("duelState", () => {
  it("with no answers teaches nothing, and the engine's weights are returned as they are", () => {
    const state = duelState([], TODAY);
    expect(state.weights.size).toBe(0);
    expect(state.answered).toBe(0);
    expect(withDuelPairs(learned, state)).toBe(learned);
  });

  it("a choice raises the chosen garment's pairs, lowers the other's, and leaves the shared pairs alone", () => {
    const state = duelState([rec(look(A), look(B), "a")], TODAY);
    expect(w(state, "t1", "b")).toBeGreaterThan(0);
    expect(w(state, "t1", "s")).toBeGreaterThan(0);
    expect(w(state, "t2", "b")).toBeLessThan(0);
    expect(w(state, "t2", "s")).toBeLessThan(0);
    expect(state.weights.has(pairKey("b", "s"))).toBe(false);
    expect(w(state, "t1", "b")).toBeCloseTo(-w(state, "t2", "b"), 12);
  });

  it("an answer against the engine teaches more than one it expected, and none passes one dislike's worth", () => {
    const expected = duelState([rec(look(A, 0.85), look(B, 0.8), "a")], TODAY);
    const surprise = duelState([rec(look(A, 0.85), look(B, 0.8), "b")], TODAY);
    expect(Math.abs(w(surprise, "t2", "b"))).toBeGreaterThan(Math.abs(w(expected, "t1", "b")));
    const extreme = duelState([rec(look(A, 1), look(B, 0), "b")], TODAY);
    expect(w(extreme, "t2", "b")).toBeLessThanOrEqual(DUEL.max_step + 1e-12);
    expect(DUEL.max_step).toBeLessThanOrEqual(Math.abs(FEEDBACK.disliked_pair_delta) + 1e-12);
  });

  it("the same answer again moves the pair less than the first time: a settled pair moves less", () => {
    const once = w(duelState([rec(look(A), look(B), "a")], TODAY), "t1", "b");
    const twice = w(duelState([rec(look(A), look(B), "a"), rec(look(A), look(B), "a")], TODAY), "t1", "b");
    expect(twice - once).toBeGreaterThan(0);
    expect(twice - once).toBeLessThan(once);
  });

  it("skips and repeats teach nothing", () => {
    const first = rec(look(A), look(B), "a");
    const state = duelState([rec(look(A), look(B), "skip"), first, rec(look(B), look(A), "a", { repeatOf: first.id })], TODAY);
    expect(state.answered).toBe(1);
    expect(state.weights).toEqual(duelState([first], TODAY).weights);
  });

  it("an answer counts half after the half-life, and its certainty fades with it", () => {
    const fresh = duelState([rec(look(A), look(B), "a")], TODAY);
    const old = duelState([rec(look(A), look(B), "a", { answeredOn: "2026-08-23" })], TODAY);
    expect(DUEL.half_life_days).toBe(75);
    expect(w(old, "t1", "b")).toBeCloseTo(w(fresh, "t1", "b") / 2, 12);
    expect(old.precision.get(pairKey("t1", "b"))!).toBeLessThan(fresh.precision.get(pairKey("t1", "b"))!);
  });

  it("'neither' lowers every pair of both looks; 'both fine' raises them", () => {
    const neither = duelState([rec(look(A), look(B), "neither")], TODAY);
    const both = duelState([rec(look(A), look(B), "both")], TODAY);
    for (const [x, y] of [["t1", "b"], ["t2", "s"], ["b", "s"]] as const) {
      expect(w(neither, x, y)).toBeLessThan(0);
      expect(w(both, x, y)).toBeGreaterThan(0);
    }
  });

  it("the duel weights ride as offsets: learned weights stay as they were, the sum keeps the same bound", () => {
    const state = duelState([rec(look(A), look(B), "a")], TODAY);
    const base: PairWeights = new Map([[pairKey("t1", "b"), FEEDBACK.max_pair_weight], [pairKey("x", "y"), 0.3]]);
    const merged = withDuelPairs(base, state);
    expect(merged.get(pairKey("t1", "b"))).toBe(FEEDBACK.max_pair_weight);
    expect(merged.get(offsetKey(pairKey("t1", "s")))).toBeCloseTo(w(state, "t1", "s"), 3);
    expect(merged.has(pairKey("t1", "s"))).toBe(false);
    expect(merged.get(pairKey("x", "y"))).toBe(0.3);
    expect(base.has(offsetKey(pairKey("t1", "b")))).toBe(false);
    const t1 = byId.get(wardrobe[0]!.id)!;
    const t2 = byId.get(wardrobe[1]!.id)!;
    const capped = new Map([[pairKey(t1.id, t2.id), FEEDBACK.max_pair_weight], [offsetKey(pairKey(t1.id, t2.id)), 0.1]]);
    expect(pairTaste(buildTaste(wardrobe, capped), t1, t2)).toBe(FEEDBACK.max_pair_weight);
  });

  it("an offset is added to what the engine infers for a pair it never saw, and does not move the averages", () => {
    const [a, b, c] = wardrobe.filter((i) => i.tags.category === "top").slice(0, 1).concat(wardrobe.filter((i) => i.tags.category === "bottom").slice(0, 2));
    const weights: PairWeights = new Map([[pairKey(a!.id, b!.id), 0.4]]);
    const before = buildTaste(wardrobe, weights);
    const inferred = pairTaste(before, a!, c!);
    expect(inferred).toBeGreaterThan(0.05);
    const after = buildTaste(wardrobe, new Map([...weights, [offsetKey(pairKey(a!.id, c!.id)), 0.02]]));
    expect(pairTaste(after, a!, c!)).toBeCloseTo(inferred + 0.02, 10);
    expect(after.items).toEqual(before.items);
    expect(after.kinds).toEqual(before.kinds);
  });
});

describe("duelInformation", () => {
  it("is highest for an even duel about pairs he never answered, and falls once he has", () => {
    const even: Duel = { key: duelKey(A, B), a: look(A, 0.8), b: look(B, 0.8) };
    const lopsided: Duel = { key: duelKey(A, B), a: look(A, 0.95), b: look(B, 0.7) };
    const none = duelState([], TODAY);
    expect(duelInformation(even, none)).toBeGreaterThan(duelInformation(lopsided, none));
    const after = duelState([rec(look(A), look(B), "a")], TODAY);
    expect(duelInformation(even, after)).toBeLessThan(duelInformation(even, none));
  });

  it("is zero for two looks with the same pairs", () => {
    expect(duelInformation({ key: "k", a: look(A), b: look(["s", "b", "t1"]) }, duelState([], TODAY))).toBe(0);
  });
});

describe("duelCandidates on the fixture wardrobe", () => {
  const req = request();
  const duels = duelCandidates(wardrobe, req, learned);

  it("offers duels, each of two different looks, every key once, in key order", () => {
    expect(duels.length).toBeGreaterThan(20);
    const keys = duels.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(keys);
    for (const d of duels) {
      expect(lookKey(d.a.itemIds)).not.toBe(lookKey(d.b.itemIds));
      expect(d.key).toBe(duelKey(d.a.itemIds, d.b.itemIds));
    }
  });

  it("most duels differ in one garment, so the answer is about that garment", () => {
    const oneGarment = duels.filter((d) => d.a.itemIds.filter((id) => !d.b.itemIds.includes(id)).length === 1);
    expect(oneGarment.length).toBeGreaterThan(duels.length / 2);
  });

  it("every look stays inside the day's formality band", () => {
    const [lo, hi] = req.context.formality_range;
    for (const d of duels) {
      for (const l of [d.a, d.b]) {
        const f = outfitFormality(l.itemIds.map((id) => byId.get(id)!));
        expect(f).toBeGreaterThanOrEqual(lo - OUTFIT_FORMALITY_TOLERANCE);
        expect(f).toBeLessThanOrEqual(hi + OUTFIT_FORMALITY_TOLERANCE);
      }
    }
  });

  it("reaches below the top of the list: replacements span the scores the day admits", () => {
    const scores = duels.flatMap((d) => [d.a.score, d.b.score]);
    expect(Math.max(...scores) - Math.min(...scores)).toBeGreaterThan(0.05);
  });

  it("is the same for the same inputs, and what was worn lately does not change it", () => {
    expect(duelCandidates(wardrobe, req, learned)).toEqual(duels);
    const worn = request({ recent_wears: [{ date: "2026-11-05", item_ids: duels[0]!.a.itemIds.slice(), context_key: null }] });
    expect(duelCandidates(wardrobe, worn, learned)).toEqual(duels);
  });
});

describe("nextDuel", () => {
  const duels = duelCandidates(wardrobe, request(), learned);
  const none = duelState([], TODAY);

  it("asks the duel expected to teach the most when it does not explore", () => {
    const next = nextDuel(duels, [], none, () => 0.99, everything)!;
    const best = Math.max(...duels.map((d) => duelInformation(d, none)));
    expect(next.repeatOf).toBeNull();
    expect(duelInformation(next.duel, none)).toBe(best);
  });

  it("puts the looks on random sides", () => {
    const sides = new Set<string>();
    const rand = rng(3);
    for (let i = 0; i < 20; i++) sides.add(lookKey(nextDuel(duels, [], none, rand, everything)!.duel.a.itemIds));
    expect(sides.size).toBeGreaterThan(1);
  });

  it("never asks an answered duel again except as a repeat", () => {
    const records = duels.slice(0, -1).map((d) => rec(d.a, d.b, "skip"));
    const next = nextDuel(duels, records, none, () => 0.99, everything)!;
    expect(next.duel.key).toBe(duels[duels.length - 1]!.key);
    expect(nextDuel(duels, [...records, rec(next.duel.a, next.duel.b, "skip")], none, () => 0.99, everything)).toBeNull();
  });

  it("repeats an earlier decided duel with the sides swapped, once enough are decided, and never twice", () => {
    const decided = duels.slice(0, DUEL.repeat_after).map((d) => rec(d.a, d.b, "a"));
    const next = nextDuel(duels, decided, none, () => 0, everything)!;
    expect(next.repeatOf).toBe(decided[0]!.id);
    expect(next.duel.a).toEqual(decided[0]!.b);
    expect(next.duel.b).toEqual(decided[0]!.a);
    const again = nextDuel(duels, [...decided, rec(next.duel.a, next.duel.b, "b", { repeatOf: decided[0]!.id })], none, () => 0, everything)!;
    expect(again.repeatOf).toBe(decided[1]!.id);
    expect(nextDuel(duels, decided.slice(0, -1), none, () => 0, everything)!.repeatOf).toBeNull();
  });

  it("does not repeat a duel the day would no longer offer (another season's looks)", () => {
    const decided = duels.slice(0, DUEL.repeat_after).map((d) => rec(d.a, d.b, "a"));
    const winter = duelCandidates(wardrobe, request({ weather: { temp_min_c: 4, temp_max_c: 11, rain_probability: 0.7 } }), learned);
    const winterLooks = new Set(winter.flatMap((d) => [lookKey(d.a.itemIds), lookKey(d.b.itemIds)]));
    const stale = decided.filter((r) => !winterLooks.has(lookKey(r.a.itemIds)) || !winterLooks.has(lookKey(r.b.itemIds)));
    expect(stale.length).toBe(decided.length);
    expect(nextDuel(winter, decided, none, () => 0, everything)!.repeatOf).toBeNull();
  });

  it("does not repeat a duel whose garments are not available today", () => {
    const decided = duels.slice(0, DUEL.repeat_after).map((d) => rec(d.a, d.b, "a"));
    const away = new Set([...everything].filter((id) => !decided.some((r) => r.a.itemIds.includes(id))));
    expect(nextDuel(duels, decided, none, () => 0, away)!.repeatOf).toBeNull();
  });
});

describe("duelStatus", () => {
  const some = (k: number) => duelState(Array.from({ length: k }, () => rec(look(A), look(B), "a")), TODAY);

  it("pauses after a sitting's worth of answers", () => {
    expect(duelStatus(1, some(0), DUEL.session_pause)).toBe("pause");
    expect(duelStatus(1, some(0), DUEL.session_pause - 1)).toBe("continue");
  });

  it("is settled only once enough answers taught something and nothing left would teach much", () => {
    const low = DUEL.settle_information / 2;
    expect(duelStatus(low, some(DUEL.min_answers - 1), 3)).toBe("continue");
    expect(duelStatus(low, some(DUEL.min_answers), 3)).toBe("settled");
    expect(duelStatus(DUEL.settle_information * 2, some(DUEL.min_answers), 3)).toBe("continue");
    expect(duelStatus(0, some(0), 0)).toBe("exhausted");
    expect(duelStatus(0, some(DUEL.min_answers - 1), 3)).toBe("exhausted");
    expect(duelStatus(0, some(DUEL.min_answers), 3)).toBe("settled");
  });
});

describe("duelStats", () => {
  it("measures consistency on repeats and the start-side habit", () => {
    const r1 = rec(look(A), look(B), "a");
    const r2 = rec(look(A), look(["t3", "b", "s"]), "b");
    const agree = rec(look(B), look(A), "b", { repeatOf: r1.id });
    const disagree = rec(look(["t3", "b", "s"]), look(A), "b", { repeatOf: r2.id });
    expect(duelStats([r1, r2])).toEqual({ repeats: 0, agreed: 0, consistency: null, startSide: 0.5 });
    const stats = duelStats([r1, r2, agree, disagree, rec(look(A), look(B), "skip", { repeatOf: r1.id })]);
    expect(stats.repeats).toBe(2);
    expect(stats.agreed).toBe(1);
    expect(stats.consistency).toBe(0.5);
    expect(stats.startSide).toBe(0.25);
  });
});

describe("an answer over a wear history (review, 2026-12-19)", () => {
  // A plausible history: the day's best looks for three forecasts, each worn three times. Most pairs a duel is about
  // then have an inferred taste and no exact weight, which is where a duel weight used to replace instead of add.
  const history: PairWeights = new Map(learned);
  for (const weather of [
    { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 },
    { temp_min_c: 9, temp_max_c: 15, rain_probability: 0.2 },
    { temp_min_c: 22, temp_max_c: 31, rain_probability: 0 },
  ]) {
    for (const c of generateCandidates(wardrobe, request({ weather }), history)) {
      for (let k = 0; k < 3; k++) for (const u of feedbackUpdates(c.items.map((i) => i.id), "worn", history)) history.set(pairKey(u.a, u.b), u.weight);
    }
  }
  const req = request();
  const scoreWith = (weights: PairWeights, ids: readonly string[]) =>
    scoreOutfit(ids.map((id) => byId.get(id)!), req, weights, buildStyleModel(wardrobe, weights)).score;
  const duels = duelCandidates(wardrobe, req, history);

  it("choosing a look widens its lead, and never lowers it when the two looks have as many garments", () => {
    expect(duels.length).toBeGreaterThan(20);
    for (const d of duels) {
      const after = withDuelPairs(history, duelState([rec(d.a, d.b, "a")], TODAY));
      const lead = scoreWith(history, d.a.itemIds) - scoreWith(history, d.b.itemIds);
      expect(scoreWith(after, d.a.itemIds) - scoreWith(after, d.b.itemIds)).toBeGreaterThanOrEqual(lead - 1e-9);
      if (d.a.itemIds.length === d.b.itemIds.length) expect(scoreWith(after, d.a.itemIds)).toBeGreaterThanOrEqual(scoreWith(history, d.a.itemIds) - 1e-9);
    }
  });

  it("'both fine' lowers neither look", () => {
    for (const d of duels) {
      const after = withDuelPairs(history, duelState([rec(d.a, d.b, "both")], TODAY));
      for (const l of [d.a, d.b]) expect(scoreWith(after, l.itemIds)).toBeGreaterThanOrEqual(scoreWith(history, l.itemIds) - 1e-9);
    }
  });
});

describe("a simulated owner", () => {
  it("whose taste the engine does not know teaches it in one sitting", () => {
    const req = request();
    const tops = wardrobe.filter((i) => i.tags.category === "top").map((i) => i.id);
    const loved = new Set(tops.slice(0, 6));
    const secret = (ids: readonly string[]) => ids.filter((id) => loved.has(id)).length * 0.08;
    const rand = rng(7);
    const noise = rng(11);
    const records: DuelRecord[] = [];
    for (let i = 0; i < DUEL.session_pause; i++) {
      const state = duelState(records, TODAY);
      const next = nextDuel(duelCandidates(wardrobe, req, withDuelPairs(learned, state)), records, state, rand, everything);
      if (!next) break;
      const { a, b } = next.duel;
      const ua = a.score + secret(a.itemIds) + (noise() - 0.5) * 0.06;
      const ub = b.score + secret(b.itemIds) + (noise() - 0.5) * 0.06;
      records.push(rec(a, b, ua > ub ? "a" : "b", { repeatOf: next.repeatOf }));
    }
    const state = duelState(records, TODAY);
    let lovedSum = 0;
    let lovedCount = 0;
    let otherSum = 0;
    let otherCount = 0;
    for (const [key, weight] of state.weights) {
      if (key.split("|").some((id) => loved.has(id))) {
        lovedSum += weight;
        lovedCount++;
      } else {
        otherSum += weight;
        otherCount++;
      }
    }
    expect(lovedCount).toBeGreaterThan(0);
    expect(lovedSum / lovedCount).toBeGreaterThan(0);
    expect(lovedSum / lovedCount).toBeGreaterThan(otherCount === 0 ? 0 : otherSum / otherCount);
  });
});

describe("duelRecordsFromRows", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "r1",
    mode: "duel",
    look_a: ["t1", "b", "s"],
    look_b: ["t2", "b", "s"],
    score_a: "0.8123",
    score_b: 0.79,
    answer: "a",
    repeat_of: null,
    answered_on: "2026-12-19",
    ...over,
  });

  it("turns rows into records in the order given, numeric strings read as numbers", () => {
    const { records, skipped } = duelRecordsFromRows([row(), row({ id: "r2", answer: "both", repeat_of: "r1" })]);
    expect(skipped).toBe(0);
    expect(records).toEqual([
      { id: "r1", a: { itemIds: ["t1", "b", "s"], score: 0.8123 }, b: { itemIds: ["t2", "b", "s"], score: 0.79 }, answer: "a", repeatOf: null, answeredOn: "2026-12-19" },
      { id: "r2", a: { itemIds: ["t1", "b", "s"], score: 0.8123 }, b: { itemIds: ["t2", "b", "s"], score: 0.79 }, answer: "both", repeatOf: "r1", answeredOn: "2026-12-19" },
    ]);
  });

  it("leaves out swipe rows quietly and counts malformed duel rows", () => {
    const { records, skipped } = duelRecordsFromRows([row({ mode: "swipe", look_b: null, score_b: null, answer: "yes" }), row({ answer: "maybe" }), row({ id: "ok" })]);
    expect(records.map((r) => r.id)).toEqual(["ok"]);
    expect(skipped).toBe(1);
  });
});
