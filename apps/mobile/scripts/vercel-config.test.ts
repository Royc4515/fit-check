import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Redirect = { source: string; has?: Array<{ type: string; value: string }>; destination: string };
const config = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8")) as { redirects: Redirect[] };
const OLD = "fit-check-app-xi.vercel.app";
const fromOld = config.redirects.filter((r) => r.has?.some((h) => h.type === "host" && h.value === OLD));

describe("vercel.json: the first address sends every page to the current one", () => {
  // don't touch / Vercel's "/:path*" did not match the bare "/" (2026-12-01): the home page stayed on the old address,
  // the app started its Google sign-in there, and the answer landed on the new address without the tab's pending
  // sign-in ("no_pending"). The home page needs its own rule.
  it("has a rule for the bare home page", () => {
    expect(fromOld.find((r) => r.source === "/")?.destination).toBe("https://fit-check-il.vercel.app/");
  });
  it("has a rule for every other path", () => {
    expect(fromOld.find((r) => r.source === "/:path*")?.destination).toBe("https://fit-check-il.vercel.app/:path*");
  });
});

describe("vercel.json: the update check's version.json", () => {
  const full = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8")) as {
    buildCommand: string;
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites: Array<{ source: string; destination: string }>;
  };
  it("bakes the build id into the bundle before the export runs", () => {
    expect(full.buildCommand.indexOf("EXPO_PUBLIC_BUILD_ID=")).toBeGreaterThanOrEqual(0);
    expect(full.buildCommand.indexOf("EXPO_PUBLIC_BUILD_ID=")).toBeLessThan(full.buildCommand.indexOf("expo export"));
    expect(full.buildCommand).toContain("VERCEL_GIT_COMMIT_SHA");
    // Vercel's project settings refuse a build command over 256 characters.
    expect(full.buildCommand.length).toBeLessThanOrEqual(256);
  });
  it("is never cached: a cached copy would hide every new deploy", () => {
    const rule = full.headers.find((h) => h.source === "/version.json");
    expect(rule?.headers.find((h) => h.key.toLowerCase() === "cache-control")?.value).toContain("no-store");
  });
  it("is not swallowed by the catch-all rewrite to the app", () => {
    // Vercel's rewrite sources are path-to-regexp; the catch-all's group is a plain JS regex.
    const group = /^\/\((.*)\)$/.exec(full.rewrites[0]?.source ?? "")?.[1] ?? "";
    const catchAll = new RegExp(`^${group}$`);
    expect(catchAll.test("version.json")).toBe(false);
    expect(catchAll.test("wardrobe")).toBe(true);
    expect(catchAll.test("item/abc")).toBe(true);
    expect(catchAll.test("")).toBe(true);
  });
});
