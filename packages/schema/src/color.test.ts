import { describe, expect, it } from "vitest";
import { COLOR_NAMES } from "./item-tags.ts";
import { hexToOklab, hexToOklch, inSrgbGamut, oklabDistance, oklabToHex, PALETTE_HEX, parseHex } from "./color.ts";

describe("shared colour maths", () => {
  it("parses #RGB and #RRGGBB, with or without the hash, and nothing else", () => {
    expect(parseHex("#6b4a2b")).toEqual([0x6b, 0x4a, 0x2b]);
    expect(parseHex("fff")).toEqual([255, 255, 255]);
    expect(parseHex("#12345")).toBeNull();
    expect(parseHex("brown")).toBeNull();
  });

  it.each(COLOR_NAMES)("%s: the palette hex round-trips through OKLab exactly and sits inside sRGB", (name) => {
    const lab = hexToOklab(PALETTE_HEX[name])!;
    expect(oklabToHex(lab)).toBe(PALETTE_HEX[name].toUpperCase());
    expect(inSrgbGamut(lab)).toBe(true);
  });

  it("orders black, grey and white by lightness, with grey nearly achromatic", () => {
    const [black, grey, white] = [PALETTE_HEX.black, PALETTE_HEX.grey, PALETTE_HEX.white].map((h) => hexToOklch(h)!);
    expect(black!.L).toBeLessThan(grey!.L);
    expect(grey!.L).toBeLessThan(white!.L);
    expect(grey!.C).toBeLessThan(0.02);
  });

  it("measures a far colour as farther than a near one", () => {
    const navy = hexToOklab(PALETTE_HEX.navy)!;
    expect(oklabDistance(navy, hexToOklab(PALETTE_HEX.blue)!)).toBeLessThan(oklabDistance(navy, hexToOklab(PALETTE_HEX.yellow)!));
  });
});
