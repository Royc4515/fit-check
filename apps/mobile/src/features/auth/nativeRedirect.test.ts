import { describe, expect, it } from "vitest";
import { nativeRedirect } from "./nativeRedirect";

describe("nativeRedirect", () => {
  it.each(["fitcheck://auth?code=abc", "fitcheck://auth/?code=abc#x", "fitcheck:///auth?code=abc", "/auth?code=abc", "fitcheck://auth"])(
    "keeps the running app where it is on the sign-in return %s",
    (path) => expect(nativeRedirect(path, false)).toBeNull(),
  );

  it("opens the root when the sign-in return started the app", () => {
    expect(nativeRedirect("fitcheck://auth?code=abc", true)).toBe("/");
  });

  it.each(["fitcheck://expo-sharing", "fitcheck://expo-sharing/", "/expo-sharing"])("opens Add for photos shared into the app: %s", (path) => {
    expect(nativeRedirect(path, true)).toBe("/intake");
    expect(nativeRedirect(path, false)).toBe("/intake");
  });

  it.each(["fitcheck://auth/google", "fitcheck://privacy", "fitcheck://join/abc", "/", "fitcheck://authors", ""])("leaves %s alone", (path) => {
    expect(nativeRedirect(path, false)).toBe(path);
    expect(nativeRedirect(path, true)).toBe(path);
  });
});
