import { describe, expect, it } from "vitest";
import { cutoutUrls, needsFullCutout, pictureToShow, shownUri } from "./cutoutSource";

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

describe("shownUri", () => {
  const urls = cutoutUrls(KEY, R2, supabaseUrl);

  it("shows the primary until it fails", () => {
    expect(shownUri(urls, null)).toBe(urls.primary);
  });

  it("switches to the fallback once the primary failed", () => {
    expect(shownUri(urls, urls.primary)).toBe(urls.fallback);
  });

  it("ignores a failure that belongs to another image (recycled view)", () => {
    expect(shownUri(urls, `${R2}/other.png`)).toBe(urls.primary);
  });

  it("stays on the only address when there is no fallback", () => {
    const only = cutoutUrls(KEY, null, supabaseUrl);
    expect(shownUri(only, only.primary)).toBe(only.primary);
  });
});

describe("needsFullCutout", () => {
  it("keeps a small tile on the thumbnail and gives the hero the full cutout", () => {
    // The tallest garment (trousers) in a two-column outfit tile on phones 390 to 440 points wide, and in the hero
    // across the phone (about 230).
    expect(needsFullCutout(158, 2.75)).toBe(false);
    expect(needsFullCutout(158, 3)).toBe(false);
    expect(needsFullCutout(180, 3.5)).toBe(false);
    expect(needsFullCutout(230, 2.75)).toBe(true);
  });

  it("asks for nothing large before the box is measured", () => {
    expect(needsFullCutout(null, 3)).toBe(false);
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
