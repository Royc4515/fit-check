/**
 * Geometry and motion of the sign-in cover's garment layers (LayeredCover). Pure and worklet-safe: no React, no
 * images, so the numbers are tested and the same functions run on the UI thread.
 *
 * Every distance is in px of the cover's own frame (the 786x970 cut-out); the component multiplies by the rendered
 * scale. Layers come from scripts/split-cover.py, which prints the boxes below.
 */

/** The cut-out the layers were split from: garments plus 16px of air on every side. */
export const COVER_FRAME = { width: 786, height: 970 } as const;

export type LayerId = "sweater" | "shirt" | "chinos" | "loafers";

export type CoverLayer = {
  id: LayerId;
  /** Where the layer's file sits in the frame. */
  box: { x: number; y: number; w: number; h: number };
  /** How far it rises while the hero scrolls out of view: nearer garments rise more. That difference is the depth. */
  scrollRise: number;
  /** The most it follows a mouse pointer at the window's edge, on each axis. */
  pointerReach: number;
};

/** Back to front: the order they are painted. */
export const COVER_LAYERS: readonly CoverLayer[] = [
  { id: "sweater", box: { x: 16, y: 16, w: 341, h: 604 }, scrollRise: 0, pointerReach: 2 },
  { id: "shirt", box: { x: 240, y: 176, w: 317, h: 594 }, scrollRise: 6, pointerReach: 7 },
  { id: "loafers", box: { x: 106, y: 691, w: 200, h: 263 }, scrollRise: 36, pointerReach: 24 },
  { id: "chinos", box: { x: 578, y: 110, w: 192, h: 839 }, scrollRise: 64, pointerReach: 40 },
];

/**
 * The farthest the shirt may drift from the sweater, in any state. The knit under the shirt is not in the photo:
 * split-cover.py fills a strip of it 24px wide (BAND there), so past this the shirt would uncover a hole.
 * don't touch / raising it needs a wider BAND, or layers from a model that draws the whole sweater.
 */
export const SEAM_LIMIT = 16;

/** A layer's change from where it lies in the cover. */
export type LayerShift = { dx: number; dy: number; scale: number; opacity: number };

export const REST: LayerShift = { dx: 0, dy: 0, scale: 1, opacity: 1 };

/** What each chapter under the sign-in does to the cover; a layer not named stays at rest. */
export type PoseName = "spread" | "weather" | "shabbat";
export type Pose = Readonly<Partial<Record<LayerId, LayerShift>>>;

export const POSES: Readonly<Record<PoseName, Pose>> = {
  // "Every garment, on its own": the pieces step apart. The trousers and the loafers overlap nothing, so they go
  // far (past the frame's edge: the picture is narrower than its column); the shirt and the sweater barely, for the seam.
  spread: {
    sweater: { dx: -10, dy: -6, scale: 1, opacity: 1 },
    shirt: { dx: 2, dy: 2, scale: 1, opacity: 1 },
    chinos: { dx: 104, dy: -8, scale: 1, opacity: 1 },
    loafers: { dx: -40, dy: 72, scale: 1, opacity: 1 },
  },
  // "One outfit every morning": a warm day, so the knit lifts off and the rest stays.
  weather: {
    sweater: { dx: 0, dy: -12, scale: 1, opacity: 0 },
  },
  // "Shabbat, planned ahead": the white shirt comes forward and everything else steps back.
  shabbat: {
    sweater: { dx: 0, dy: 0, scale: 1, opacity: 0.3 },
    shirt: { dx: 0, dy: -6, scale: 1.04, opacity: 1 },
    chinos: { dx: 0, dy: 0, scale: 1, opacity: 0.3 },
    loafers: { dx: 0, dy: 0, scale: 1, opacity: 0.3 },
  },
};

// don't touch / first in the file: a worklet's closure is captured when the function is defined (on web, at module
// load), so every worklet below that uses this must come after it, or the bundle dies on "access before initialization".
const clamp01 = (v: number): number => {
  "worklet";
  // NaN (a layout not measured yet) reads as "not started", never as a half-done pose.
  return v > 0 ? (v < 1 ? v : 1) : 0;
};

/**
 * Where a garment's label sits in the "spread" chapter: under its layer, centred, except the sweater's, which goes
 * above it (under the sweater lies the shirt). Physical sides: the photo is not mirrored in RTL.
 */
export const LABEL_SIDE: Readonly<Record<LayerId, "above" | "below">> = {
  sweater: "above",
  shirt: "below",
  chinos: "below",
  loafers: "below",
};

/**
 * A label's opacity for a pose share: it waits until the garments are half apart, then fades in with the rest of
 * the way, so a word never sits on a garment that has not moved off its neighbour yet.
 * @param t - the pose share, 0..1 (clamped, NaN is 0).
 */
export function labelOpacity(t: number): number {
  "worklet";
  return clamp01((t - 0.5) * 2);
}

/**
 * One layer of a pose, a share `t` of the way from rest.
 * @param pose - the chapter's pose, or null for the hero.
 * @param id - which layer.
 * @param t - 0 at rest, 1 fully posed; clamped, NaN is 0.
 * @returns the shift; never throws.
 */
export function layerAt(pose: Pose | null, id: LayerId, t: number): LayerShift {
  "worklet";
  const to = pose?.[id];
  if (!to) return REST;
  const k = clamp01(t);
  if (k === 0) return REST;
  return {
    dx: to.dx * k,
    dy: to.dy * k,
    scale: 1 + (to.scale - 1) * k,
    opacity: 1 + (to.opacity - 1) * k,
  };
}

/**
 * How far a chapter's picture is into its pose for a scroll position: 0 while its top is still below the window,
 * 1 once its middle reaches the window's middle, and it stays there as it scrolls on up (the pose holds).
 * @param scrollY - the page's scroll offset.
 * @param viewport - the window's height.
 * @param top - the picture's top in page coordinates.
 * @param height - the picture's height.
 * @returns 0..1; 0 when a size is missing or not positive.
 */
export function revealProgress(scrollY: number, viewport: number, top: number, height: number): number {
  "worklet";
  if (!(viewport > 0) || !(height > 0)) return 0;
  return clamp01((scrollY + viewport - top) / (viewport / 2 + height / 2));
}

/**
 * How far the hero has scrolled out of view, for the depth rise.
 * @returns 0..1; 0 when the hero has no height yet.
 */
export function heroProgress(scrollY: number, heroHeight: number): number {
  "worklet";
  if (!(heroHeight > 0)) return 0;
  return clamp01(scrollY / heroHeight);
}

/**
 * A layer's whole offset in the hero: its pose share plus the depth rise from scrolling and the pointer's pull.
 * @param layer - the layer.
 * @param shift - its pose share from {@link layerAt}.
 * @param hero - {@link heroProgress}, 0..1.
 * @param px - pointer across the window, -1 (start of the x axis) to 1; 0 without a mouse.
 * @param py - pointer down the window, -1 to 1.
 * @returns dx and dy in frame px.
 */
export function offsetOf(layer: CoverLayer, shift: LayerShift, hero: number, px: number, py: number): { dx: number; dy: number } {
  "worklet";
  return {
    dx: shift.dx + px * layer.pointerReach,
    dy: shift.dy - hero * layer.scrollRise + py * layer.pointerReach,
  };
}
