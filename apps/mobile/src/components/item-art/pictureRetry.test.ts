import { describe, expect, it, vi } from "vitest";
import { onPictureRound, pictureRound, pictureWasLost, rereadDelayMs, retryLostPictures } from "./pictureRetry";

describe("the round of attempts", () => {
  it("starts a new one only when a picture was lost since the last", () => {
    const heard = vi.fn();
    const stop = onPictureRound(heard);
    const before = pictureRound();
    retryLostPictures();
    expect(pictureRound()).toBe(before);
    pictureWasLost();
    pictureWasLost();
    retryLostPictures();
    retryLostPictures();
    expect(pictureRound()).toBe(before + 1);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    pictureWasLost();
    retryLostPictures();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("rereadDelayMs", () => {
  it("doubles from five seconds up to a minute", () => {
    expect([1, 2, 3, 4, 5, 6, 50].map(rereadDelayMs)).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
  });
});
