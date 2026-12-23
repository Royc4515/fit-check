import { describe, expect, it } from "vitest";
import { bringPictures } from "./pictureDownload";

const urls = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);
const never = () => false;

/** A phone that already holds `held`, cannot reach `broken`, finds no file for `gone`, and records what it was asked for. */
function phone(held: string[] = [], broken: (url: string) => boolean = never, gone: (url: string) => boolean = never) {
  const on = new Set(held);
  const asked: string[] = [];
  let now = 0;
  let most = 0;
  return {
    on,
    asked,
    most: () => most,
    has: async (url: string) => on.has(url),
    bring: async (url: string) => {
      asked.push(url);
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 1));
      now--;
      if (broken(url)) throw new Error("no");
      if (gone(url)) return false;
      on.add(url);
      return true;
    },
  };
}

describe("bringPictures", () => {
  it("brings only what is missing, in order, and each address once", async () => {
    const p = phone(["u1"]);
    const seen: string[] = [];
    expect(await bringPictures(["u0", "u1", "u2", "u0"], p, { atOnce: 1, stopped: never, onPhone: (u) => seen.push(u) })).toEqual({
      had: 1,
      brought: 2,
      missing: 0,
      failed: 0,
    });
    expect(p.asked).toEqual(["u0", "u2"]);
    expect(seen).toEqual(["u0", "u1", "u2"]);
  });

  it("never downloads more than `atOnce` together", async () => {
    const p = phone();
    await bringPictures(urls(20), p, { atOnce: 3, stopped: never });
    expect(p.on.size).toBe(20);
    expect(p.most()).toBe(3);
  });

  it("passes over a picture that fails and does not report it as held", async () => {
    const p = phone([], (u) => u === "u1");
    const seen: string[] = [];
    expect(await bringPictures(urls(3), p, { atOnce: 1, stopped: never, onPhone: (u) => seen.push(u) })).toEqual({ had: 0, brought: 2, missing: 0, failed: 1 });
    expect(seen).toEqual(["u0", "u2"]);
  });

  it("ends early with no connection, instead of asking for the whole wardrobe", async () => {
    const p = phone([], () => true);
    await bringPictures(urls(120), p, { atOnce: 3, stopped: never });
    expect(p.asked.length).toBeLessThan(8);
  });

  it("goes on after scattered failures", async () => {
    const p = phone([], (u) => Number(u.slice(1)) % 2 === 0);
    expect(await bringPictures(urls(20), p, { atOnce: 1, stopped: never })).toEqual({ had: 0, brought: 10, missing: 0, failed: 10 });
  });

  it("reaches the new garments past any number of old ones whose file is gone", async () => {
    // The wardrobe loads oldest first: 90 pictures on the phone, 10 with no file, then 10 new garments.
    const old = urls(100);
    const gone = new Set(old.filter((_, i) => i % 10 === 5));
    const p = phone(old.filter((u) => !gone.has(u)), never, (u) => gone.has(u));
    const seen: string[] = [];
    const fresh = Array.from({ length: 10 }, (_, i) => `new${i}`);
    expect(await bringPictures([...old, ...fresh], p, { atOnce: 3, stopped: never, onPhone: (u) => seen.push(u) })).toEqual({
      had: 90,
      brought: 10,
      missing: 10,
      failed: 0,
    });
    expect(seen.some((u) => gone.has(u))).toBe(false);
  });

  it("stops between pictures when told to", async () => {
    const p = phone();
    await bringPictures(urls(20), p, { atOnce: 1, stopped: () => p.asked.length >= 2 });
    expect(p.asked).toEqual(["u0", "u1"]);
  });

  it("treats a failing look at the phone as a failure, not a crash", async () => {
    const broken = { has: async () => Promise.reject(new Error("no")), bring: async () => true };
    expect((await bringPictures(["u0"], broken, { atOnce: 2, stopped: never })).failed).toBe(1);
  });
});
