import type { Slot } from "@fit-check/schema";
import { Image, type ImageContentPosition, type ImageLoadEventData } from "expo-image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from "react";
import { PixelRatio, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { needsFullCutout } from "../item-art/cutoutSource";
import { ItemArt, useGarmentPicture } from "../item-art/ItemArt";
import { tileTone } from "../../theme/tileTone";
import { colors, motion } from "../../theme/tokens";
import { arrivalOf } from "./flatLayArrival";
import { Icon } from "./Icon";
import { focusRingProps, timing, usePressFeedback, useRtl } from "./interaction";
import { useOriginVisibility } from "./originVisibility";
import type { TileItem } from "./Tile";

/**
 * Which side of the garment its number sits on: `below-start` = under the garment, aligned with its start edge;
 * `end-top` = past its end edge, aligned with its top; and so on. Measured from the garment as drawn, not from its
 * box, so the number stays beside the cloth whatever the photo's shape.
 */
export type FlatLayNumberSide = "below-start" | "below-end" | "above-start" | "above-end" | "start-top" | "end-top";

/**
 * Where one garment lies on the flat-lay. Every number is a percentage of the surface: `start` and `width` of its
 * width, `top` and `height` of its height. Logical `start`, so RTL mirrors the whole table with no second config.
 */
export type FlatLayPlacement = {
  start: number;
  top: number;
  width: number;
  height: number;
  /** Where the garment sits inside its box when its shape leaves room (`contain`). */
  alignX: "start" | "center" | "end";
  alignY: "top" | "center" | "bottom";
  /** Where the 01-04 index goes, relative to the drawn garment. Always into empty table, never onto cloth. */
  num: FlatLayNumberSide;
};

/**
 * Arrangements by what the outfit holds: `three` top, bottom, shoes; `four` adds a layer; `coat` adds a coat and no
 * layer; `five` both (the coat, 2026-12-06). Slots are the schema's.
 */
export type FlatLayConfig = {
  three: Record<"top" | "bottom" | "shoes", FlatLayPlacement>;
  four: Record<"top" | "bottom" | "shoes" | "layer", FlatLayPlacement>;
  coat: Record<"top" | "bottom" | "shoes" | "outerwear", FlatLayPlacement>;
  five: Record<Slot, FlatLayPlacement>;
};

/** Which arrangement a set of slots takes (FlatLayConfig). */
export type FlatLayArrangement = keyof FlatLayConfig;

/** The arrangement for the slots on the table, offered empty slots included. */
export function arrangementOf(slots: Iterable<Slot>): FlatLayArrangement {
  const set = new Set(slots);
  const layer = set.has("layer");
  if (set.has("outerwear")) return layer ? "five" : "coat";
  return layer ? "four" : "three";
}

/**
 * The Today composition (DESIGN.md section 3 "היום" item 2), tuned by looking at real outfits at 360-1280px.
 * Boxes are bounding boxes per garment kind and `contain` does the rest: trousers get a tall narrow box, shoes a
 * short one, so each lands at a believable size relative to the others whatever the photo's crop.
 */
export const FLAT_LAY: FlatLayConfig = {
  three: {
    top: { start: 5, top: 5, width: 58, height: 44, alignX: "center", alignY: "top", num: "below-start" },
    bottom: { start: 43, top: 20, width: 44, height: 72, alignX: "center", alignY: "center", num: "end-top" },
    shoes: { start: 12, top: 72, width: 30, height: 22, alignX: "end", alignY: "bottom", num: "above-start" },
  },
  four: {
    layer: { start: 3, top: 3, width: 54, height: 42, alignX: "start", alignY: "top", num: "below-start" },
    top: { start: 13, top: 11, width: 50, height: 40, alignX: "center", alignY: "top", num: "end-top" },
    bottom: { start: 43, top: 20, width: 44, height: 72, alignX: "center", alignY: "center", num: "end-top" },
    shoes: { start: 12, top: 72, width: 30, height: 22, alignX: "end", alignY: "bottom", num: "above-start" },
  },
  // The coat lies open behind everything, across the end side's upper half; the trousers drop below it and the top
  // keeps the start side. Both numbers go under their garments on the end side: the coat leaves table there below
  // its hem, and the trousers stop short of the bottom edge to leave a line for theirs. Beside the trousers' top the
  // number would land on the shirt, beside the coat's top it read as the knit's.
  coat: {
    outerwear: { start: 40, top: 2, width: 58, height: 50, alignX: "end", alignY: "top", num: "below-end" },
    top: { start: 3, top: 6, width: 50, height: 40, alignX: "start", alignY: "top", num: "below-start" },
    bottom: { start: 40, top: 30, width: 44, height: 62, alignX: "center", alignY: "bottom", num: "below-end" },
    shoes: { start: 8, top: 72, width: 30, height: 22, alignX: "end", alignY: "bottom", num: "above-start" },
  },
  // As `coat`, with the knit under the top on the start side. The knit's number goes above it, in the corner the
  // table leaves free, so it doesn't stack against the top's number under both.
  five: {
    outerwear: { start: 40, top: 2, width: 58, height: 50, alignX: "end", alignY: "top", num: "below-end" },
    layer: { start: 2, top: 7, width: 50, height: 36, alignX: "start", alignY: "top", num: "above-start" },
    top: { start: 10, top: 14, width: 44, height: 32, alignX: "center", alignY: "top", num: "below-start" },
    bottom: { start: 40, top: 30, width: 44, height: 62, alignX: "center", alignY: "bottom", num: "below-end" },
    shoes: { start: 8, top: 72, width: 30, height: 22, alignX: "end", alignY: "bottom", num: "above-start" },
  },
};

/** Paint order: what lies underneath first (DESIGN.md: coat, layer, bottom, top, shoes). */
const Z_ORDER: readonly Slot[] = ["outerwear", "layer", "bottom", "top", "shoes"];

/** Height / width of the surface (4:5). */
export const FLAT_LAY_ASPECT = 1.25;

const RISE = 8;
/** Space between a garment's edge and its number, px. */
const NUM_GAP = 8;
/** The number's own box at num-sm: two mono digits (2 × 7.2) and one 18px line. */
const NUM_W = 15;
const NUM_H = 18;
/** Numbers never sit closer than this to the surface edge, px. */
const NUM_INSET = 8;
/** Until the surface has been measured: a common phone width, only to place numbers on the first frame. */
const DEFAULT_WIDTH = 390;
/** How long the surface must keep its width before a full cutout is asked for by it. */
const STILL_MS = 300;

/**
 * A slot offered but not filled yet (the build screen): drawn as a plain rectangle at that slot's place and size,
 * with an `add` glyph and the slot's name in `meta`. Pressing it is `onPressPiece(slot)`, like a garment.
 */
export type FlatLayEmptySlot = {
  slot: Slot;
  /** The slot's name as shown on the rectangle ("חלק עליון"). */
  label: string;
  /** Screen-reader name of the rectangle's button ("Choose a top"). */
  accessibilityLabel: string;
};

export type FlatLayPiece = {
  slot: Slot;
  item: TileItem;
  /** "01".."04", shared with the caption list so picture and legend agree. */
  index: string;
  /** Screen-reader label for the garment's button, in the active language. */
  accessibilityLabel: string;
};

type Props = {
  pieces: readonly FlatLayPiece[];
  /** Press on a garment. Absent = the garments are pictures, not buttons. */
  onPressPiece?: (slot: Slot) => void;
  /**
   * False takes the garments out of the web keyboard tab order (still pressable by pointer and touch, still named
   * for screen readers). Use it when another control beside the picture does the same thing in reading order: the
   * garments are painted in z-order, so Tab would otherwise walk them out of 01-04 order. Default true.
   */
  pieceFocusable?: boolean;
  /**
   * Changes when the whole outfit is replaced by something that animates on its own (a skip). Then pieces swap
   * instantly instead of cross-fading one by one, so the old outfit never ghosts through the new one.
   */
  instantKey?: string | number;
  /**
   * Changes when the outfit is replaced by another one in place (Today's day tabs): every garment cross-fades in
   * motion.state with no movement (no 8px rise), and under reduced motion the change is immediate. Wins over
   * `instantKey` when both change in the same render.
   */
  fadeKey?: string | number;
  /** `none` full-bleed on phones; `md` (6) as a framed image in the desktop column. */
  radius?: "none" | "md";
  /** Lists the pieces; the surface is a group, its garments stay individually reachable. */
  accessibilityLabel: string;
  /**
   * Animated style for the garments layer only (Today's swipe moves the clothes, not the table). The surface
   * clips it, so garments slide out over its edge rather than over the page.
   */
  contentStyle?: ComponentProps<typeof Animated.View>["style"];
  /** Draw the 01-04 numbers beside the garments. Off for small surfaces, where they would only crowd the cloth. */
  numbered?: boolean;
  /**
   * Receives, per garment, an invisible node laid exactly over the drawn garment (not its box), and null when it
   * unmounts: the item screen's shared element measures it to start and end its flight on the cloth itself.
   */
  onPieceNode?: (itemId: string, node: ComponentRef<typeof View> | null) => void;
  /**
   * The tallest the surface may be, px (Today on a phone: the space left above the bar). The surface stays full
   * width and only gets shorter; the garments and numbers are laid out in a centred 4:5 frame of that height, so
   * the composition is the same, slightly smaller. Absent = a plain 4:5 surface, as every other caller has.
   */
  maxHeight?: number;
  /**
   * Slots offered with no garment yet (the build screen). Each is a rectangle in the empty tone at its slot's place,
   * in the same paint order as the garments. An offered layer counts as a fourth piece: the four-piece arrangement is
   * used from the start, so choosing a garment never moves the others. A slot listed here and also in `pieces` shows
   * the garment.
   */
  emptySlots?: readonly FlatLayEmptySlot[];
  /**
   * False: a garment that arrives (or is swapped) only cross-fades, with no 8px rise, and under reduced motion it is
   * there at once. The build screen uses it: a choice must never look like the table moving. Default true (Today).
   */
  rise?: boolean;
};

/**
 * The tone of an empty slot's rectangle on a surface: `tile-deep` on the usual `tile` ground; `tile` when the ground
 * itself is `tile-deep` (a light garment was chosen), where a `tile-deep` rectangle would vanish into it.
 */
export function emptySlotTone(surface: "tile" | "tile-deep"): "tile" | "tile-deep" {
  return surface === "tile" ? "tile-deep" : "tile";
}

/** The surface's ground: `tile-deep` when any piece is light, so a white shirt stays readable; otherwise `tile`. */
export function flatLayTone(pieces: readonly Pick<FlatLayPiece, "item">[]): "tile" | "tile-deep" {
  return pieces.some((p) => tileTone(p.item.tags.color_hex) === "tile-deep") ? "tile-deep" : "tile";
}

/**
 * Flat-lay surface: one tile-toned 4:5 ground with the garments themselves on it as transparent cutouts, laid out
 * like a stylist's table (FLAT_LAY). No frames, no shadows (DESIGN.md section 1). The ground is `tile-deep` when any
 * piece is light, so a white shirt stays readable; otherwise `tile`. A mono 01-04 sits beside each garment.
 *
 * When one garment changes (a swap) the old one fades out while the new one fades in and rises 8px, 180ms.
 * Reduced motion: opacity only. A garment without a photo shows its drawing (ItemArt).
 *
 * The garments arrive together: an outfit is one picture, so nothing enters until every photo of the set has loaded
 * (or failed), and what was there before stays until then. After motion.arrivalCapMs the ones that have loaded
 * enter anyway, so one slow photo never leaves the table empty.
 */
export function FlatLay({
  pieces,
  onPressPiece,
  pieceFocusable = true,
  instantKey,
  fadeKey,
  radius = "none",
  accessibilityLabel,
  contentStyle,
  numbered = true,
  onPieceNode,
  maxHeight,
  emptySlots,
  rise = true,
}: Props) {
  const arrangement = arrangementOf([...pieces.map((p) => p.slot), ...(emptySlots ?? []).map((e) => e.slot)]);
  const filled = new Set(pieces.map((p) => p.slot));
  const ordered = Z_ORDER.flatMap((slot) => pieces.filter((p) => p.slot === slot));
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  // Height / width of each photo, by item id, as it loads; the numbers need the drawn shape, not the box.
  const [aspects, setAspects] = useState<Readonly<Record<string, number>>>({});
  // Item ids whose photo has loaded or failed. Never cleared: a garment that comes back is still in the image cache.
  const [settled, setSettled] = useState<ReadonlySet<string>>(NONE_SETTLED);
  const onSettled = useCallback((id: string) => {
    setSettled((cur) => (cur.has(id) ? cur : new Set(cur).add(id)));
  }, []);
  // Item ids whose photo is in neither store: their drawing stands in (GarmentImage), and their number sits by it.
  const [lost, setLost] = useState<ReadonlySet<string>>(NONE_SETTLED);
  const onLost = useCallback((id: string) => {
    setLost((cur) => (cur.has(id) ? cur : new Set(cur).add(id)));
  }, []);
  const onAspect = useCallback((id: string, aspect: number) => {
    setAspects((cur) => (cur[id] === aspect ? cur : { ...cur, [id]: aspect }));
    // A photo that could not be had without a connection has come after all: its number moves from the drawing to it.
    setLost((cur) => (cur.has(id) ? new Set([...cur].filter((x) => x !== id)) : cur));
  }, []);
  const isDrawing = (item: TileItem) => !item.cutout_path || lost.has(item.id);
  const arrival = arrivalOf(ordered, settled);
  // The set the cap ran out for. Keyed on the whole set, not on what is still missing, so the wait is one cap,
  // however many photos trickle in meanwhile. It counts from the first thing of the set that is there to show
  // (`started`), not from the mount: see flatLayArrival.ts.
  const [cappedKey, setCappedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!arrival.pending || !arrival.started) return;
    const t = setTimeout(() => setCappedKey(arrival.key), motion.arrivalCapMs);
    return () => clearTimeout(t);
  }, [arrival.key, arrival.pending, arrival.started]);
  const ready = !arrival.pending || cappedKey === arrival.key;
  // After the cap a garment still waits for its own photo: it then fades in late instead of popping, and in a swap the
  // old garment is never faded out into an empty slot.
  const entering = ordered.filter((p) => ready && (p.item.cutout_path === null || settled.has(p.item.id)));
  const enteringIds = new Set(entering.map((p) => p.item.id));
  // What stands in each slot: the garment whose entrance has begun. A number belongs to it, never to a garment still
  // on its way. Without this a new outfit's numbers were drawn as each photo's shape came in, ahead of garments still
  // held back (independent check, 2026-12-06: numbers alone on an empty table for 600 ms after a skip), and with only
  // "has the set arrived" the number of a garment being swapped vanished for the whole wait while the old garment
  // stood there. A number is mounted when its slot gets a standing garment and fades in beside it (`NumberMark`);
  // while garments follow one another in a slot (a swap, a day tab) it stays. Derived during render so the numbers
  // and the garments change in the same commit.
  const [standing, setStanding] = useState<Standing>(NOTHING_STANDING);
  if (
    standing.arrangement !== arrangement ||
    standing.instantKey !== instantKey ||
    standing.fadeKey !== fadeKey ||
    entering.some((p) => standing.bySlot[p.slot]?.id !== p.item.id) ||
    Z_ORDER.some((slot) => standing.bySlot[slot] !== undefined && !filled.has(slot))
  ) {
    // Nothing stands any more after a change of arrangement (3, 4 or 5 pieces: every box moves and every garment is
    // mounted afresh) or after an instant change (a skip: `Piece` drops the old garments at once, see its `instant`).
    const skipped = standing.fadeKey === fadeKey && standing.instantKey !== instantKey;
    const gone = standing.arrangement !== arrangement || skipped;
    const bySlot: Partial<Record<Slot, TileItem>> = {};
    if (!gone) for (const slot of Z_ORDER) if (filled.has(slot)) bySlot[slot] = standing.bySlot[slot];
    for (const p of entering) bySlot[p.slot] = p.item;
    // A skip is a new look even where it keeps a garment: `wave` remounts every number, so the kept garment's number
    // fades in again beside it (see `Piece`, which makes the kept garment enter again).
    setStanding({ arrangement, instantKey, fadeKey, bySlot, wave: standing.wave + (skipped ? 1 : 0) });
  }
  // The ground follows what stands too: it used to turn with the pick, 600 ms before the garment it was chosen for.
  const tone = flatLayTone(ordered.map((p) => ({ item: (standing.arrangement === arrangement ? standing.bySlot[p.slot] : undefined) ?? p.item })));
  const [measured, setMeasured] = useState(false);
  const onLayout = (e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
    setMeasured(true);
  };
  // Capped: the height comes from the measured width here, not from aspectRatio + maxHeight, whose interplay differs
  // between Yoga and CSS. Until measured (DEFAULT_WIDTH is a guess) the plain 4:5 surface stands in, as without a cap.
  const height = maxHeight !== undefined && measured ? Math.min(width * FLAT_LAY_ASPECT, maxHeight) : null;
  // The 4:5 frame the composition is laid out in: the whole surface, or a centred column when the cap binds.
  const frameWidth = height !== null ? Math.min(width, height / FLAT_LAY_ASPECT) : width;
  // The width once it has stood still. Today's cap arrives in steps while the masthead and the bars are measured, and
  // the trousers' first, too large box sent for a full cutout nobody saw (independent check, 2026-12-23: 965 pixels
  // for a moment, 688 in the end). The light picture is on screen meanwhile, so the wait costs nothing.
  const [stillWidth, setStillWidth] = useState<number | null>(null);
  useEffect(() => {
    if (!measured) return;
    const t = setTimeout(() => setStillWidth(frameWidth), STILL_MS);
    return () => clearTimeout(t);
  }, [measured, frameWidth]);

  return (
    <View
      role="group"
      accessibilityLabel={accessibilityLabel}
      onLayout={onLayout}
      style={{
        width: "100%",
        ...(height !== null ? { height } : { aspectRatio: 1 / FLAT_LAY_ASPECT }),
        backgroundColor: colors[tone],
        borderRadius: radius === "md" ? 6 : 0,
        // don't touch / the surface clips and carries the tone, not the frame: a swiped outfit slides out over the
        // surface's full width, and a capped surface shows no edge or sliver where the centred frame ends.
        overflow: "hidden",
      }}
    >
      {/* The garments layer is the 4:5 frame: every placement, number, drawn rect and origin node is a percentage of
          it, so they stay true when the surface is capped, and the item flight (which measures the origin nodes in
          window coordinates) still starts on the cloth. */}
      <Animated.View
        style={[
          height !== null ? { height: "100%", width: frameWidth, alignSelf: "center" } : { position: "absolute", top: 0, bottom: 0, start: 0, end: 0 },
          contentStyle,
        ]}
      >
        {emptySlots
          ? Z_ORDER.map((slot) => {
              const empty = emptySlots.find((e) => e.slot === slot);
              const place = placementOf(arrangement, slot);
              // Always mounted while offered: it fades out under the garment that takes its place and back in when the
              // garment is removed, so the rectangle and the garment never swap in one frame.
              return empty && place ? (
                <EmptySlot
                  key={`e-${arrangement}-${slot}`}
                  empty={empty}
                  place={place}
                  shown={!filled.has(slot)}
                  tone={emptySlotTone(tone)}
                  surface={tone}
                  onPress={onPressPiece}
                  focusable={pieceFocusable}
                  // Under the garments of later slots, over those of earlier ones: the same paint order as the cloth.
                  zIndex={2 * Z_ORDER.indexOf(slot)}
                />
              ) : null;
            })
          : null}
        {ordered.map((p) => {
          const place = placementOf(arrangement, p.slot);
          // The arrangement is part of the identity: going from 3 to 4 pieces moves every box, and a garment that
          // changes place enters fresh rather than cross-fading across the table.
          return place ? (
            <Piece
              key={`${arrangement}-${p.slot}`}
              piece={p}
              place={place}
              sharp={needsFullCutout(stillWidth !== null ? longEdge(place, stillWidth) : null, PixelRatio.get(), p.item.thumb_path ?? null)}
              instantKey={instantKey}
              fadeKey={fadeKey}
              onPress={onPressPiece}
              focusable={pieceFocusable}
              onAspect={onAspect}
              onSettled={onSettled}
              onLost={onLost}
              ready={enteringIds.has(p.item.id)}
              rise={rise}
              zIndex={emptySlots ? 2 * Z_ORDER.indexOf(p.slot) + 1 : undefined}
              // Until the photo's shape is known its box stands in; a flight then starts slightly off the cloth.
              drawn={onPieceNode ? drawnOf(place, isDrawing(p.item) ? DRAWING_ASPECT : aspects[p.item.id], isDrawing(p.item)) : null}
              onNode={onPieceNode ? (node) => onPieceNode(p.item.id, node) : undefined}
            />
          ) : null;
        })}
        {ordered.map((p) => {
          // The garment that stands in the slot, which during a swap is still the old one.
          const shown = standing.arrangement === arrangement ? standing.bySlot[p.slot] : undefined;
          if (!numbered || !shown) return null;
          const place = placementOf(arrangement, p.slot);
          const drawing = isDrawing(shown);
          const aspect = drawing ? DRAWING_ASPECT : aspects[shown.id];
          // Hidden until the photo's shape is known, so a number never jumps from the box corner to the cloth.
          if (!place || aspect === undefined) return null;
          const at = numberPosition(place, aspect, frameWidth, drawing);
          return (
            <NumberMark key={`n-${arrangement}-${p.slot}-${standing.wave}`} start={at.start} top={at.top}>
              {p.index}
            </NumberMark>
          );
        })}
      </Animated.View>
    </View>
  );
}

/**
 * One garment's number. Mounted when its slot gets a standing garment, and fades in on the next frame over 180ms:
 * the same frame and length as the garment's own entrance (see Piece), so neither is ever ahead of the other. It
 * stays mounted while garments follow one another in the slot, so a swap or a day tab moves it without a blink.
 */
function NumberMark({ start, top, children }: { start: number; top: number; children: ReactNode }) {
  const o = useSharedValue(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => o.set(withTiming(1, timing(motion.stateMs))));
    return () => cancelAnimationFrame(frame);
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.get() }));
  return (
    // Numbers are a legend, not targets; the garment and its caption row are the buttons.
    <Animated.View pointerEvents="none" style={[{ position: "absolute", start: `${start}%`, top: `${top}%` }, style]}>
      <Text accessibilityElementsHidden importantForAccessibility="no" className="font-mono text-num-sm text-ink-soft">
        {children}
      </Text>
    </Animated.View>
  );
}

/**
 * The drawn garment as percentages of its own box (where `Piece` lays the origin node), or the whole box while the
 * photo's shape is unknown.
 */
function drawnOf(place: FlatLayPlacement, aspect: number | undefined, centred: boolean): Percents {
  if (aspect === undefined) return { start: 0, top: 0, width: 100, height: 100 };
  const r = drawnRect(place, aspect, centred);
  return {
    start: ((r.start - place.start) / place.width) * 100,
    top: ((r.top - place.top) / place.height) * 100,
    width: (r.width / place.width) * 100,
    height: (r.height / place.height) * 100,
  };
}

type Percents = { start: number; top: number; width: number; height: number };

/** ItemArt draws into a square viewBox, centred (`xMidYMid meet`). */
const DRAWING_ASPECT = 1;

function placementOf(arrangement: FlatLayArrangement, slot: Slot): FlatLayPlacement | undefined {
  const table: Partial<Record<Slot, FlatLayPlacement>> = FLAT_LAY[arrangement];
  return table[slot];
}

/**
 * Where a garment's number goes, as percentages of the surface. Works in surface-width units (the surface is
 * 1 wide, 1.25 high): the box from the config, the drawn garment inside it from the photo's aspect and the
 * alignment (exactly what `contain` + contentPosition draw), then the number beside the requested edge, clamped
 * inside the surface. Pure arithmetic, so the result is identical at every width except for the fixed px gap.
 */
export function numberPosition(place: FlatLayPlacement, aspect: number, surfaceWidth: number, centred: boolean): { start: number; top: number } {
  const W = Math.max(surfaceWidth, 1);
  const { gx, gy, gw, gh } = drawn(place, aspect, centred);
  const gap = NUM_GAP / W;
  const nw = NUM_W / W;
  const nh = NUM_H / W;
  const [x, y] = ((): [number, number] => {
    switch (place.num) {
      case "below-start":
        return [gx, gy + gh + gap];
      case "below-end":
        return [gx + gw - nw, gy + gh + gap];
      case "above-start":
        return [gx, gy - gap - nh];
      case "above-end":
        return [gx + gw - nw, gy - gap - nh];
      case "start-top":
        return [gx - gap - nw, gy];
      case "end-top":
        return [gx + gw + gap, gy];
    }
  })();
  const inset = NUM_INSET / W;
  const cx = Math.min(Math.max(x, inset), 1 - inset - nw);
  const cy = Math.min(Math.max(y, inset), FLAT_LAY_ASPECT - inset - nh);
  return { start: cx * 100, top: (cy / FLAT_LAY_ASPECT) * 100 };
}

/**
 * The drawn garment inside its box, as percentages of the surface: what `contain` + contentPosition actually fill.
 * @param aspect - the photo's height / width; 1 for a drawing (always centred).
 */
export function drawnRect(place: FlatLayPlacement, aspect: number, centred: boolean): { start: number; top: number; width: number; height: number } {
  const { gx, gy, gw, gh } = drawn(place, aspect, centred);
  return { start: gx * 100, top: (gy / FLAT_LAY_ASPECT) * 100, width: gw * 100, height: (gh / FLAT_LAY_ASPECT) * 100 };
}

/** The drawn garment in surface-width units (the surface is 1 wide, 1.25 high). */
function drawn(place: FlatLayPlacement, aspect: number, centred: boolean): { gx: number; gy: number; gw: number; gh: number } {
  const bx = place.start / 100;
  const by = (place.top / 100) * FLAT_LAY_ASPECT;
  const bw = place.width / 100;
  const bh = (place.height / 100) * FLAT_LAY_ASPECT;
  const tall = aspect * bw > bh;
  const gw = tall ? bh / aspect : bw;
  const gh = tall ? bh : bw * aspect;
  const alignX = centred ? "center" : place.alignX;
  const alignY = centred ? "center" : place.alignY;
  const gx = bx + (alignX === "start" ? 0 : alignX === "center" ? (bw - gw) / 2 : bw - gw);
  const gy = by + (alignY === "top" ? 0 : alignY === "center" ? (bh - gh) / 2 : bh - gh);
  return { gx, gy, gw, gh };
}

/** The longer side of a placement's box, in layout points, on a frame this wide. */
const longEdge = (place: FlatLayPlacement, frameWidth: number) =>
  Math.max((place.width / 100) * frameWidth, (place.height / 100) * frameWidth * FLAT_LAY_ASPECT);

/** expo-image positions in physical edges; the config speaks start/end, so the side flips with the direction. */
function contentPosition(place: FlatLayPlacement, rtl: boolean): ImageContentPosition {
  const v = place.alignY === "top" ? 0 : place.alignY === "bottom" ? "100%" : "50%";
  const x = place.alignX === "center" ? "50%" : (place.alignX === "start") !== rtl ? 0 : "100%";
  return { top: v, left: x };
}

function GarmentImage({
  item,
  place,
  sharp,
  onAspect,
  onSettled,
  onLost,
}: {
  item: TileItem;
  place: FlatLayPlacement;
  /** The box is large enough for the full cutout to show; else the thumbnail is all that is loaded. */
  sharp: boolean;
  onAspect?: (id: string, aspect: number) => void;
  /** The photo has loaded or failed: it no longer holds the outfit's arrival back. */
  onSettled?: (id: string) => void;
  /** The photo is in neither store; the drawing is shown instead. */
  onLost?: (id: string) => void;
}) {
  const rtl = useRtl();
  const picture = useGarmentPicture(item.cutout_path, item.thumb_path, sharp);
  // Neither store has it: the drawing is what a garment without a photo looks like everywhere else. The slot once
  // showed nothing at all, with no number (independent check, 2026-12-06).
  const { gone } = picture;
  useEffect(() => {
    if (!gone) return;
    onLost?.(item.id);
    onSettled?.(item.id);
  }, [gone, item.id, onLost, onSettled]);
  if (!picture.uri) return <ItemArt tags={item.tags} />;
  const image = (
    <Image
      // don't touch / the thumbnail first, then the full cutout where the box can show it: the hero is up to 560 wide
      // at 2-3x density, but waiting for four full cutouts kept a phone's table empty for seconds (Roy, 2026-12-23).
      source={{ uri: picture.uri }}
      // don't touch / a failure settles only when no address is left (the effect above). Settling on the first one let a
      // garment whose thumbnail is missing enter with no picture: a swap faded the old shirt into an empty slot for a
      // second while the cutout loaded (independent check, 2026-12-23). The cap still bounds an address that hangs.
      onError={picture.onError}
      contentFit="contain"
      contentPosition={contentPosition(place, rtl)}
      cachePolicy="memory-disk"
      // don't touch / the garment, not the address: a key that changed with the address would blank the thumbnail
      // while the full cutout loads.
      recyclingKey={item.id}
      onLoad={(e: ImageLoadEventData) => {
        const { width, height } = e.source;
        // From the first picture only: the thumbnail's rounded shape differs by a hair, and the number would shift.
        if (picture.first && width > 0 && height > 0) onAspect?.(item.id, height / width);
        picture.onLoad();
        onSettled?.(item.id);
      }}
      style={{ width: "100%", height: "100%" }}
      accessibilityIgnoresInvertColors
    />
  );
  // Asked for again after it could not be had (pictureRetry.ts): the drawing stays beneath until the photo is here.
  return (
    <>
      {gone ? (
        <View style={{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0 }}>
          <ItemArt tags={item.tags} />
        </View>
      ) : null}
      {image}
    </>
  );
}

const NONE_SETTLED: ReadonlySet<string> = new Set();
/** See `standing` in FlatLay. */
type Standing = { arrangement: FlatLayArrangement; instantKey: Key; fadeKey: Key; bySlot: Partial<Record<Slot, TileItem>>; wave: number };
const NOTHING_STANDING: Standing = { arrangement: "three", instantKey: undefined, fadeKey: undefined, bySlot: {}, wave: 0 };

type Key = string | number | undefined;
/** `still`: the last change came with a new fadeKey, so it cross-fades without the rise. */
/** `entered`: the current garment's entrance has begun, so it (and no longer `prev`) is what stands in the slot. */
type Layers = { cur: TileItem; prev: TileItem | null; entered: boolean; instantKey: Key; fadeKey: Key; still: boolean; run: number };

function Piece({
  piece,
  place,
  sharp,
  instantKey,
  fadeKey,
  onPress,
  focusable,
  onAspect,
  onSettled,
  onLost,
  ready,
  drawn,
  onNode,
  rise: riseOn = true,
  zIndex,
}: {
  piece: FlatLayPiece;
  place: FlatLayPlacement;
  /** See GarmentImage's `sharp`. */
  sharp: boolean;
  instantKey: Key;
  fadeKey: Key;
  onPress?: (slot: Slot) => void;
  focusable: boolean;
  onAspect: (id: string, aspect: number) => void;
  onSettled: (id: string) => void;
  onLost: (id: string) => void;
  /** The outfit's photos are in (or the cap ran out) and so is this garment's own: it may enter. Until then the old one stays. */
  ready: boolean;
  /** Where the garment is drawn inside the box; with `onNode`, an invisible node is laid there for the flight. */
  drawn?: Percents | null;
  onNode?: (node: ComponentRef<typeof View> | null) => void;
  /** See FlatLay's `rise`. */
  rise?: boolean;
  zIndex?: number;
}) {
  const reduce = useReducedMotion();
  const { onPressIn, onPressOut, pressStyle } = usePressFeedback();
  // The item screen hides this garment while its shared-element copy flies to or from here.
  const { attach: attachOrigin, style: originStyle } = useOriginVisibility(onNode);
  const [layers, setLayers] = useState<Layers>({ cur: piece.item, prev: null, entered: false, instantKey, fadeKey, still: false, run: 0 });
  // Derived during render (not in an effect) so the outgoing garment is still mounted in the very commit the new
  // one arrives; an effect would paint one frame with the new garment at full opacity first.
  if (layers.cur.id !== piece.item.id || layers.instantKey !== instantKey || layers.fadeKey !== fadeKey) {
    const still = layers.fadeKey !== fadeKey;
    const instant = !still && layers.instantKey !== instantKey;
    if (layers.cur.id === piece.item.id) {
      // don't touch / a skip that keeps this garment still makes it leave and enter again (`run`), with the rest of the
      // new look. It used to stand through the skip while its neighbours left and its number went with them: half a
      // table without numbers for as long as the new photos took (measured 420 ms, once skips began to offer looks
      // that share garments).
      setLayers({ ...layers, prev: null, instantKey, fadeKey, still, ...(instant ? { entered: false, run: layers.run + 1 } : null) });
    } else {
      // don't touch / the outgoing layer is the garment that STANDS, not simply the last one asked for. A second swap
      // while the first one's photo was still loading made the never-shown garment the outgoing layer and dropped the
      // one on the table: an empty slot for as long as the photo took, then the abandoned garment popping in
      // (independent check, 2026-12-06: 1.5 s, and older than that day's changes).
      const standing = layers.entered ? layers.cur : layers.prev;
      // Back to the garment that stands (the swap was undone before its photo came): nothing to animate.
      const back = !instant && standing?.id === piece.item.id;
      setLayers({ cur: piece.item, prev: instant || back ? null : standing, entered: back, instantKey, fadeKey, still, run: layers.run });
    }
  }
  // 1 = settled. A fresh mount enters too: a piece that appears (a layer added) should not pop in.
  const p = useSharedValue(0);
  // How far the incoming garment rises: RISE for a swap, 0 for a tab change or reduced motion. A shared value set with
  // the animation, not a render value read in the style: the browser check showed a closure-captured flag still rising.
  const rise = useSharedValue(reduce ? 0 : RISE);
  const curId = layers.cur.id;
  // One entrance: this garment, this time. The same garment enters again after a skip that kept it.
  const entrance = `${layers.run}:${curId}`;
  // Without the rise every arrival is a still cross-fade, exactly like a tab change (instant under reduced motion).
  const still = layers.still || !riseOn;
  // The garment whose entrance has started. `ready` drops again whenever another garment of the outfit is replaced,
  // and that must not replay this one's entrance.
  const entered = useRef<string | null>(null);
  // don't touch / before the paint, not in the effect below: a garment that arrives while the last one stands at
  // p = 1 would otherwise be painted once at full opacity (a cached photo: one frame of the new garment, then gone,
  // then its fade).
  // The other branch is the swap that was undone: the garment that stands becomes the current one again, whole.
  useLayoutEffect(() => {
    p.set(entered.current === entrance ? 1 : 0);
  }, [p, entrance]);
  useEffect(() => {
    if (entered.current === entrance) return;
    // Held at 0: the incoming garment is invisible and the outgoing one (opacity 1 - p) stays whole until the set is in.
    if (!ready) {
      p.set(0);
      return;
    }
    const clear = () => setLayers((l) => (l.prev ? { ...l, prev: null } : l));
    // `layers.entered` is the same fact as the ref, for the render above: which garment stands.
    const begun = (alone = false) =>
      setLayers((l) => (`${l.run}:${l.cur.id}` === entrance && (!l.entered || (alone && l.prev)) ? { ...l, entered: true, prev: alone ? null : l.prev } : l));
    // Reduced motion: a tab change replaces the outfit at once (DESIGN.md "שלב 4.1" item 3).
    if (reduce && still) {
      entered.current = entrance;
      p.set(1);
      begun(true);
      return;
    }
    rise.set(reduce || still ? 0 : RISE);
    p.set(0);
    // don't touch / the fade starts on the next frame, not inside this commit. A swap or a skip arrives in a heavy
    // commit (the sheet closes, Today re-renders); the animation's clock started there, and by the first frame the
    // browser painted most of the 180 ms had passed: measured 0 → 0.95 in 17 ms, a pop instead of a cross-fade.
    // `entered` is set only when the frame fires, so a wait that is cancelled (another garment replaced meanwhile)
    // starts again.
    const frame = requestAnimationFrame(() => {
      entered.current = entrance;
      begun();
      p.set(
        withTiming(1, timing(motion.stateMs), (finished) => {
          "worklet";
          if (finished) scheduleOnRN(clear);
        })
      );
    });
    return () => cancelAnimationFrame(frame);
    // don't touch / runs once per entrance (guarded by `entered`), never again when the outgoing layer
    // is cleared (prevId) or `still` flips: re-running then restarted the fade from 0, so a tab change read as a fade
    // out and a second fade in (about 440 ms, independent verification 19.11) instead of one 180 ms cross-fade.
    // `still` and `reduce` are read as they are when the garment enters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, rise, entrance, ready]);

  const enter = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ translateY: (1 - p.get()) * rise.get() }],
  }));
  const leave = useAnimatedStyle(() => ({ opacity: 1 - p.get() }));

  const box = {
    position: "absolute" as const,
    start: `${place.start}%` as const,
    top: `${place.top}%` as const,
    width: `${place.width}%` as const,
    height: `${place.height}%` as const,
    ...(zIndex !== undefined ? { zIndex } : null),
  };
  const fill = { position: "absolute" as const, top: 0, bottom: 0, start: 0, end: 0 };
  const content = (
    // don't touch / pointerEvents none: the box (Pressable) is the target, never the <img> inside it. On web a press
    // that moved on an <img> started the browser's native image drag, which cancels the pointer stream, so a swipe
    // that began on a garment never reached the pan gesture.
    <Animated.View style={[{ flex: 1 }, pressStyle, originStyle]} pointerEvents="none">
      {/* don't touch / keyed by the garment: when a swap turns the current garment into the outgoing one, React keeps
          its node and its loaded <img>. Unkeyed, the old garment was mounted afresh in the outgoing layer and its
          photo took a frame to come back from the cache: a one-frame hole in the slot at the start of every swap. */}
      {layers.prev ? (
        <Animated.View key={layers.prev.id} style={[fill, leave]}>
          <GarmentImage item={layers.prev} place={place} sharp={sharp} />
        </Animated.View>
      ) : null}
      <Animated.View key={layers.cur.id} style={[fill, enter]}>
        <GarmentImage item={layers.cur} place={place} sharp={sharp} onAspect={onAspect} onSettled={onSettled} onLost={onLost} />
      </Animated.View>
      {onNode && drawn ? (
        <View
          ref={attachOrigin}
          collapsable={false}
          style={{ position: "absolute", start: `${drawn.start}%`, top: `${drawn.top}%`, width: `${drawn.width}%`, height: `${drawn.height}%` }}
        />
      ) : null}
    </Animated.View>
  );

  if (!onPress) {
    return (
      <View style={box} accessible accessibilityRole="image" accessibilityLabel={piece.accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      {...focusRingProps}
      // Both: native reads `focusable`; react-native-web renders a <button>, which Tab reaches whatever `focusable` says,
      // so the web needs the explicit tabIndex.
      focusable={focusable}
      tabIndex={focusable ? undefined : -1}
      style={box}
      onPress={() => onPress(piece.slot)}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={piece.accessibilityLabel}
    >
      {content}
    </Pressable>
  );
}

/** Air between an empty rectangle's edge and its glyph and name. */
const EMPTY_PAD = 8;
/** The gap drawn around an empty rectangle, in the surface's own tone, so two overlapping rectangles read as two. */
const EMPTY_GAP = 2;

/**
 * Where an empty slot's glyph and name sit inside its rectangle: centred, except the two that lie under others. The
 * layer lies under the top; its free strip is along its top edge, so its name goes to the top-start corner. The coat
 * lies under the trousers and the top; its name goes to the middle of its top edge.
 */
function emptyContentAlign(slot: Slot): { justifyContent: "center" | "flex-start"; alignItems: "center" | "flex-start" } {
  if (slot === "layer") return { justifyContent: "flex-start", alignItems: "flex-start" };
  // don't touch / the trousers' rectangle starts just under the coat's middle: centred, the coat's name sat under
  // its edge. The band along the coat's top is what the other rectangles leave open.
  if (slot === "outerwear") return { justifyContent: "flex-start", alignItems: "center" };
  return { justifyContent: "center", alignItems: "center" };
}

/**
 * One offered, unfilled slot: a rectangle at the slot's box in the empty tone (radius 6, no border, no dashes: the
 * thin gap around it is the surface's own colour), an `add` glyph and the slot's name. Fades in and out over
 * motion.state as the slot is emptied or filled; reduced motion: at once. A button while shown, inert while hidden.
 */
function EmptySlot({
  empty,
  place,
  shown,
  tone,
  surface,
  onPress,
  focusable,
  zIndex,
}: {
  empty: FlatLayEmptySlot;
  place: FlatLayPlacement;
  shown: boolean;
  tone: "tile" | "tile-deep";
  surface: "tile" | "tile-deep";
  onPress?: (slot: Slot) => void;
  focusable: boolean;
  zIndex: number;
}) {
  const reduce = useReducedMotion();
  const o = useSharedValue(shown ? 1 : 0);
  // Rendered while shown and while fading out, then gone: a filled slot's rectangle must not stay in the page as a
  // second, invisible "choose" button (on the web, `accessibilityElementsHidden` and `importantForAccessibility` do
  // not reach the DOM). Derived in render, so it mounts in the same commit the slot is emptied.
  const [present, setPresent] = useState(shown);
  if (shown && !present) setPresent(true);
  useEffect(() => {
    if (reduce) {
      // Nothing fades: gone at once (the render below drops it while hidden).
      o.set(shown ? 1 : 0);
      return;
    }
    o.set(
      withTiming(shown ? 1 : 0, timing(motion.stateMs), (finished) => {
        "worklet";
        if (finished && !shown) scheduleOnRN(setPresent, false);
      })
    );
  }, [shown, reduce, o]);
  const fade = useAnimatedStyle(() => ({ opacity: o.get() }));
  const box = {
    position: "absolute" as const,
    start: `${place.start}%` as const,
    top: `${place.top}%` as const,
    width: `${place.width}%` as const,
    height: `${place.height}%` as const,
    zIndex,
  };
  const face = (
    <View
      style={{
        flex: 1,
        backgroundColor: colors[tone],
        borderRadius: 6,
        borderWidth: EMPTY_GAP,
        borderColor: colors[surface],
        padding: EMPTY_PAD,
        ...emptyContentAlign(empty.slot),
      }}
    >
      <View style={{ flexDirection: empty.slot === "layer" ? "row" : "column", alignItems: "center", gap: 4 }}>
        <Icon name="add" size={20} color="ink-soft" />
        <Text className="font-body text-meta text-ink-soft" numberOfLines={1}>
          {empty.label}
        </Text>
      </View>
    </View>
  );
  if (!shown && (reduce || !present)) return null;
  return (
    // While it fades out: hidden from the tree (aria-hidden reaches the DOM on the web) and not pressable.
    <Animated.View style={[box, fade]} pointerEvents={shown ? "auto" : "none"} aria-hidden={!shown}>
      {onPress ? (
        <Pressable
          {...focusRingProps}
          focusable={focusable && shown}
          tabIndex={focusable && shown ? undefined : -1}
          disabled={!shown}
          onPress={() => onPress(empty.slot)}
          accessibilityRole="button"
          accessibilityLabel={empty.accessibilityLabel}
          accessibilityElementsHidden={!shown}
          importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
          style={{ flex: 1 }}
        >
          {face}
        </Pressable>
      ) : (
        <View style={{ flex: 1 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {face}
        </View>
      )}
    </Animated.View>
  );
}
