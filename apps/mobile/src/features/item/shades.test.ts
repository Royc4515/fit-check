import { describe, expect, it } from "vitest";
import { lightnessOf, shadesOf } from "./shades";

describe("shadesOf", () => {
  it("keeps the base colour in the middle and orders the rest darkest first", () => {
    const s = shadesOf("#6B4A2B");
    expect(s).toHaveLength(5);
    expect(s[2]).toBe("#6B4A2B");
    const ls = s.map((h) => lightnessOf(h)!);
    for (let i = 1; i < ls.length; i++) expect(ls[i]!).toBeGreaterThan(ls[i - 1]!);
  });

  it("gives browns darker than the palette's one (Roy, 2026-12-13)", () => {
    const [darkest, darker] = shadesOf("#6B4A2B");
    expect(lightnessOf(darkest!)!).toBeLessThan(lightnessOf("#6B4A2B")! - 0.15);
    expect(lightnessOf(darker!)!).toBeLessThan(lightnessOf("#6B4A2B")! - 0.07);
    // Still brown, not black: red above blue, and not a neutral grey.
    const n = parseInt(darkest!.slice(1), 16);
    expect((n >> 16) & 255).toBeGreaterThan(n & 255);
  });

  it("stays inside the lightness range at the ends (black and white)", () => {
    expect(lightnessOf(shadesOf("#111111")[0]!)!).toBeGreaterThan(0.17);
    expect(lightnessOf(shadesOf("#FFFFFF")[4]!)!).toBeLessThan(0.94);
  });

  it("returns valid hexes, and the input unchanged when it is not a hex", () => {
    for (const h of shadesOf("#1F2A44")) expect(h).toMatch(/^#[0-9A-F]{6}$/);
    expect(shadesOf("brown")).toEqual(["brown", "brown", "brown", "brown", "brown"]);
  });
});
