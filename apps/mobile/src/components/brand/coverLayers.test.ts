import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COVER_FRAME, COVER_LAYERS, POSES, REST, SEAM_LIMIT, heroProgress, labelOpacity, layerAt, offsetOf, revealProgress, type LayerId } from "./coverLayers";

const byId = (id: LayerId) => COVER_LAYERS.find((l) => l.id === id)!;

/** Canvas size from a WebP's VP8X chunk (split-cover.py writes it, since every layer has alpha). */
function webpSize(id: LayerId): { w: number; h: number } {
  const b = readFileSync(new URL(`../../../assets/cover/layers/${id}.webp`, import.meta.url));
  expect(b.toString("ascii", 12, 16)).toBe("VP8X");
  return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
}

describe("cover layers", () => {
  it("each box is its file's size and lies inside the frame", () => {
    for (const l of COVER_LAYERS) {
      expect(webpSize(l.id)).toEqual({ w: l.box.w, h: l.box.h });
      expect(l.box.x).toBeGreaterThanOrEqual(0);
      expect(l.box.y).toBeGreaterThanOrEqual(0);
      expect(l.box.x + l.box.w).toBeLessThanOrEqual(COVER_FRAME.width);
      expect(l.box.y + l.box.h).toBeLessThanOrEqual(COVER_FRAME.height);
    }
  });

  it("paints the sweater before the shirt that lies on it", () => {
    const order = COVER_LAYERS.map((l) => l.id);
    expect(order.indexOf("sweater")).toBeLessThan(order.indexOf("shirt"));
  });

  it("never lets the shirt uncover the knit it hides, in the hero or in any pose", () => {
    const sweater = byId("sweater");
    const shirt = byId("shirt");
    const gap = (a: { dx: number; dy: number }, b: { dx: number; dy: number }) => Math.hypot(a.dx - b.dx, a.dy - b.dy);
    // Hero: every corner of scroll and pointer.
    for (const hero of [0, 1])
      for (const px of [-1, 0, 1])
        for (const py of [-1, 0, 1])
          expect(gap(offsetOf(shirt, REST, hero, px, py), offsetOf(sweater, REST, hero, px, py))).toBeLessThanOrEqual(SEAM_LIMIT);
    // Chapters: the pose alone, at every step.
    for (const pose of Object.values(POSES))
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const s = layerAt(pose, "shirt", t);
        const k = layerAt(pose, "sweater", t);
        // Scaling the shirt up only covers more of the knit; a shrinking shirt would uncover it.
        expect(s.scale).toBeGreaterThanOrEqual(1);
        // A knit already gone (opacity 0) has nothing left to uncover.
        if (k.opacity > 0.05) expect(gap(s, k)).toBeLessThanOrEqual(SEAM_LIMIT);
      }
  });

  it("nearer garments rise more as the hero scrolls away", () => {
    const rises = COVER_LAYERS.map((l) => offsetOf(l, REST, 1, 0, 0).dy);
    expect(rises).toEqual([...rises].sort((a, b) => b - a));
  });
});

describe("layerAt", () => {
  it("is rest at 0 and the pose at 1, clamped beyond", () => {
    expect(layerAt(POSES.spread, "chinos", 0)).toEqual(REST);
    expect(layerAt(POSES.spread, "chinos", 1)).toEqual(POSES.spread.chinos);
    expect(layerAt(POSES.spread, "chinos", 3)).toEqual(POSES.spread.chinos);
    expect(layerAt(POSES.spread, "chinos", -2)).toEqual(REST);
  });

  it("goes in a straight line between them", () => {
    expect(layerAt(POSES.shabbat, "chinos", 0.5).opacity).toBeCloseTo(0.65);
    expect(layerAt(POSES.shabbat, "shirt", 0.5).scale).toBeCloseTo(1.02);
  });

  it("leaves a layer the pose does not name, and the hero, at rest", () => {
    expect(layerAt(POSES.weather, "chinos", 1)).toEqual(REST);
    expect(layerAt(null, "shirt", 1)).toEqual(REST);
  });

  it("reads NaN as not started", () => {
    expect(layerAt(POSES.spread, "chinos", Number.NaN)).toEqual(REST);
  });
});

describe("revealProgress", () => {
  const viewport = 800;
  const height = 300;

  it("is 0 while the picture is below the window", () => {
    expect(revealProgress(0, viewport, 1200, height)).toBe(0);
    expect(revealProgress(400, viewport, 1200, height)).toBe(0);
  });

  it("is 1 once its middle reaches the window's middle, and holds", () => {
    // Middle at 1200 + 150 = 1350; window middle = scrollY + 400, so scrollY 950.
    expect(revealProgress(950, viewport, 1200, height)).toBe(1);
    expect(revealProgress(2000, viewport, 1200, height)).toBe(1);
  });

  it("is halfway halfway", () => {
    // Starts at scrollY 400, ends at 950.
    expect(revealProgress(675, viewport, 1200, height)).toBeCloseTo(0.5);
  });

  it("is 0 without a measured size", () => {
    expect(revealProgress(500, 0, 100, height)).toBe(0);
    expect(revealProgress(500, viewport, 100, 0)).toBe(0);
    expect(revealProgress(500, viewport, Number.NaN, height)).toBe(0);
  });
});

describe("heroProgress", () => {
  it("runs from 0 to 1 over the hero's height", () => {
    expect(heroProgress(0, 800)).toBe(0);
    expect(heroProgress(400, 800)).toBe(0.5);
    expect(heroProgress(5000, 800)).toBe(1);
    // iOS overscroll pulls the offset below zero.
    expect(heroProgress(-60, 800)).toBe(0);
    expect(heroProgress(100, 0)).toBe(0);
  });
});

describe("labelOpacity", () => {
  it("waits for the garments to be half apart, then fades in", () => {
    expect(labelOpacity(0)).toBe(0);
    expect(labelOpacity(0.5)).toBe(0);
    expect(labelOpacity(0.75)).toBeCloseTo(0.5);
    expect(labelOpacity(1)).toBe(1);
    expect(labelOpacity(Number.NaN)).toBe(0);
  });
});
