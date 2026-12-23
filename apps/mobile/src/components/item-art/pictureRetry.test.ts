import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onPictureRound, pictureRound, pictureWasLost, rereadDelayMs, retryLostPictures } from "./pictureRetry";

describe("the round of attempts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    retryLostPictures();
    vi.useRealTimers();
  });

  it("asks again by the clock a few times, and no more until there may be a connection", () => {
    const before = pictureRound();
    const at: number[] = [];
    const start = Date.now();
    // A file that is gone: every round loses it again.
    const stop = onPictureRound(() => {
      at.push((Date.now() - start) / 1000);
      pictureWasLost();
    });
    pictureWasLost();
    vi.advanceTimersByTime(3_600_000);
    expect(at).toEqual([5, 15, 35, 75, 135]);
    retryLostPictures();
    expect(pictureRound()).toBe(before + 6);
    vi.advanceTimersByTime(5000);
    expect(pictureRound()).toBe(before + 7);
    stop();
  });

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
