import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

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

describe("app.config.js: the build number of the native apps", () => {
  type Built = { name: string; android: { versionCode: number; package: string }; ios: { buildNumber: string; bundleIdentifier: string } };
  const build = createRequire(__filename)("../app.config.js") as (arg: { config: unknown }) => Built;
  const run = () => build({ config: config.expo });
  afterEach(() => vi.unstubAllEnvs());

  it("takes it from the workflow and keeps the rest of app.json", () => {
    vi.stubEnv("APP_BUILD_NUMBER", "42");
    expect(run()).toMatchObject({
      name: "Fit Check",
      android: { versionCode: 42, package: "com.royc4515.fitcheck" },
      ios: { buildNumber: "42", bundleIdentifier: "com.royc4515.fitcheck" },
    });
  });
  it("is 1 in a local build", () => {
    vi.stubEnv("APP_BUILD_NUMBER", undefined);
    expect(run().android.versionCode).toBe(1);
  });
  it.each(["", "0", "1.5", "abc"])("refuses %j", (raw) => {
    vi.stubEnv("APP_BUILD_NUMBER", raw);
    expect(run).toThrow(/APP_BUILD_NUMBER/);
  });
});

describe("app.json: the phone is asked only for what the app uses", () => {
  const options = (name: string) => config.expo.plugins.find((p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === name)?.[1];
  // don't touch / the libraries add these by default. A free Apple ID cannot sign an app with the push entitlement, so
  // leaving it on would make the iPhone file impossible to install.
  it("no push entitlement, microphone, background location or motion", () => {
    expect(options("expo-notifications")).toMatchObject({ enableRemoteNotifications: false });
    expect(options("expo-image-picker")).toMatchObject({ microphonePermission: false });
    // A share extension is a second app to sign, which a free Apple ID install does not reliably keep.
    expect(options("expo-sharing")).toMatchObject({ ios: { enabled: false }, android: { enabled: true } });
    expect(options("expo-location")).toMatchObject({ locationAlwaysPermission: false, motionUsagePermission: false });
  });
});
