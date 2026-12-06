import { describe, expect, it } from "vitest";
import { arrivalOf } from "./flatLayArrival";

const photo = (id: string) => ({ item: { id, cutout_path: `u/${id}.png` } });
const drawing = (id: string) => ({ item: { id, cutout_path: null } });

describe("arrivalOf: an outfit arrives as one picture", () => {
  it("waits while any photo is still on its way", () => {
    expect(arrivalOf([photo("a"), photo("b")], new Set(["a"])).pending).toBe(
      true,
    );
  });

  it("is ready once every photo has loaded or failed", () => {
    expect(
      arrivalOf([photo("a"), photo("b")], new Set(["b", "a"])).pending,
    ).toBe(false);
  });

  it("never waits for a drawing, which has nothing to load", () => {
    expect(arrivalOf([drawing("a"), photo("b")], new Set(["b"])).pending).toBe(
      false,
    );
    expect(arrivalOf([drawing("a")], new Set()).pending).toBe(false);
  });

  it("has nothing to wait for with no garments (the build screen before a choice)", () => {
    expect(arrivalOf([], new Set())).toEqual({
      key: "",
      pending: false,
      started: false,
    });
  });

  it("has not started while no photo of the set has come in (a tile outside the viewport is not even requested)", () => {
    expect(arrivalOf([photo("a"), photo("b")], new Set()).started).toBe(false);
    expect(arrivalOf([photo("a"), photo("b")], new Set(["z"])).started).toBe(
      false,
    );
  });

  it("starts with the first photo to load or fail, or with a drawing", () => {
    expect(arrivalOf([photo("a"), photo("b")], new Set(["b"])).started).toBe(
      true,
    );
    expect(arrivalOf([drawing("a"), photo("b")], new Set()).started).toBe(true);
  });

  it("names the set, so the cap restarts for a new outfit and not for a photo that trickles in", () => {
    const before = arrivalOf([photo("a"), photo("b")], new Set());
    expect(arrivalOf([photo("a"), photo("b")], new Set(["a"])).key).toBe(
      before.key,
    );
    expect(arrivalOf([photo("a"), photo("c")], new Set(["a"])).key).not.toBe(
      before.key,
    );
  });
});
