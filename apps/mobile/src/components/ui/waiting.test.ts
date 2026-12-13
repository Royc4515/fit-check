import { describe, expect, it } from "vitest";
import { CLOCK_AFTER_MS, elapsedLabel, stepFraction } from "./waiting";

describe("elapsedLabel", () => {
  it("stays hidden for a short wait", () => {
    expect(elapsedLabel(0, CLOCK_AFTER_MS - 1)).toBeNull();
    expect(elapsedLabel(10_000, 0)).toBeNull();
  });
  it("reads m:ss", () => {
    expect(elapsedLabel(0, 7_400)).toBe("0:07");
    expect(elapsedLabel(0, 102_000)).toBe("1:42");
  });
});

describe("stepFraction", () => {
  it("is half way through the running step", () => {
    expect(stepFraction(0, 4)).toBe(0.125);
    expect(stepFraction(3, 4)).toBe(0.875);
  });
  it("never reads full or past the end, and clamps garbage", () => {
    expect(stepFraction(9, 4)).toBe(0.875);
    expect(stepFraction(-2, 4)).toBe(0.125);
    expect(stepFraction(1, 0)).toBe(0);
    expect(stepFraction(Number.NaN, 3)).toBe(0);
  });
});
