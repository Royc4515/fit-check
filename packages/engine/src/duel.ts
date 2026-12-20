import { DuelAnswerRowSchema, type Item, type Slot, type StylingRequest } from "@fit-check/schema";
import { DUEL, OUTFIT_FORMALITY_TOLERANCE } from "./config";
import { generateCandidates, outfitFormality } from "./candidates";
import { hardFilter, layerBand, slotOf, topWarmAlone } from "./filters";
import { buildStyleModel, pairKey, scoreOutfit, type PairWeights } from "./scoring";
import { offsetKey } from "./taste";

/**
 * The taste questionnaire's duels (docs/PERSONAL_STYLE.md 2.4, mode 1): two whole looks from the owner's wardrobe for
 * the same day, "which would you wear?". Each answer moves the pair weights of the garments that differ between the two
 * looks, by how surprising it was given the engine's own scores (Bradley-Terry with the engine score as a fixed offset).
 *
 * Like the saved outfits (saved.ts), nothing here is stored as learned weights: the raw answers are kept and the duel
 * weights are rebuilt from them each time (`duelState`), so they can fade with age and be refit when the model changes.
 */

/** One look in a duel: its garments and the engine score it had when the duel was shown. */
export type DuelLook = { readonly itemIds: readonly string[]; readonly score: number };

/**
 * The owner's answer. `a` and `b` name the look he would wear (`a` is the one shown first, on the start side);
 * `neither` says both are unacceptable, `both` that both are fine, `skip` says nothing.
 */
export type DuelAnswer = "a" | "b" | "neither" | "both" | "skip";

/** Two looks for the same day. `key` is the same whichever side each look is on. */
export type Duel = { readonly key: string; readonly a: DuelLook; readonly b: DuelLook };

/** One answered duel, as stored. */
export type DuelRecord = {
  readonly id: string;
  readonly a: DuelLook;
  readonly b: DuelLook;
  readonly answer: DuelAnswer;
  /** The record this one repeats with the sides swapped; repeats measure consistency and teach nothing. */
  readonly repeatOf: string | null;
  /** YYYY-MM-DD, the owner's local date. */
  readonly answeredOn: string;
};

/** What the answers have taught: pair weights to add to the learned ones, and how sure each one is. */
export type DuelState = {
  /** pairKey -> weight learned from duels, already faded by age. */
  readonly weights: PairWeights;
  /** pairKey -> precision (1 / variance) of that weight; a pair with no answers is at `1 / DUEL.prior_sd ** 2`. */
  readonly precision: ReadonlyMap<string, number>;
  /** Answers that taught something (decided, both, neither; not skips or repeats). */
  readonly answered: number;
};

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const PRIOR_PRECISION = 1 / DUEL.prior_sd ** 2;

/** The id of a look whatever the order of its garments. */
export function lookKey(itemIds: readonly string[]): string {
  return [...new Set(itemIds)].sort().join("+");
}

/** The id of a duel whichever look is on which side. */
export function duelKey(a: readonly string[], b: readonly string[]): string {
  const [x, y] = [lookKey(a), lookKey(b)].sort();
  return `${x}|${y}`;
}

function lookPairs(itemIds: readonly string[]): Set<string> {
  const ids = [...new Set(itemIds)];
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.add(pairKey(ids[i]!, ids[j]!));
  return out;
}

/** Whole days from `from` to `to` (YYYY-MM-DD), never negative: an answer dated after today counts as today's. */
function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0;
}

/** How far one pair weight of this look moves the duel's logit: the taste term averages over the look's pairs. */
function slopeOf(pairs: ReadonlySet<string>): number {
  return pairs.size === 0 ? 0 : DUEL.taste_logit / pairs.size;
}

/**
 * The pairs a duel answer is about, each with how far its weight moves the logit of "A over B": the slope of A for a
 * pair in A, minus the slope of B for a pair in B. A pair the two looks share cancels only when they have as many
 * pairs; a three-piece look against a four-piece one still says something about it.
 */
function diffPairs(a: readonly string[], b: readonly string[]): Array<[string, number]> {
  const pa = lookPairs(a);
  const pb = lookPairs(b);
  const la = slopeOf(pa);
  const lb = slopeOf(pb);
  const out: Array<[string, number]> = [];
  for (const k of [...new Set([...pa, ...pb])].sort()) {
    const x = (pa.has(k) ? la : 0) - (pb.has(k) ? lb : 0);
    if (x !== 0) out.push([k, x]);
  }
  return out;
}

/** Every pair of one look, each moving the logit of "this look is acceptable" by the look's slope. */
function lookTerms(itemIds: readonly string[]): Array<[string, number]> {
  const pairs = lookPairs(itemIds);
  const l = slopeOf(pairs);
  return [...pairs].sort().map((k) => [k, l]);
}

/** The probability the model gives that the owner picks A over B, from the scores the looks had when shown. */
export function duelProbability(a: DuelLook, b: DuelLook): number {
  return sigmoid(DUEL.score_logit * (a.score - b.score));
}

/**
 * What the answers have taught, rebuilt from the raw records.
 *
 * Each answer is one Bayesian update of the pair weights it is about (assumed-density filtering for a logistic
 * model with independent Gaussian weights): a weight moves by its variance times how surprising the answer was, so
 * an answer the engine already expected moves little, an unexpected one up to about two wears' worth, and a pair
 * that many answers have settled moves less each time. A decided duel is about the pairs that differ between the
 * looks; "both fine" and "neither" are absolute answers about every pair of each look, against
 * `DUEL.acceptable_score`.
 *
 * The step of each answer is sized when it is replayed, in the order given, so the result does not depend on when it
 * is computed; then each answer's step and its certainty fade with its age (half-life `DUEL.half_life_days`), so
 * stated taste gives way to what is worn. A duel once answered is not asked again (`nextDuel`), only repeated.
 *
 * The weights are offsets on what the engine already believes about each pair (`withDuelPairs`), so the step is a
 * change from the engine's view, not a value of its own.
 *
 * @param records The owner's answers, oldest first. Skips and repeats are read and ignored.
 * @param today YYYY-MM-DD, for the fade.
 */
export function duelState(records: readonly DuelRecord[], today: string): DuelState {
  const sizing = new Map<string, number>();
  const weights = new Map<string, number>();
  const precision = new Map<string, number>();
  let answered = 0;

  // x is how far the pair's weight moves the answer's logit (diffPairs, lookTerms).
  const update = (pairs: ReadonlyArray<readonly [string, number]>, g: number, p: number, fade: number) => {
    const fisher = p * (1 - p);
    let spread = 0;
    for (const [k, x] of pairs) spread += (x * x) / (sizing.get(k) ?? PRIOR_PRECISION);
    const shrink = 1 + fisher * spread;
    for (const [k, x] of pairs) {
      const v = 1 / (sizing.get(k) ?? PRIOR_PRECISION);
      const step = Math.max(-DUEL.max_step, Math.min(DUEL.max_step, (v * x * g) / shrink));
      weights.set(k, (weights.get(k) ?? 0) + step * fade);
      sizing.set(k, (sizing.get(k) ?? PRIOR_PRECISION) + fisher * x * x);
      precision.set(k, (precision.get(k) ?? PRIOR_PRECISION) + fisher * x * x * fade);
    }
  };

  for (const r of records) {
    if (r.repeatOf !== null || r.answer === "skip") continue;
    answered++;
    const fade = 0.5 ** (daysBetween(r.answeredOn, today) / DUEL.half_life_days);
    if (r.answer === "a" || r.answer === "b") {
      const p = duelProbability(r.a, r.b);
      update(diffPairs(r.a.itemIds, r.b.itemIds), (r.answer === "a" ? 1 : 0) - p, p, fade);
    } else {
      const liked = r.answer === "both" ? 1 : 0;
      for (const look of [r.a, r.b]) {
        const q = sigmoid(DUEL.score_logit * (look.score - DUEL.acceptable_score));
        update(lookTerms(look.itemIds), liked - q, q, fade);
      }
    }
  }
  return { weights, precision, answered };
}

/**
 * The pair weights the engine scores with once the duels are counted: each pair's duel weight as an offset on what the
 * engine already believes about it, the learned weight or, for a pair with none, what it infers from the kinds and the
 * garments (taste.ts `offsetKey`, `pairTaste`). The sum is bounded by `FEEDBACK.max_pair_weight`. Never write the
 * result back as learned weights: the duel part is rebuilt from the answers each time.
 *
 * @returns `weights` itself when the duels taught nothing, so a caller with no answers scores exactly as before.
 */
export function withDuelPairs(weights: PairWeights, state: DuelState): PairWeights {
  let out: PairWeights | null = null;
  for (const [k, add] of state.weights) {
    const step = round3(add);
    if (step === 0) continue;
    out ??= new Map(weights);
    out.set(offsetKey(k), step);
  }
  return out ?? weights;
}

/**
 * How much the owner's answer to a duel is expected to teach, in nats: the mutual information between the answer and
 * the weights it is about, under the same Gaussian model (`1/2 ln(1 + p(1-p) sum of x^2 times variance)`, x the pair's
 * slope in the duel). High when the engine cannot tell which look he prefers and the garments that differ are ones he
 * has said little about.
 */
export function duelInformation(duel: Duel, state: DuelState): number {
  const p = duelProbability(duel.a, duel.b);
  let spread = 0;
  for (const [k, x] of diffPairs(duel.a.itemIds, duel.b.itemIds)) spread += (x * x) / (state.precision.get(k) ?? PRIOR_PRECISION);
  return 0.5 * Math.log(1 + p * (1 - p) * spread);
}

/**
 * The duels the questionnaire may ask for one day: each of the engine's best looks against itself with one garment
 * replaced, the replacements spread over the range of scores (best, middle, worst of what the day admits) so the
 * answers reach past the top of the list; and each pair of best looks against each other, whole look against whole
 * look. A one-garment duel is the one whose answer is attributable to a garment.
 *
 * Freshness does not count here: the looks are scored as if nothing had been worn lately, since a duel asks about
 * taste, not about this week. Everything else the engine rules on (weather, the day's context, the formality band)
 * still holds, so the owner is never asked to choose an outfit the engine would not offer.
 *
 * @param items The garments that may appear (the caller leaves out what is in the wash or away).
 * @param weights The pair weights to score with: learned, saved and duel weights together, so a look's score already
 * holds what earlier answers taught.
 * @returns Duels sorted by key, no two the same. Empty when the day admits no outfit.
 */
export function duelCandidates(items: Item[], req: StylingRequest, weights: PairWeights): Duel[] {
  const day: StylingRequest = { ...req, recent_wears: [], anchor_item_id: null, max_candidates: DUEL.base_looks };
  const byId = new Map(items.map((i) => [i.id, i]));
  const bases = generateCandidates(items, day, weights).map((c) => c.items.flatMap((ci) => byId.get(ci.id) ?? []));
  const model = buildStyleModel(items, weights);
  const bySlot = hardFilter(items, day);
  const [lo, hi] = day.context.formality_range;
  const optional = layerBand(day.weather) === "optional";
  const look = (combo: Item[]): DuelLook => ({ itemIds: combo.map((i) => i.id), score: scoreOutfit(combo, day, weights, model).score });

  const duels = new Map<string, Duel>();
  const add = (a: DuelLook, b: DuelLook) => {
    const key = duelKey(a.itemIds, b.itemIds);
    if (lookKey(a.itemIds) !== lookKey(b.itemIds) && !duels.has(key)) duels.set(key, { key, a, b });
  };

  const baseLooks = bases.map(look);
  for (let i = 0; i < baseLooks.length; i++) for (let j = i + 1; j < baseLooks.length; j++) add(baseLooks[i]!, baseLooks[j]!);

  bases.forEach((combo, i) => {
    const hasLayer = combo.some((g) => slotOf(g) === "layer");
    for (const current of combo) {
      const slot: Slot | null = slotOf(current);
      if (!slot) continue;
      const rest = combo.filter((g) => g !== current);
      const variants: DuelLook[] = [];
      for (const item of bySlot[slot]) {
        if (item.id === current.id) continue;
        // don't touch / the same rule generateCandidates applies: a top worn with no layer must be warm enough alone.
        if (slot === "top" && optional && !hasLayer && !topWarmAlone(item, day)) continue;
        const next = [...rest, item];
        const f = outfitFormality(next);
        if (f < lo - OUTFIT_FORMALITY_TOLERANCE || f > hi + OUTFIT_FORMALITY_TOLERANCE) continue;
        variants.push(look(next));
      }
      variants.sort((x, y) => y.score - x.score || lookKey(x.itemIds).localeCompare(lookKey(y.itemIds)));
      for (const v of spread(variants, DUEL.variants_per_slot)) add(baseLooks[i]!, v);
    }
  });
  return [...duels.values()].sort((x, y) => x.key.localeCompare(y.key));
}

/** Up to `n` entries spread evenly from the first to the last of a sorted list. */
function spread<T>(sorted: readonly T[], n: number): T[] {
  if (sorted.length <= n) return [...sorted];
  if (n === 1) return [sorted[0]!];
  const out: T[] = [];
  for (let k = 0; k < n; k++) out.push(sorted[Math.round((k * (sorted.length - 1)) / (n - 1))]!);
  return out;
}

/** The duel to show next, and whether it repeats an earlier one. */
export type NextDuel = { readonly duel: Duel; readonly repeatOf: string | null };

/**
 * The next duel. Mostly the one whose answer is expected to teach the most (`duelInformation`); a share at random
 * (`DUEL.explore_share`) so the model does not only confirm itself; and a share (`DUEL.repeat_share`, once enough
 * duels are decided) an earlier decided duel again with the sides swapped, to measure how consistent the owner is
 * with himself. A duel already answered is not asked again except as a repeat, and nothing is repeated twice.
 *
 * Which look goes on which side is random, so a habit of picking one side cannot pass for taste.
 *
 * @param duels Today's duels (`duelCandidates`).
 * @param records Every answer so far.
 * @param rand Returns a number in [0, 1); the caller's randomness, so tests are deterministic.
 * @param available Garment ids that may appear today; a repeat whose looks are not all here is not offered.
 *
 * A repeat is offered only when both its looks are among today's duels: an old duel may hold a look the day's weather
 * or rules would never offer (shorts in December), and asking it again would be asking about something else.
 * @returns null when every duel has been answered and no repeat is due.
 */
export function nextDuel(
  duels: readonly Duel[],
  records: readonly DuelRecord[],
  state: DuelState,
  rand: () => number,
  available: ReadonlySet<string>
): NextDuel | null {
  const answered = new Set(records.map((r) => duelKey(r.a.itemIds, r.b.itemIds)));
  const repeated = new Set(records.flatMap((r) => (r.repeatOf ? [r.repeatOf] : [])));
  const decided = records.filter((r) => r.repeatOf === null && (r.answer === "a" || r.answer === "b"));

  if (decided.length >= DUEL.repeat_after && rand() < DUEL.repeat_share) {
    const today = new Set(duels.flatMap((d) => [lookKey(d.a.itemIds), lookKey(d.b.itemIds)]));
    const original = decided.find(
      (r) =>
        !repeated.has(r.id) &&
        today.has(lookKey(r.a.itemIds)) &&
        today.has(lookKey(r.b.itemIds)) &&
        [...r.a.itemIds, ...r.b.itemIds].every((id) => available.has(id))
    );
    if (original) {
      return { duel: { key: duelKey(original.a.itemIds, original.b.itemIds), a: original.b, b: original.a }, repeatOf: original.id };
    }
  }

  const open = duels.filter((d) => !answered.has(d.key));
  if (open.length === 0) return null;
  let pick: Duel;
  if (rand() < DUEL.explore_share) {
    pick = open[Math.min(open.length - 1, Math.floor(rand() * open.length))]!;
  } else {
    pick = open[0]!;
    let best = duelInformation(pick, state);
    for (const d of open.slice(1)) {
      const info = duelInformation(d, state);
      if (info > best) {
        best = info;
        pick = d;
      }
    }
  }
  const duel = rand() < 0.5 ? pick : { key: pick.key, a: pick.b, b: pick.a };
  return { duel, repeatOf: null };
}

/**
 * Why the questionnaire stops, or that it goes on. "exhausted": every duel the day allows is answered, before the
 * model could call itself settled (a small wardrobe); tomorrow's weather may allow others.
 */
export type DuelStatus = "continue" | "settled" | "exhausted" | "pause";

/**
 * Whether to ask another duel. "settled" when no open duel is expected to teach more than
 * `DUEL.settle_information`, once at least `DUEL.min_answers` answers taught something; "pause" after
 * `DUEL.session_pause` answers in one sitting, because answers grow careless after that, and the owner can go on
 * later from where he stopped. "exhausted" when no duel is open and the answers are too few to call it settled.
 *
 * @param bestInformation `duelInformation` of the best open duel; 0 when none is open.
 * @param sessionAnswers Answers given in this sitting, skips included.
 */
export function duelStatus(bestInformation: number, state: DuelState, sessionAnswers: number): DuelStatus {
  if (sessionAnswers >= DUEL.session_pause) return "pause";
  if (state.answered >= DUEL.min_answers && bestInformation < DUEL.settle_information) return "settled";
  // don't touch / no open duel under min_answers is not "your style is tuned": a handful of answers said too little.
  if (bestInformation === 0) return "exhausted";
  return "continue";
}

/** How the owner answers, for the questionnaire's own checks. */
export type DuelStats = {
  /** Repeats answered (skips aside), and how many of them chose the same look as the first time. */
  readonly repeats: number;
  readonly agreed: number;
  /** agreed / repeats; null before the first repeat. His own consistency is the ceiling for any model of his taste. */
  readonly consistency: number | null;
  /** Share of decided duels won by the look on the start side; far from 0.5 means a habit, not taste. */
  readonly startSide: number | null;
};

/** Consistency on repeats and the side habit, from the records. */
export function duelStats(records: readonly DuelRecord[]): DuelStats {
  const byId = new Map(records.map((r) => [r.id, r]));
  const chosen = (r: DuelRecord) => (r.answer === "a" ? lookKey(r.a.itemIds) : r.answer === "b" ? lookKey(r.b.itemIds) : null);
  let repeats = 0;
  let agreed = 0;
  let decided = 0;
  let start = 0;
  for (const r of records) {
    if (r.answer === "a" || r.answer === "b") {
      decided++;
      if (r.answer === "a") start++;
    }
    if (!r.repeatOf || r.answer === "skip") continue;
    const original = byId.get(r.repeatOf);
    const first = original ? chosen(original) : null;
    if (!first) continue;
    repeats++;
    if (chosen(r) === first) agreed++;
  }
  return {
    repeats,
    agreed,
    consistency: repeats === 0 ? null : agreed / repeats,
    startSide: decided === 0 ? null : start / decided,
  };
}

/**
 * Stored answers (`taste_answers` rows) to records, in the order given: pass them oldest first, the replay order.
 * Swipe rows (stage 2) are left out quietly; a malformed duel row is left out and counted, so one bad row never costs
 * the owner the rest. The caller logs `skipped` (the engine does no I/O).
 */
export function duelRecordsFromRows(rows: readonly unknown[]): { records: DuelRecord[]; skipped: number } {
  const records: DuelRecord[] = [];
  let skipped = 0;
  for (const raw of rows) {
    if (typeof raw === "object" && raw !== null && "mode" in raw && raw.mode !== "duel") continue;
    const parsed = DuelAnswerRowSchema.safeParse(raw);
    if (!parsed.success) {
      skipped++;
      continue;
    }
    const r = parsed.data;
    records.push({
      id: r.id,
      a: { itemIds: r.look_a, score: r.score_a },
      b: { itemIds: r.look_b, score: r.score_b },
      answer: r.answer,
      repeatOf: r.repeat_of,
      answeredOn: r.answered_on,
    });
  }
  return { records, skipped };
}
