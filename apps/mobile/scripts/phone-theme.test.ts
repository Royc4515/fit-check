import { afterEach, describe, expect, it, vi } from "vitest";
import resolveConfig from "tailwindcss/resolveConfig";
import config from "../tailwind.config.js";

/**
 * NativeWind's preset adds names of its own, and different ones on a phone than on the web. A name that is both a
 * colour and a size makes one class do two things: `border-hairline` drew a frame around every row on Android
 * (2026-12-23) while the website, which is where screens are checked, was right.
 */
afterEach(() => vi.unstubAllEnvs());

describe("the theme on every platform", () => {
  it.each(["android", "ios", "web"])("%s: no colour name is also a border width or a text size", (os) => {
    vi.stubEnv("NATIVEWIND_OS", os);
    const theme = resolveConfig(config).theme;
    const colours = Object.keys(theme.colors);
    expect(colours).toContain("hairline");
    // The other themes that share a class prefix with a colour: `border-` and `text-`.
    for (const sizes of [theme.borderWidth, theme.fontSize]) {
      const defined = Object.entries(sizes).flatMap(([name, value]) => (value === undefined ? [] : [name]));
      expect(defined.length).toBeGreaterThan(0);
      expect(colours.filter((name) => defined.includes(name))).toEqual([]);
    }
  });
});
