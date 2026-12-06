import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Plugin = string | [string, Record<string, unknown>?];
const config = JSON.parse(readFileSync(join(__dirname, "..", "app.json"), "utf8")) as { expo: { plugins: Plugin[] } };
const router = config.expo.plugins.find((p) => Array.isArray(p) && p[0] === "expo-router");

describe("app.json: every screen is in the first bundle on the web", () => {
  // don't touch / expo-router splits each route into its own lazy bundle on the web by default. The first visit to
  // every screen then painted about 380 ms of empty ivory while its bundle came down (measured 2026-12-06: wardrobe
  // 386 ms, outfits 380 ms, profile 392 ms; 94-122 ms with the split off), which DESIGN.md section 5 forbids: a tab
  // change is immediate. The whole split saved 270 KB of a 3.5 MB bundle.
  it("turns the per-route split off for the web", () => {
    expect(Array.isArray(router) ? router[1] : undefined).toMatchObject({ asyncRoutes: { web: false } });
  });
});
