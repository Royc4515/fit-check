import { describe, expect, it } from "vitest";
import { afterFailure, cutoutUrls, needsFullCutout, pictureStates, pictureToShow, shownUri } from "./cutoutSource";

const supabaseUrl = (path: string) => `https://ref.supabase.co/storage/v1/object/public/cutouts/${path}`;
const R2 = "https://pub-x.r2.dev";
const KEY = "u1/intake/1794182849065-0/1-cutout.png";

describe("cutoutUrls", () => {
  it("uses Supabase alone when R2 is not configured", () => {
    expect(cutoutUrls(KEY, null, supabaseUrl)).toEqual({ primary: supabaseUrl(KEY), fallback: null });
  });

  it("tries R2 first and keeps Supabase as the fallback", () => {
    expect(cutoutUrls(KEY, R2, supabaseUrl)).toEqual({ primary: `${R2}/${KEY}`, fallback: supabaseUrl(KEY) });
  });

  it("does not double the slash when a key starts with one", () => {
    expect(cutoutUrls(`/${KEY}`, R2, supabaseUrl).primary).toBe(`${R2}/${KEY}`);
  });
});

describe("shownUri and afterFailure", () => {
  const urls = cutoutUrls(KEY, R2, supabaseUrl);
  const primaryFailed = afterFailure(urls, null, 0);
  const lost = afterFailure(urls, primaryFailed, 0);

  it("shows the primary until it fails", () => {
    expect(shownUri(urls, null, 0)).toBe(urls.primary);
  });

  it("switches to the fallback once the primary failed", () => {
    expect(shownUri(urls, primaryFailed, 0)).toBe(urls.fallback);
  });

  it("ignores a failure that belongs to another image (recycled view)", () => {
    expect(shownUri(urls, { primary: `${R2}/other.png`, lostIn: null }, 0)).toBe(urls.primary);
  });

  it("stays on the only address when there is no fallback, which one failure makes lost", () => {
    const only = cutoutUrls(KEY, null, supabaseUrl);
    expect(afterFailure(only, null, 3)).toEqual({ primary: only.primary, lostIn: 3 });
    expect(shownUri(only, afterFailure(only, null, 3), 3)).toBe(only.primary);
  });

  it("asks for a lost image from its primary again in the next round, and only then", () => {
    expect(lost.lostIn).toBe(0);
    expect(shownUri(urls, lost, 0)).toBe(urls.fallback);
    expect(shownUri(urls, lost, 1)).toBe(urls.primary);
    expect(afterFailure(urls, lost, 1)).toEqual({ primary: urls.primary, lostIn: null });
  });

  it("leaves an image that stands on its fallback there in a new round", () => {
    expect(shownUri(urls, primaryFailed, 1)).toBe(urls.fallback);
  });
});

describe("pictureStates", () => {
  const old = { lostIn: 0 };

  it("shows the drawing once both images are lost", () => {
    expect(pictureStates({ hasThumb: true, thumb: old, full: undefined }, 0)).toEqual({ thumb: "lost", full: "waiting", drawn: false });
    expect(pictureStates({ hasThumb: true, thumb: old, full: old }, 0)).toEqual({ thumb: "lost", full: "lost", drawn: true });
    expect(pictureStates({ hasThumb: false, thumb: undefined, full: old }, 0)).toEqual({ thumb: "lost", full: "lost", drawn: true });
  });

  it("waits for both again in a new round, with the drawing in place until one has loaded", () => {
    expect(pictureStates({ hasThumb: true, thumb: old, full: old }, 1)).toEqual({ thumb: "waiting", full: "waiting", drawn: true });
    expect(pictureStates({ hasThumb: true, thumb: { lostIn: 1 }, full: old }, 1)).toEqual({ thumb: "lost", full: "waiting", drawn: true });
    expect(pictureStates({ hasThumb: true, thumb: "loaded", full: old }, 1)).toEqual({ thumb: "loaded", full: "waiting", drawn: false });
  });

  it("does not take a garment off its cutout to ask for its lost thumbnail", () => {
    expect(pictureStates({ hasThumb: true, thumb: old, full: "loaded" }, 5)).toEqual({ thumb: "lost", full: "loaded", drawn: false });
  });
});

describe("needsFullCutout", () => {
  const LIGHT = "u/intake/1-0/1-thumb-42.webp";
  const VARIANT = "u/variants/v17-thumb.png";

  it("is content with the light picture on a phone's Today, and wants the full cutout where the box is larger", () => {
    // Trousers on Today: 250 points on a 390 wide phone, 330 on a 440 wide one.
    expect(needsFullCutout(250, 2.75, LIGHT)).toBe(false);
    expect(needsFullCutout(330, 3, LIGHT)).toBe(true);
  });

  it("knows a colour variant's own thumbnail is half the size", () => {
    expect(needsFullCutout(250, 2.75, VARIANT)).toBe(true);
    expect(needsFullCutout(250, 2.75, "u/variants/v17-thumb-42.webp")).toBe(false);
  });

  it("keeps an outfit tile on the thumbnail whatever its size", () => {
    // The tallest garment in a two-column tile, on phones 390 to 440 points wide.
    expect(needsFullCutout(158, 2.75, VARIANT)).toBe(false);
    expect(needsFullCutout(180, 3.5, VARIANT)).toBe(false);
  });

  it("asks for nothing large before the box is measured", () => {
    expect(needsFullCutout(null, 3, null)).toBe(false);
  });
});

describe("pictureToShow", () => {
  const base = { hasThumb: true, thumb: "waiting", full: "waiting", wantFull: true } as const;

  it("shows the thumbnail first, then the full cutout", () => {
    expect(pictureToShow(base)).toBe("thumb");
    expect(pictureToShow({ ...base, thumb: "loaded" })).toBe("full");
  });

  it("stays on the thumbnail where the box is small", () => {
    expect(pictureToShow({ ...base, thumb: "loaded", wantFull: false })).toBe("thumb");
  });

  it("goes to the full cutout when there is no thumbnail to show, even in a small box", () => {
    expect(pictureToShow({ ...base, hasThumb: false, thumb: "lost", wantFull: false })).toBe("full");
    expect(pictureToShow({ ...base, thumb: "lost", wantFull: false })).toBe("full");
  });

  it("keeps the thumbnail when the full cutout cannot be read, and gives up only when neither can", () => {
    expect(pictureToShow({ ...base, thumb: "loaded", full: "lost" })).toBe("thumb");
    expect(pictureToShow({ ...base, thumb: "lost", full: "lost" })).toBe("none");
    expect(pictureToShow({ ...base, hasThumb: false, thumb: "lost", full: "lost" })).toBe("none");
  });
});
