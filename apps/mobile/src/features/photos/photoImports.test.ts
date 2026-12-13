import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Roy, 2026-12-13: one way to get a photo everywhere. Only pickPhotos.ts talks to the picker; every screen goes
// through usePhotoPicker and PhotoSourceButtons, so permissions and the denied line cannot drift between screens.
const SRC = join(__dirname, "..", "..");
const ALLOWED = "features/photos/pickPhotos.ts";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("photo picking", () => {
  it("only pickPhotos.ts imports expo-image-picker", () => {
    const offenders = sources(SRC)
      .filter((path) => /from ["']expo-image-picker["']|require\(["']expo-image-picker["']\)/.test(readFileSync(path, "utf8")))
      .map((path) => relative(SRC, path).split("\\").join("/"))
      .filter((path) => path !== ALLOWED);
    expect(offenders).toEqual([]);
  });
});
