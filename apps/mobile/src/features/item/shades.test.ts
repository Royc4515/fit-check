import { COLOR_NAMES } from "@fit-check/schema";
import { describe, expect, it } from "vitest";
import { COLOR_HEX } from "../intake/palette";
import { lightnessOf, shadesOf } from "./shades";

describe("shadesOf", () => {
  it("keeps the base colour as the regular shade and orders the rest darkest first", () => {
    const s = shadesOf("#6B4A2B");
    expect(s.map((x) => x.level)).toEqual([0, 1, 2, 3, 4]);
    expect(s[2]!.hex).toBe("#6B4A2B");
  });

  it("gives browns darker than the palette's one (Roy, 2026-12-13)", () => {
    const [darkest, darker] = shadesOf("#6B4A2B");
    expect(lightnessOf(darkest!.hex)!).toBeLessThan(lightnessOf("#6B4A2B")! - 0.15);
    expect(lightnessOf(darker!.hex)!).toBeLessThan(lightnessOf("#6B4A2B")! - 0.07);
    // Still brown, not black: red above blue.
    const n = parseInt(darkest!.hex.slice(1), 16);
    expect((n >> 16) & 255).toBeGreaterThan(n & 255);
  });

  it.each(COLOR_NAMES)("%s: unique, strictly lighter left to right, the palette's own hex included", (name) => {
    const s = shadesOf(COLOR_HEX[name]);
    const hexes = s.map((x) => x.hex);
    expect(new Set(hexes).size).toBe(hexes.length);
    expect(hexes).toContain(COLOR_HEX[name].toUpperCase());
    const ls = hexes.map((h) => lightnessOf(h)!);
    for (let i = 1; i < ls.length; i++) expect(ls[i]!).toBeGreaterThan(ls[i - 1]!);
    for (const h of hexes) expect(h).toMatch(/^#[0-9A-F]{6}$/);
    const levels = s.map((x) => x.level);
    for (let i = 1; i < levels.length; i++) expect(levels[i]!).toBeGreaterThan(levels[i - 1]!);
  });

  it("white has no lighter shades and black no darker ones that repeat", () => {
    const white = shadesOf(COLOR_HEX.white);
    expect(white[white.length - 1]!.hex).toBe(COLOR_HEX.white.toUpperCase());
    expect(shadesOf(COLOR_HEX.black).filter((x) => x.level < 2).length).toBeLessThanOrEqual(1);
  });

  it("returns the input alone when it is not a hex", () => {
    expect(shadesOf("brown")).toEqual([{ hex: "brown", level: 2 }]);
  });
});
