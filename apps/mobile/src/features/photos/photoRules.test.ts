import { describe, expect, it } from "vitest";
import { addShots, cameraAvailable, clampLimit, MAX_PHOTOS, resultOf, sharedImages, shotsLeft, type PickedAsset } from "./photoRules";

const shot = (n: number): PickedAsset => ({ uri: `file:///shot-${n}.jpg`, width: 3000, height: 4000 });
const shots = (n: number) => Array.from({ length: n }, (_, i) => shot(i + 1));

describe("cameraAvailable", () => {
  it("is always on native", () => {
    expect(cameraAvailable("android", false)).toBe(true);
    expect(cameraAvailable("ios", false)).toBe(true);
  });
  it("on the web only with a touch-first pointer (a phone), hidden on desktop", () => {
    expect(cameraAvailable("web", true)).toBe(true);
    expect(cameraAvailable("web", false)).toBe(false);
  });
});

describe("clampLimit", () => {
  it("keeps a limit from 1 to MAX_PHOTOS", () => {
    expect(clampLimit(1)).toBe(1);
    expect(clampLimit(MAX_PHOTOS)).toBe(MAX_PHOTOS);
    expect(clampLimit(50)).toBe(MAX_PHOTOS);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(-3)).toBe(1);
    expect(clampLimit(2.7)).toBe(2);
    expect(clampLimit(Number.NaN)).toBe(1);
  });
});

describe("resultOf", () => {
  it("a cancel, or an answer with no photo, is cancelled", () => {
    expect(resultOf(true, [shot(1)], 5)).toEqual({ kind: "cancelled" });
    expect(resultOf(false, [], 5)).toEqual({ kind: "cancelled" });
    expect(resultOf(false, null, 5)).toEqual({ kind: "cancelled" });
  });
  it("keeps at most the limit, in order, in the PickedAsset shape only", () => {
    const extra = [{ ...shot(1), fileName: "a.jpg", exif: { Orientation: 6 } }, shot(2), shot(3)];
    expect(resultOf(false, extra, 2)).toEqual({ kind: "photos", assets: [shot(1), shot(2)] });
  });
  it("never more than MAX_PHOTOS, whatever the picker returned", () => {
    const r = resultOf(false, shots(14), 99);
    expect(r.kind === "photos" && r.assets.length).toBe(MAX_PHOTOS);
  });
});

describe("the tray of shots", () => {
  it("counts down to zero and never below", () => {
    expect(shotsLeft(0)).toBe(MAX_PHOTOS);
    expect(shotsLeft(9)).toBe(1);
    expect(shotsLeft(10)).toBe(0);
    expect(shotsLeft(12)).toBe(0);
  });
  it("adds in the order shot and stops at the limit", () => {
    expect(addShots([shot(1)], [shot(2)]).map((s) => s.uri)).toEqual([shot(1).uri, shot(2).uri]);
    expect(addShots(shots(9), [shot(10), shot(11)])).toHaveLength(MAX_PHOTOS);
    expect(addShots(shots(10), [shot(11)])).toHaveLength(MAX_PHOTOS);
  });
});

describe("sharedImages", () => {
  const image = (n: number) => ({ contentType: "image", contentUri: `file:/data/cache/${n}.jpg` });
  it("keeps the images, with an address the image tools can read", () => {
    expect(sharedImages([image(1), { contentType: "image", contentUri: "file:///data/2.jpg" }])).toEqual({
      uris: ["file:///data/cache/1.jpg", "file:///data/2.jpg"],
      dropped: 0,
      other: 0,
    });
  });
  it("ignores a caption, a link and an image that could not be copied, and counts a video", () => {
    const rest = [{ contentType: "text", contentUri: null }, { contentType: "website", contentUri: "https://x.co" }, { contentType: "video", contentUri: "file:/v.mp4" }, { contentType: "image", contentUri: null }, {}];
    expect(sharedImages(rest)).toEqual({ uris: [], dropped: 0, other: 1 });
  });
  it("takes at most the limit and counts the rest", () => {
    const { uris, dropped } = sharedImages(Array.from({ length: MAX_PHOTOS + 3 }, (_, i) => image(i)));
    expect(uris).toHaveLength(MAX_PHOTOS);
    expect(dropped).toBe(3);
  });
});
