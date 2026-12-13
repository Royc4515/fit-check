import { COLOR_NAMES, hexToOklab } from "@fit-check/schema";
import { describe, expect, it } from "vitest";
import { COLOR_HEX } from "../intake/palette";
import { SHADE_RULES, shadesOf } from "./shades";

const lightnessOf = (hex: string) => hexToOklab(hex)?.L ?? null;

describe("shadesOf", () => {
  it("gives a mid colour all five shades, its own hex in the middle", () => {
    const mid = COLOR_HEX.green;
    const s = shadesOf(mid);
    expect(s.map((x) => x.level)).toEqual([0, 1, 2, 3, 4]);
    expect(s[2]!.hex).toBe(mid.toUpperCase());
  });

  it.each(COLOR_NAMES.filter((n) => lightnessOf(COLOR_HEX[n])! - SHADE_RULES.lightnessFloor >= SHADE_RULES.darkestStep))(
    "%s: two darker shades a full step down, same hue family",
    (name) => {
      const base = hexToOklab(COLOR_HEX[name])!;
      const [darkest, darker] = shadesOf(COLOR_HEX[name]);
      expect(darkest!.level).toBe(0);
      expect(darker!.level).toBe(1);
      expect(lightnessOf(darkest!.hex)!).toBeCloseTo(base.L - SHADE_RULES.darkestStep, 1);
      // Hue kept: the a/b direction of the darkest shade points the same way as the base's (for chromatic colours).
      const d = hexToOklab(darkest!.hex)!;
      if (Math.hypot(base.a, base.b) > 0.03) expect(base.a * d.a + base.b * d.b).toBeGreaterThan(0);
    },
  );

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
    expect(shadesOf("not-a-colour")).toEqual([{ hex: "not-a-colour", level: 2 }]);
  });
});
