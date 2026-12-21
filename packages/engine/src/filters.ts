import type { ContextRules, Item, SlotRule, StylingRequest } from "@fit-check/schema";
import type { Slot } from "@fit-check/schema";
import {
  FORMALITY_HEADROOM,
  FORMALITY_SLACK,
  LAYER_BAND_C,
  OUTERWEAR_C,
  RAIN,
  WARM_DAY_ONLY_MIN_C,
  WEATHER_NEAREST,
  WEATHER_SLACK,
  WET_BY_MATERIAL,
  WET_OPEN_SHOE,
} from "./config";

/**
 * Stage 1: hard filters. Pure, no scoring. Whatever survives here is allowed to be
 * suggested; whatever is cut here can never be rescued by the LLM.
 */

export function slotOf(item: Item): Slot | null {
  switch (item.tags.category) {
    case "top":
      return "top";
    case "bottom":
      return "bottom";
    case "shoes":
      return "shoes";
    case "layer":
      return "layer";
    case "outerwear":
      return "outerwear";
    default:
      // accessories are not part of the outfit composition
      return null;
  }
}

function passesSlotRule(item: Item, rule: SlotRule): boolean {
  const sub = item.tags.subcategory;
  if (rule.allow_subcategories.length > 0 && !rule.allow_subcategories.includes(sub)) return false;
  if (rule.deny_subcategories.includes(sub)) return false;
  if (rule.deny_patterns.includes(item.tags.pattern)) return false;
  if (rule.deny_materials.includes(item.tags.material)) return false;
  if (rule.min_formality !== undefined && item.tags.formality < rule.min_formality) return false;
  return true;
}

/**
 * Weather fit for one item. The base outfit (top, bottom, shoes) is worn all day, so it must cover the whole day:
 * not too cold for the morning, not too warm for the afternoon. A layer only needs to overlap the day, because it
 * comes off. With a layer on, the top no longer has to keep you warm by itself, only cool enough for the peak.
 *
 * don't touch / overlap-only (the v1 rule) let shorts and slides through on a 16-24C day (their range starts at 22C
 * but overlaps), producing "shorts + sweater". The slack values absorb the coarse sheet ranges (5/14/22 to 19/26/40).
 */
function passesWeather(item: Item, slot: Slot, req: StylingRequest, layered: boolean): boolean {
  return weatherMiss(item, slot, req, layered) === 0;
}

/**
 * How many degrees the day goes past the item's range plus the slack, under the same rule as passesWeather: 0 when
 * it passes, Infinity when it can never be offered (a warm-day-only garment on a cold morning, a layer or coat that
 * does not meet the day at all). The nearest-miss fallback ranks by this.
 */
function weatherMiss(item: Item, slot: Slot, req: StylingRequest, layered: boolean): number {
  const { temp_min_c: dayMin, temp_max_c: dayMax } = req.weather;
  const { temp_min_c: itemMin, temp_max_c: itemMax } = item.tags;
  // A layer or a coat comes off, so it only has to meet the day somewhere.
  if (slot === "layer" || slot === "outerwear") return itemMin <= dayMax && itemMax >= dayMin ? 0 : Infinity;
  // don't touch / Infinity, not a large number: the nearest-miss fallback must never bring slides or shorts back on
  // a cold morning, whatever else the wardrobe lacks.
  const warmOnly = WARM_DAY_ONLY_MIN_C[item.tags.subcategory];
  if (warmOnly !== undefined && dayMin < warmOnly) return Infinity;
  const tooColdBy = Math.max(0, itemMin - WEATHER_SLACK.cold_c - dayMin);
  const tooWarmBy = Math.max(0, dayMax - itemMax - WEATHER_SLACK.warm_c);
  // Under a layer the top does not keep you warm, so only the afternoon counts.
  if (slot === "top" && layered) return tooWarmBy;
  return tooColdBy + tooWarmBy;
}

/** The slots worn all day: the outfit cannot go without them, so the weather rule may never leave them empty. */
const BASE_SLOTS = ["top", "bottom", "shoes"] as const;

/** How a shoe takes a wet day, 0..1 (config WET_BY_MATERIAL; the same number vector.ts gives the score). */
export function shoeWetness(item: Item): number {
  return item.tags.subcategory === "sandals" ? WET_OPEN_SHOE : WET_BY_MATERIAL[item.tags.material];
}

/**
 * Rain as a hard rule (PRD 5.1): on a day whose rain probability reaches RAIN.gate, shoes that cannot take it (suede,
 * canvas, open shoes) are not offered. Never empties the slot: when no shoe would be left, the rule is dropped for
 * the day and the score's rain term still ranks the least bad first.
 */
function rainGate(shoes: Item[], req: StylingRequest): Item[] {
  if (req.weather.rain_probability < RAIN.gate) return shoes;
  const dry = shoes.filter((s) => shoeWetness(s) > RAIN.gate_max_wet);
  return dry.length > 0 ? dry : shoes;
}

/**
 * Rain for a coat: at RAIN.gate and above, one that cannot take rain (suede, cotton) is not offered unless no other is
 * left. Material is the only signal the tags have; most coats are tagged `unknown` and pass.
 */
function rainGateOuterwear(coats: Item[], req: StylingRequest): Item[] {
  if (req.weather.rain_probability < RAIN.gate) return coats;
  const dry = coats.filter((c) => WET_BY_MATERIAL[c.tags.material] > RAIN.gate_max_wet);
  return dry.length > 0 ? dry : coats;
}

/**
 * Per-item formality is only a coarse gate (band minus the slot's slack); the real check is the outfit's weighted
 * mean in candidates.ts. Judging each item against the full band emptied whole slots (no shoes for a warm date).
 */
function passesFormality(item: Item, slot: Slot, context: ContextRules): boolean {
  const [lo, hi] = context.formality_range;
  // A slot's own floor replaces the coarse one. The contexts that set one (date, interview: shoes 4) set it above the
  // coarse floor, so for them nothing changes; Yom Kippur sets 1 for any non-leather shoe.
  const floor = (slot === "layer" || slot === "outerwear" ? undefined : context[slot].min_formality) ?? lo - FORMALITY_SLACK[slot];
  return item.tags.formality >= floor && item.tags.formality <= hi + FORMALITY_HEADROOM[slot];
}

/**
 * The context's own hard rules for one item in its own slot: the coarse formality gate, and for top, bottom and
 * shoes the slot's allow / deny lists and patterns. Weather, status and availability are not part of it: they
 * belong to the day and the item's state, not to the context. hardFilter uses this, so anything else that asks
 * "is this OK for Shabbat" (the wardrobe's filter chip) agrees with what the stylist may suggest.
 *
 * An item with no slot (accessories) is not constrained by any context rule and passes; hardFilter
 * leaves it out of outfits for a different reason (not part of the composition).
 * @param item any item; its status and availability are ignored.
 * @param context e.g. `DEFAULT_CONTEXT_RULES.shabbat`.
 * @returns true when the rules let the item into its slot.
 */
export function passesContextRules(item: Item, context: ContextRules): boolean {
  const slot = slotOf(item);
  if (!slot) return true;
  if (!passesFormality(item, slot, context)) return false;
  // Layers and coats are judged on formality only, not by subcategory whitelists; otherwise shabbat (button_down
  // only) would forbid a sweater over the shirt.
  return slot === "layer" || slot === "outerwear" || passesSlotRule(item, context[slot]);
}

/** Whether the day's outfits have a layer: always, maybe (both kinds offered), or never (LAYER_BAND_C). */
export type LayerBand = "required" | "optional" | "none";

/** The layer band for a day, by its minimum temperature. Pure. */
export function layerBand(weather: StylingRequest["weather"]): LayerBand {
  if (weather.temp_min_c >= LAYER_BAND_C.none_from) return "none";
  return weather.temp_min_c < LAYER_BAND_C.required_below ? "required" : "optional";
}

/**
 * Whether the day's outfits have a coat over them (OUTERWEAR_C): a cold day, or a rainy day that is not warm. Pure.
 */
export function outerwearNeeded(weather: StylingRequest["weather"]): boolean {
  if (weather.temp_min_c < OUTERWEAR_C.required_below) return true;
  return weather.rain_probability >= RAIN.gate && layerBand(weather) !== "none";
}

/**
 * Whether a top is warm enough to be worn with nothing over it on this day: the full weather rule, morning included.
 * hardFilter admits tops by the layered rule whenever a layer may be worn, so on an optional-layer day the candidates
 * ask this of the top of every outfit that goes without one.
 */
export function topWarmAlone(top: Item, req: StylingRequest): boolean {
  return passesWeather(top, "top", req, false);
}

/**
 * Returns the wearable items grouped by slot. The `layer` slot is filled only when the day's layer band allows one
 * (layerBand); on a "none" day it is empty, so no combination includes a layer. The `outerwear` slot is filled only
 * when the day needs a coat (outerwearNeeded). Tops are admitted by the layered rule
 * (the afternoon only) whenever a layer may be worn; an outfit without one must also pass topWarmAlone.
 *
 * When no top, trousers or shoe passes the weather rule but some pass everything else, that slot takes the ones that
 * miss the day by the least (WEATHER_NEAREST) instead of staying empty: an empty base slot meant no outfit at all on
 * a wide winter day. The score's comfort term already ranks them below anything that fits.
 */
export function hardFilter(items: Item[], req: StylingRequest): Record<Slot, Item[]> {
  return filterSlots(items, req).slots;
}

/** hardFilter, plus which base slots were filled by the nearest-miss fallback (fitsWeather needs to know). */
function filterSlots(items: Item[], req: StylingRequest): { slots: Record<Slot, Item[]>; nearest: Set<Slot> } {
  const out: Record<Slot, Item[]> = { top: [], bottom: [], shoes: [], layer: [], outerwear: [] };
  const misses: Record<Slot, Array<{ item: Item; miss: number }>> = { top: [], bottom: [], shoes: [], layer: [], outerwear: [] };
  const nearest = new Set<Slot>();
  const needsLayer = layerBand(req.weather) !== "none";
  const needsCoat = outerwearNeeded(req.weather);

  for (const item of items) {
    // A `virtual` item (pre-purchase check, PRD 4.5) is only admitted when it is the anchor;
    // otherwise virtual items would leak into the daily outfit.
    const isVirtualAnchor = item.status === "virtual" && item.id === req.anchor_item_id;
    if ((item.status !== "active" && !isVirtualAnchor) || item.availability !== "home") continue;
    const slot = slotOf(item);
    if (!slot) continue;
    if (slot === "layer" && !needsLayer) continue;
    if (slot === "outerwear" && !needsCoat) continue;
    if (!passesContextRules(item, req.context)) continue;
    const miss = weatherMiss(item, slot, req, needsLayer);
    if (miss === 0) out[slot].push(item);
    else if (Number.isFinite(miss)) misses[slot].push({ item, miss });
  }
  // don't touch / after the loop, and only for an empty slot: one garment that fits the whole day must win over any
  // number that nearly do, or a fallback would put winter boots beside sneakers that fit.
  for (const slot of BASE_SLOTS) {
    if (out[slot].length > 0 || misses[slot].length === 0) continue;
    const best = Math.min(...misses[slot].map((m) => m.miss));
    out[slot] = misses[slot].filter((m) => m.miss <= best + WEATHER_NEAREST.band_c).map((m) => m.item);
    nearest.add(slot);
  }
  // don't touch / after the loop, not inside it: the rule is waived when it would leave no shoe, which needs the
  // whole slot. Yom Kippur's non-leather shoes are mostly canvas; on a rainy Yom Kippur this keeps them.
  out.shoes = rainGate(out.shoes, req);
  out.outerwear = rainGateOuterwear(out.outerwear, req);
  return { slots: out, nearest };
}

/**
 * Whether an outfit already chosen still passes the engine's own weather rules under a (newer) forecast: every piece
 * passes the weather filter for its slot exactly as hardFilter judges it, a layer is not worn on a "none" day, a
 * "required" day has one whenever the pool offers a layer the hard filter would accept, and on an "optional" day an
 * outfit without one has a top warm enough alone (layerBand, topWarmAlone). A coat likewise: none on a day that does
 * not need one, and one on a day that does whenever the pool has one the hard filter accepts (outerwearNeeded).
 * Pure. Used by Today to decide whether a forecast that arrived after the outfit was drawn makes that outfit wrong
 * (say so) or only differently ranked (keep it quietly): a score change is never a reason to touch an outfit on screen.
 *
 * A top, trousers or shoe that misses the day is still right when hardFilter would offer it through the nearest-miss
 * fallback (nothing in the pool fits that slot, and it misses by little enough): the engine drew it for that reason,
 * so the forecast it was drawn for must not call it wrong.
 *
 * Temperature is judged, and rain for the shoes: on a day past RAIN.gate, a suede, canvas or open shoe makes the outfit
 * wrong when the pool has a shoe that takes rain (the hard filter's own rule). Status, availability and the context's
 * rules are not weather and are not re-checked here.
 *
 * @param outfit the garments on screen (pieces with no slot, accessories, are ignored).
 * @param pool the garments the day may offer, used only to know whether a layer or a coat exists for a cold day.
 * @param req the request with the new forecast, after the day's nudges (adjustRequest).
 * @returns true when the engine could still have suggested this outfit on weather; never throws.
 */
export function fitsWeather(outfit: readonly Item[], pool: readonly Item[], req: StylingRequest): boolean {
  const band = layerBand(req.weather);
  const hasLayer = outfit.some((i) => slotOf(i) === "layer");
  if (hasLayer && band === "none") return false;
  for (const item of outfit) {
    const slot = slotOf(item);
    if (!slot) continue;
    // On an optional-layer day a top with nothing over it is judged by the full rule (the morning too), as the
    // candidates judge it. On a required day the top keeps the layered rule even without a layer: that happens only
    // when the pool has no layer at all, and the candidates then offered the best tops there were.
    if (passesWeather(item, slot, req, hasLayer || band === "required")) continue;
    if (!admittedAsNearest(item, slot, pool, req)) return false;
  }
  const coat = outerwearNeeded(req.weather);
  const hasCoat = outfit.some((i) => slotOf(i) === "outerwear");
  if (hasCoat && !coat) return false;
  if ((band === "required" && !hasLayer) || (coat && !hasCoat)) {
    const admitted = hardFilter([...pool], req);
    if (band === "required" && !hasLayer && admitted.layer.length > 0) return false;
    if (coat && !hasCoat && admitted.outerwear.length > 0) return false;
  }
  const shoe = outfit.find((i) => slotOf(i) === "shoes");
  if (shoe && req.weather.rain_probability >= RAIN.gate && shoeWetness(shoe) <= RAIN.gate_max_wet) {
    const pass = hardFilter([...pool, shoe], req).shoes;
    if (!pass.some((s) => s.id === shoe.id)) return false;
  }
  return true;
}

/** Whether hardFilter, over the pool with this item in it, fills the item's slot by the fallback and keeps the item. */
function admittedAsNearest(item: Item, slot: Slot, pool: readonly Item[], req: StylingRequest): boolean {
  // The pool usually holds the item already; a second copy would not change the slot, but keep the input honest.
  const { slots, nearest } = filterSlots([...pool.filter((p) => p.id !== item.id), item], req);
  return nearest.has(slot) && slots[slot].some((i) => i.id === item.id);
}
