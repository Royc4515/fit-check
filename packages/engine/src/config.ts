import type { ColorName, ContextRules, ContextType, Slot, StyleTag, Subcategory } from "@fit-check/schema";

/**
 * All tunable numbers of the engine. Changing a weight is a config change, not a
 * code change, so this file is the only place to touch when outfits feel off.
 *
 * The style-vector tables below (PRD section 5.2) hold the styling knowledge: each garment becomes a vector
 * (vector.ts), two garments are compared dimension by dimension with weights that depend on which two slots they
 * fill (pairing.ts), and the dimensions are fused into one score here. Sources and the measurements that set the
 * numbers: docs/STYLE_VECTORS.md.
 */

/**
 * How the parts of an outfit's score are fused (they sum to 1). `harmony` is how well the garments go with each
 * other, `context` how the outfit sits in the day's formality band, `weather` how it suits the forecast beyond the
 * hard limits, `taste` what the owner's own answers say.
 */
export const FUSION_WEIGHTS = {
  harmony: 0.46,
  context: 0.1,
  weather: 0.14,
  taste: 0.3,
} as const;

/**
 * One clash spoils an outfit that is fine everywhere else, so the outfit's harmony is not the plain mean of its
 * pairs: this share of it is the worst pair.
 */
export const WEAKEST_PAIR_SHARE = 0.35;

/** The dimensions two garments are compared on. Each is 0..1. */
export type PairDimension = "colour" | "formality" | "style" | "structure" | "pattern" | "season";

/** The ten unordered slot pairs, slots in alphabetical order. */
export type SlotPair =
  | "bottom|layer"
  | "bottom|shoes"
  | "bottom|top"
  | "layer|shoes"
  | "layer|top"
  | "shoes|top"
  | "bottom|outerwear"
  | "layer|outerwear"
  | "outerwear|shoes"
  | "outerwear|top";

/**
 * What matters between two garments depends on which two they are (type-aware compatibility, Vasileva et al. 2018):
 * between a layer and the top under it the question is whether the one is worn over the other at all; between
 * trousers and shoes it is formality. Each row sums to 1 and is used as the exponents of a weighted geometric mean,
 * so a dimension near 0 sinks the pair in proportion to its weight.
 */
export const PAIR_DIMENSION_WEIGHTS: Record<SlotPair, Record<PairDimension, number>> = {
  "bottom|top": { colour: 0.4, formality: 0.2, style: 0.25, structure: 0, pattern: 0.1, season: 0.05 },
  "layer|top": { colour: 0.2, formality: 0.05, style: 0.1, structure: 0.5, pattern: 0.15, season: 0 },
  "bottom|layer": { colour: 0.35, formality: 0.2, style: 0.25, structure: 0, pattern: 0.1, season: 0.1 },
  "bottom|shoes": { colour: 0.2, formality: 0.25, style: 0.25, structure: 0.25, pattern: 0, season: 0.05 },
  "shoes|top": { colour: 0.2, formality: 0.3, style: 0.5, structure: 0, pattern: 0, season: 0 },
  "layer|shoes": { colour: 0.2, formality: 0.3, style: 0.5, structure: 0, pattern: 0, season: 0 },
  // A coat (2026-12-06) is read with what shows beside it: the trousers and the shoes make its silhouette; under it a
  // layer shows at the collar and the top barely does. Colour and style lead; pattern counts most against the layer.
  "bottom|outerwear": { colour: 0.35, formality: 0.25, style: 0.3, structure: 0, pattern: 0.05, season: 0.05 },
  "layer|outerwear": { colour: 0.4, formality: 0.1, style: 0.3, structure: 0, pattern: 0.2, season: 0 },
  "outerwear|shoes": { colour: 0.2, formality: 0.3, style: 0.5, structure: 0, pattern: 0, season: 0 },
  "outerwear|top": { colour: 0.4, formality: 0.2, style: 0.3, structure: 0, pattern: 0.1, season: 0 },
};

/** How much each pair counts in the outfit's harmony. The pairs that sit next to each other on the body count most. */
export const PAIR_IMPORTANCE: Record<SlotPair, number> = {
  "bottom|top": 0.5,
  "layer|top": 0.3,
  "bottom|layer": 0.4,
  "bottom|shoes": 0.3,
  "shoes|top": 0.15,
  "layer|shoes": 0.15,
  "bottom|outerwear": 0.4,
  "layer|outerwear": 0.25,
  "outerwear|shoes": 0.2,
  "outerwear|top": 0.15,
};

/**
 * How much of the top still shows under each kind of layer. It scales the weight of the top's pairs with the bottom
 * and the shoes: a T-shirt under a crew-neck knit is a strip at the collar, under an open overshirt it is half the
 * torso.
 */
export const TOP_SHOWS_UNDER: Partial<Record<Subcategory, number>> = { overshirt: 0.7, knit: 0.3, sweatshirt: 0.25 };

/**
 * Colours that behave as neutrals in menswear, by tag name, 0..1 (1 = goes with anything). A list and not only a
 * chroma threshold: navy and olive carry real chroma in CIELAB and still combine like greys.
 */
export const NEUTRAL_COLORS: Partial<Record<ColorName, number>> = {
  white: 1,
  cream: 1,
  black: 1,
  grey: 1,
  navy: 1,
  beige: 0.95,
  brown: 0.9,
  olive: 0.85,
};

/** Blue denim is a neutral whatever its wash (jeans go with every shirt colour). Read from pattern or material `denim`. */
export const DENIM_NEUTRALITY = 0.95;

/** CIELAB chroma below `full` is a neutral whatever the name says; above `none` the name alone decides. */
export const CHROMA_NEUTRAL = { full: 8, none: 30 } as const;

/**
 * Colour between two garments (pairing.ts `colourFit`).
 * `flat_floor`: two neutrals of the same lightness (navy T-shirt on navy jeans) still go together, only flatter; the
 * score runs from this floor up to 1 with their lightness difference (the lightness-difference term of Ou & Luo).
 * `chromatic_*`: for two real colours the Ou & Luo chromatic, hue and lightness-difference terms are summed and
 * mapped linearly from [low, high] to 0..1.
 * `accent_free`: an outfit carries this many colour families beyond its neutrals for free; each one more costs
 * `accent_penalty` of the outfit's colour score.
 */
export const COLOUR_FIT = {
  flat_floor: 0.72,
  chromatic_low: -0.9,
  chromatic_high: 0.7,
  accent_free: 1,
  accent_penalty: 0.15,
  /** Two accents closer than this many degrees of hue are one family (two blues). */
  accent_family_deg: 40,
} as const;

/**
 * Fit of two garments by the distance between their formality tags (index = distance, 0..9). One step apart is the
 * same register; from three steps on, the mix shows.
 */
export const FORMALITY_GAP_FIT = [1, 1, 0.92, 0.7, 0.45, 0.25, 0.1, 0.04, 0, 0] as const;

/**
 * Shoes are read one step more leniently than the formality tags say: sneakers under chinos and a shirt are an
 * accepted high-low mix, and the owner's own favourite outfits pair f9 shoes with f5-f7 clothes.
 */
export const SHOE_FORMALITY_LEEWAY = 1;

/**
 * How well two style families sit in one outfit, 0..1. Symmetric; a family with itself is 1. Filled from the upper
 * triangle (styleAffinity in vector.ts). A garment's style is a small vector over the families, and two garments
 * are compared through this matrix (a bilinear form), so "preppy + smart casual" against "outdoor + sport" comes out
 * low without a rule naming the two garments.
 */
export const STYLE_AFFINITY: Partial<Record<StyleTag, Partial<Record<StyleTag, number>>>> = {
  preppy: { smart_casual: 0.9, streetwear: 0.6, outdoor: 0.4, sport: 0.3, formal: 0.65, resort: 0.7 },
  smart_casual: { streetwear: 0.7, outdoor: 0.45, sport: 0.3, formal: 0.75, resort: 0.75 },
  streetwear: { outdoor: 0.65, sport: 0.8, formal: 0.25, resort: 0.6 },
  outdoor: { sport: 0.8, formal: 0.1, resort: 0.45 },
  sport: { formal: 0.05, resort: 0.4 },
  formal: { resort: 0.3 },
};

/**
 * The style of a garment whose `style_tags` are empty (14 of the first 108): what its kind usually is. Rows need not
 * sum to 1; they are normalised.
 */
export const STYLE_PRIOR: Partial<Record<Subcategory, Partial<Record<StyleTag, number>>>> = {
  tshirt: { streetwear: 0.5, smart_casual: 0.5 },
  polo: { preppy: 0.6, smart_casual: 0.4 },
  button_down: { smart_casual: 0.6, preppy: 0.4 },
  knit: { smart_casual: 0.6, preppy: 0.4 },
  sweatshirt: { streetwear: 0.7, sport: 0.3 },
  overshirt: { smart_casual: 0.5, outdoor: 0.3, streetwear: 0.2 },
  coat: { smart_casual: 0.6, formal: 0.4 },
  jacket: { outdoor: 0.4, smart_casual: 0.3, streetwear: 0.3 },
  jeans: { streetwear: 0.4, smart_casual: 0.4, preppy: 0.2 },
  chinos: { smart_casual: 0.5, preppy: 0.5 },
  trousers: { smart_casual: 0.6, formal: 0.4 },
  shorts: { resort: 0.4, streetwear: 0.3, smart_casual: 0.3 },
  sneakers: { streetwear: 0.6, smart_casual: 0.2, sport: 0.2 },
  boots: { smart_casual: 0.5, outdoor: 0.5 },
  dress_shoes: { formal: 0.6, smart_casual: 0.4 },
  sandals: { resort: 0.8, streetwear: 0.2 },
};

/** The style of a garment whose kind has no prior either. */
export const STYLE_DEFAULT: Partial<Record<StyleTag, number>> = { smart_casual: 1 };

/**
 * A layer over a top: does the one go over the other at all (row = layer, column = top). A knit over a collared
 * shirt is the classic; a knit over a polo stacks two soft collars; an overshirt over a button-down is a shirt on a
 * shirt; a sweatshirt wants a T-shirt under it. Missing cells are 1.
 */
export const LAYER_OVER_TOP: Partial<Record<Subcategory, Partial<Record<Subcategory, number>>>> = {
  knit: { tshirt: 1, button_down: 0.95, polo: 0.4 },
  sweatshirt: { tshirt: 1, button_down: 0.4, polo: 0.3 },
  overshirt: { tshirt: 1, button_down: 0.3, polo: 0.4 },
};

/** Shoes under a bottom, where the kind itself decides (row = bottom, column = shoes). Missing cells are 1. */
export const SHOES_UNDER_BOTTOM: Partial<Record<Subcategory, Partial<Record<Subcategory, number>>>> = {
  shorts: { dress_shoes: 0.15, boots: 0.3 },
  trousers: { sandals: 0.5 },
  chinos: { sandals: 0.7 },
  jeans: { sandals: 0.7 },
};

/** How loud a pattern reads, 0..1. Two loud garments next to each other compete. */
export const PATTERN_LOUDNESS = { solid: 0, denim: 0.05, melange: 0.15, stripes: 0.6, check: 0.75, print: 0.85 } as const;

/**
 * Pattern between two garments: a pattern counts as loud from `loud_from`; two loud garments of different patterns
 * score `mixed`, of the same pattern `same` (check on check).
 */
export const PATTERN_FIT = { loud_from: 0.5, mixed: 0.55, same: 0.3 } as const;

/**
 * Season between two garments that are both seen: `warmth` (vector.ts) differs by more than `free` before anything
 * is lost, and the fit falls linearly to `floor` at a difference of 1 (a linen shirt with a fleece).
 */
export const SEASON_FIT = { free: 0.45, floor: 0.4 } as const;

/** `warmth` 0..1 from the middle of a garment's temperature range: `hot_c` and above is 0, `cold_c` and below is 1. */
export const WARMTH_SCALE = { hot_c: 30, cold_c: 8 } as const;

/**
 * How a garment takes a wet day, 0..1, by material; read for shoes and coats (vector.ts). Suede stains, canvas soaks through,
 * leather and synthetics cope. `unknown` sits in the middle: it is never the reason a shoe is ruled out.
 */
export const WET_BY_MATERIAL = {
  suede: 0,
  linen: 0.3,
  // A cotton shoe is canvas: it soaks through in the first puddle.
  cotton: 0.15,
  wool: 0.5,
  mixed: 0.55,
  unknown: 0.6,
  denim: 0.7,
  leather: 0.8,
  synthetic: 0.9,
} as const;

/** Open shoes on a wet day, whatever they are made of. */
export const WET_OPEN_SHOE = 0.05;

/** A bottom lighter than this CIELAB lightness shows every splash: its wet score is multiplied by `factor`. */
export const WET_LIGHT_BOTTOM = { lightness: 78, factor: 0.5 } as const;

/**
 * Rain (PRD 5.1 and 5.2). Below `from` the forecast changes nothing; between `from` and `full` the wet score counts
 * more and more (the soft part, in the score); at `gate` and above, shoes whose wet score is at most `gate_max_wet`
 * (suede, canvas, open shoes) are not offered at all, unless that would leave the day with no shoes.
 */
export const RAIN = { from: 0.3, full: 0.7, gate: 0.6, gate_max_wet: 0.15 } as const;

/**
 * Comfort inside the hard weather limits: a garment the day only reaches through the filter's slack (WEATHER_SLACK)
 * loses up to this much of its comfort at the edge of the slack.
 */
export const COMFORT = { cold_edge_loss: 0.4, warm_edge_loss: 0.5 } as const;

/**
 * The owner's taste, from his own answers (taste.ts). A pair he answered about counts in full; a pair he never saw
 * borrows from what he said about the same two KINDS (polo under a knit) and about each garment on its own, both
 * shrunk toward zero while the evidence is thin (sum / (count + prior)). `gain` stretches the result through tanh,
 * because pair weights move in steps of 0.05-0.1 and the taste term is read on a -1..1 scale.
 *
 * Set by leave-one-out on the owner's 23 rated outfits of 2026-11 (each one scored with weights learned from the
 * others; docs/STYLE_VECTORS.md): the kind-level part carries most of the signal, and lower priors with a higher gain
 * learned faster without hurting the styling prior on unrated outfits.
 */
export const TASTE = {
  kind_prior: 2,
  kind_share: 0.6,
  item_prior: 2,
  item_share: 0.4,
  gain: 5,
} as const;

/**
 * How the final candidates are spread (candidates.ts `selectDiverse`). A garment already in the chosen candidates
 * costs the next candidate that reuses it `reuse_penalty` times the slot's weight, once per use, so the same shirt
 * with other trousers is a weaker "new option" each time; no garment appears in more than `max_uses` of them while
 * others remain; and nothing scoring more than `score_window` under the best is used while the window still has
 * candidates (a poor outfit is not an option worth showing just because it is different).
 */
export const DIVERSITY = {
  reuse_penalty: 0.12,
  // A coat repeats the most: a wardrobe has a few, and the same coat over other looks is how people dress.
  slot_weight: { top: 1, layer: 0.9, bottom: 0.7, shoes: 0.35, outerwear: 0.2 } as Record<Slot, number>,
  max_uses: { top: 2, layer: 2, bottom: 3, shoes: 4, outerwear: 8 } as Record<Slot, number>,
  score_window: 0.12,
} as const;

/**
 * Shabbat and holiday colour preference for the top (Roy, 2026-11-19; DESIGN.md "שלב 4.1" item 7). Not a rule: a
 * white shirt is preferred, light colours and stripes pass without a penalty, dark colours and loud patterns lose a
 * little. Added to the weighted score of shabbat and holiday contexts only; every other context scores as before.
 * The bonus is smaller than one recently-worn item (RECENCY.item_penalty * 0.25 = 0.125), so a white shirt worn
 * yesterday does not come straight back.
 */
export const SHABBAT_COLOR = {
  contexts: ["shabbat", "holiday"] as readonly ContextType[],
  /** color_name "white". */
  white_top: 0.06,
  /** HSL lightness of color_hex below this reads as dark (navy #1F2A44 is 0.19, mid blue #3B5B8C 0.39). */
  dark_lightness: 0.3,
  dark_top: -0.03,
  /**
   * Patterns that read loud on a Shabbat shirt. The tag schema has one `stripes` value (no thin/wide), so stripes are
   * treated as the thin ones and stay neutral; `print` is already denied by the Shabbat context rules.
   */
  loud_patterns: ["check", "print"] as readonly string[],
  loud_top: -0.03,
} as const;

/**
 * "A date without a name" (PRD 7.1, DESIGN.md "שלב 4.5" item 5): a complete outfit (the same item ids) worn in any of
 * the last this many wears of a context whose rules set `no_repeat_with_key` (today only `date`) is not offered for
 * it again. Counted in wears of that context, newest first, whatever the dates.
 */
export const NO_REPEAT_LAST_WEARS = 3;

export const RECENCY = {
  /** Days during which a worn item is penalized. */
  item_window_days: 3,
  item_penalty: 0.5,
  /** Days during which an identical full outfit is penalized. */
  outfit_window_days: 14,
  outfit_penalty: 1.0,
} as const;

export const FEEDBACK = {
  worn_pair_delta: 0.05,
  disliked_pair_delta: -0.1,
  learning_window_days: 90,
  /**
   * A pair of garments inside one saved outfit (DESIGN.md "שלב 5.2" item 8): two wears' worth. Saving says "this
   * works" once, with no day behind it, so it counts for less than a favourite and is never a habit on its own.
   */
  saved_pair_delta: 0.1,
  /**
   * The same pair inside a favourite outfit, instead of `saved_pair_delta` (never both): four wears' worth, "a few
   * wears". A whole favourite outfit with no other answers reads taste tanh(TASTE.gain * 0.2) = 0.76, which adds
   * 0.76 / 2 * FUSION_WEIGHTS.taste 0.3 = 0.11 to its score: under one garment worn yesterday
   * (RECENCY.item_penalty * 0.25 = 0.125), so "worn recently" still wins. Between near-equal candidates it decides:
   * a valid saved outfit is often the suggestion. It also cancels two dislikes on a pair (disliked_pair_delta -0.1),
   * a plain save one.
   */
  favorite_pair_delta: 0.2,
  /**
   * Bound of one learned pair weight, worn and saved together: a pair never goes past it however many wears and
   * saves it has. The DB column `pair_weights.weight` holds the worn part alone, inside the same bound.
   */
  max_pair_weight: 1,
} as const;

/**
 * One tap on "warmer"/"cooler" or "dressier"/"more casual" moves today's request by this much. Warmer means the
 * user wants warmer clothes, so the day is treated as colder, not the other way round.
 */
export const ADJUST_STEP = { temp_c: 3, formality: 1 } as const;

/**
 * A holiday for someone who does not keep Shabbat and holidays (the profile switch off, DESIGN.md "שלב 4.1" item 10):
 * weekday rules, "a bit more festive". Steps of the adjust sheet's "dressier", taken by default and shown as taken.
 */
export const FESTIVE_FORMALITY_STEPS = 1;

/**
 * Wears before a garment goes to the wash (Roy's rules, 2026-11-08). Counted since the item's last wash.
 * Button-downs get 3 because they are worn over an undershirt. Missing kinds (shoes, outerwear, belts) never go.
 */
export const LAUNDRY_AFTER_WEARS: Partial<Record<Subcategory, number>> = {
  tshirt: 1,
  polo: 1,
  button_down: 3,
  shorts: 2,
  sweatshirt: 3,
  knit: 4,
  overshirt: 4,
  chinos: 4,
  trousers: 4,
  jeans: 6,
};

/**
 * How far back worn outfits are read: freshness (RECENCY windows are inside this) and the learned personal
 * adjustment (PERSONAL_ADJUSTMENT) both use this window.
 */
export const RECENT_WEARS_DAYS = 30;

/**
 * Learning "I run cold" / "I dress up" from what was worn. Each worn outfit stores the adjustment it was chosen
 * under; when most of the recent ones lean the same way, that lean becomes the starting point for every day.
 * Capped at one step: a handful of odd days must never push the suggestions far.
 */
export const PERSONAL_ADJUSTMENT = { min_samples: 5, majority: 0.5, max_steps: 1 } as const;

/**
 * When a `layer` (knit, sweatshirt, overshirt) is part of the outfit, by the day's minimum (Roy, 2026-12-06: "no
 * top layer when it is warm"). Below `required_below` every outfit has one; from there to `none_from` an outfit may
 * have one or not, and both kinds are offered; from `none_from` up none is offered. `none_from` is the single
 * threshold this replaced (19), so the bands only ever take a layer away.
 */
export const LAYER_BAND_C = { required_below: 15, none_from: 19 } as const;

/**
 * When a coat or jacket (`outerwear`) goes over the outfit (Roy, 2026-12-06: "add a coat when needed"): on a day whose
 * minimum is under `required_below`, and on a rainy day (rain probability at RAIN.gate or above) that is not warm (the
 * layer band is not "none"). Then every outfit has one, when the wardrobe has one the day admits; otherwise none.
 */
export const OUTERWEAR_C = { required_below: 10 } as const;

/**
 * How many of an outfit's best four-piece versions are tried with each coat. A coat is chosen per outfit, after the
 * rest is scored, instead of multiplying every combination by the coats (the tap on skip must stay near 150 ms).
 */
export const OUTERWEAR_RESCORE = 120;

/**
 * How long a garment has rested, for the pre-rank that decides which garments enter the combinations
 * (candidates.ts `itemPrior`). Rest grows linearly with the days since the last wear and is full at `full_days`;
 * `prior_share` is its share of the pre-rank, the rest being how well the garment's formality suits the day.
 * RECENT_WEARS_DAYS bounds what the engine is told, so `full_days` must stay under it.
 */
export const REST = { full_days: 21, prior_share: 0.35 } as const;

/**
 * How many items per slot survive pre-ranking before combinatorial scoring (18*10*8*14 = 20,160 outfits at most; a
 * pair of garments is compared once and remembered, so each outfit costs six look-ups).
 * Tops get the most room because they carry the most variety (45 of 108 items). The limits were 10/8/6/6 while every
 * outfit recomputed its colours; with so few layers the one that suited the top was often not in the pool.
 */
export const PER_SLOT_LIMIT = { top: 18, bottom: 10, shoes: 8, layer: 14, outerwear: 4 } as const;

/**
 * How far below the context band a single item may sit. Formality is judged per OUTFIT (slot-weighted mean);
 * per-item checks only keep absurd items out. Shoes get the most slack: judging them alone left a warm date with
 * zero shoes (sneakers are 2-4, the date band is 5-7).
 */
export const FORMALITY_SLACK = { top: 1, bottom: 1, shoes: 3, layer: 1, outerwear: 1 } as const;

/**
 * How far above the context band one item may sit. A coat goes over anything a notch less formal: a wool overcoat
 * over jeans is ordinary menswear, a formal shirt with jeans is not.
 */
export const FORMALITY_HEADROOM = { top: 1, bottom: 1, shoes: 1, layer: 1, outerwear: 3 } as const;

/** Slot weights for the outfit's formality: what people read first counts most. */
export const SLOT_FORMALITY_WEIGHT = { top: 0.35, bottom: 0.35, shoes: 0.2, layer: 0.1, outerwear: 0.1 } as const;

/** The outfit's weighted formality may leave the context band by at most this much. */
export const OUTFIT_FORMALITY_TOLERANCE = 0.5;

/**
 * How far the day may go past an item's rated range before it is ruled out. Cold slack is larger: you can be a
 * little cool in the morning, but overheating all afternoon in the wrong trousers is worse.
 */
export const WEATHER_SLACK = { cold_c: 4, warm_c: 2 } as const;

/**
 * When no top, trousers or shoe covers the whole day even with the slack (a 3-19C winter day: the boots are too warm
 * for the afternoon, every sneaker too cold for the morning), the filter admits the ones that miss the day by the
 * least: the fewest degrees past the slack, plus up to `band_c` more, so the day still has a choice and not one shoe.
 */
export const WEATHER_NEAREST = { band_c: 2 } as const;

/**
 * Garments that are only for warm days whatever their own rating says: the day's minimum must reach this.
 * don't touch / the sheet import rated some slides 5-40C, so item ranges alone put slides on a 5C morning.
 */
export const WARM_DAY_ONLY_MIN_C: Partial<Record<Subcategory, number>> = { shorts: 18, sandals: 18 };

/**
 * Default context rules (PRD section 7). The user edits these in onboarding and they
 * are stored per user; this is only the seed and the fallback.
 */
export const DEFAULT_CONTEXT_RULES: Record<ContextType, ContextRules> = {
  weekday: {
    type: "weekday",
    formality_range: [3, 6],
    top: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    bottom: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    styling: "outfit",
    no_repeat_with_key: false,
  },
  shabbat: {
    type: "shabbat",
    formality_range: [7, 10],
    top: { allow_subcategories: ["button_down"], deny_subcategories: [], deny_patterns: ["print"], deny_materials: [], optional: false },
    bottom: { allow_subcategories: ["chinos", "trousers"], deny_subcategories: ["jeans", "shorts"], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: ["dress_shoes", "boots"], deny_subcategories: ["sneakers", "sandals"], deny_patterns: [], deny_materials: [], optional: false },
    styling: "outfit",
    no_repeat_with_key: false,
  },
  holiday: {
    type: "holiday",
    formality_range: [7, 10],
    top: { allow_subcategories: ["button_down"], deny_subcategories: [], deny_patterns: ["print"], deny_materials: [], optional: false },
    bottom: { allow_subcategories: ["chinos", "trousers"], deny_subcategories: ["jeans", "shorts"], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: ["dress_shoes", "boots"], deny_subcategories: ["sneakers", "sandals"], deny_patterns: [], deny_materials: [], optional: false },
    styling: "outfit",
    no_repeat_with_key: false,
  },
  reserve: {
    type: "reserve",
    formality_range: [1, 10],
    top: { allow_subcategories: ["tshirt"], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    bottom: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    styling: "packing_list",
    no_repeat_with_key: false,
  },
  date: {
    type: "date",
    formality_range: [5, 7],
    top: { allow_subcategories: ["button_down", "polo"], deny_subcategories: [], deny_patterns: ["print"], deny_materials: [], optional: false },
    bottom: { allow_subcategories: ["jeans", "chinos"], deny_subcategories: ["shorts"], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: ["boots", "sneakers", "dress_shoes"], deny_subcategories: ["sandals"], deny_patterns: [], deny_materials: [], optional: false, min_formality: 4 },
    styling: "outfit",
    no_repeat_with_key: true,
  },
  interview: {
    type: "interview",
    formality_range: [5, 9],
    top: { allow_subcategories: ["button_down", "polo"], deny_subcategories: [], deny_patterns: ["print"], deny_materials: [], optional: false },
    bottom: { allow_subcategories: ["chinos", "trousers", "jeans"], deny_subcategories: ["shorts"], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: ["dress_shoes", "boots", "sneakers"], deny_subcategories: ["sandals"], deny_patterns: [], deny_materials: [], optional: false, min_formality: 4 },
    styling: "outfit",
    no_repeat_with_key: false,
  },
  event: {
    type: "event",
    formality_range: [6, 9],
    top: { allow_subcategories: ["button_down"], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    bottom: { allow_subcategories: ["chinos", "trousers"], deny_subcategories: ["shorts"], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: ["dress_shoes", "boots"], deny_subcategories: ["sandals", "sneakers"], deny_patterns: [], deny_materials: [], optional: false },
    styling: "outfit",
    no_repeat_with_key: false,
  },
  trip: {
    type: "trip",
    formality_range: [1, 10],
    top: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    bottom: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    shoes: { allow_subcategories: [], deny_subcategories: [], deny_patterns: [], deny_materials: [], optional: false },
    styling: "packing_list",
    no_repeat_with_key: false,
  },
};

/**
 * Shoe materials not offered on Yom Kippur (PRD section 7, "יום כיפור"): leather and suede, and `unknown` too: only a
 * shoe known not to be leather is offered (independent verification, 19.11: a sneaker tagged "unknown" may be leather).
 */
export const YOM_KIPPUR_DENIED_SHOE_MATERIALS = ["leather", "suede", "unknown"] as const;

/**
 * Yom Kippur (PRD section 7, "יום כיפור", 19.11.2026): the holiday rules, except that no leather or suede shoe is
 * offered and any other shoe is (canvas sneakers included, whatever its formality); with none in the wardrobe the
 * outfit goes without shoes. The white-shirt preference applies as on Shabbat (SHABBAT_COLOR reads `type`).
 *
 * don't touch / `type` stays "holiday": ContextType mirrors the database enum `context_type`, and a Yom Kippur wear is
 * stored as a holiday. Yom Kippur is a rule set the planner picks by date, not a new context type.
 */
export const YOM_KIPPUR_RULES: ContextRules = {
  ...DEFAULT_CONTEXT_RULES.holiday,
  shoes: {
    allow_subcategories: [],
    deny_subcategories: [],
    deny_patterns: [],
    deny_materials: [...YOM_KIPPUR_DENIED_SHOE_MATERIALS],
    min_formality: 1,
    optional: true,
  },
};

/**
 * A meeting (DESIGN.md "למה אתה מתכונן"): the interview's garments in a calmer band, so a shirt or a polo without the
 * dress shoes and trousers an interview may ask for. Of type "weekday": a rule set, not a stored context type.
 */
export const MEETING_RULES: ContextRules = { ...DEFAULT_CONTEXT_RULES.interview, type: "weekday", formality_range: [5, 7] };

/**
 * The taste questionnaire's duels (duel.ts; docs/PERSONAL_STYLE.md 2.4). Two looks for the same day, "which would you
 * wear?"; each answer is a Bayesian update of the pair weights it is about.
 */
export const DUEL = {
  /**
   * Logit per point of score difference: P(A over B) = sigmoid(score_logit * (score A - score B)). Placeholder until
   * measured; see taste_logit.
   */
  score_logit: 20,
  /**
   * How far one unit of a look's SUMMED pair weights moves that logit: score_logit * FUSION_WEIGHTS.taste * 0.5 *
   * TASTE.gain = 20 * 0.3 * 0.5 * 5 = 15 (the taste term's slope at zero). The taste term averages over the look's
   * pairs, so one pair weight moves it by taste_logit / the look's pair count: 2.5 for four garments (six pairs), 5 for
   * three, 1.5 for five. Measured per look, since a fixed 2.5 under-weighted three-piece looks by half (review,
   * 2026-12-19).
   */
  taste_logit: 15,
  /**
   * Prior spread of a pair weight the owner has said nothing about. 0.2 is a favourite outfit's pair (four wears), so
   * one fully unexpected answer moves a fresh pair of a four-garment look by at most prior_sd^2 * 2.5 = 0.1, one dislike.
   */
  prior_sd: 0.2,
  /**
   * The most one answer moves one pair: one dislike (FEEDBACK.disliked_pair_delta). Reached only on a three-piece look
   * the engine was sure of and got wrong (prior_sd^2 * 5 = 0.2 before the bound); one duel must not outweigh two wears.
   */
  max_step: 0.1,
  /**
   * "Both fine" and "neither" are judged against this score: a look scoring here is even odds acceptable. On the
   * fixture wardrobe (weekday, 16-24 degrees, 2026-12-19) the duels' looks scored 0.67-0.84, median 0.81, a tenth under
   * 0.77, and half the duels differ by under 0.016 (a tenth by over 0.07).
   */
  acceptable_score: 0.78,
  /** Stated taste fades into behaviour: an answer counts half after this many days (FEEDBACK.learning_window_days). */
  half_life_days: 75,
  /** Best looks of the day the duels are built from (generateCandidates allows at most 8). */
  base_looks: 8,
  /** Replacements per garment of a base look, spread from the best score to the worst the day admits. */
  variants_per_slot: 3,
  /** Share of duels picked at random instead of by expected information. */
  explore_share: 0.25,
  /** Share of duels that repeat an earlier decided one with the sides swapped, once `repeat_after` are decided. */
  repeat_share: 0.1,
  repeat_after: 5,
  /**
   * The questionnaire is settled when no open duel is expected to teach more than this (nats), once `min_answers`
   * answers taught something. A placeholder: set from how many duels Roy's first sessions took to settle. With the
   * prior above one answer adds little certainty to a pair (its information is about 1.6 against a prior of 25), so the
   * best duel's value falls slowly (0.28 to 0.13 over 55 simulated answers) and the pause usually comes first.
   */
  settle_information: 0.05,
  min_answers: 10,
  /** Answers per sitting before it pauses: careful answers last about 20-30 per sitting (conjoint practice). */
  session_pause: 30,
} as const;
