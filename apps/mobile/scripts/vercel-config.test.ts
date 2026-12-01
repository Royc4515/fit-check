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
