import { describe, expect, it } from "vitest";
import { autoAction, AWAY_MIN_MS, awayLongEnough, bundleBuildId, checkDue, mayAutoReload, CHECK_INTERVAL_MS, compareBuild, parseVersion, readAutoSetting, shortId } from "./version";

const SHA = "3f9c2a1b8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a";
const OTHER = "0a1b2c3d4e5f60718293a4b5c6d7e8f901234567";
const body = (v: object) => JSON.stringify(v);

describe("bundleBuildId", () => {
  it("is null in a dev build (no env value) and for a blank or odd value", () => {
    expect(bundleBuildId(undefined)).toBeNull();
    expect(bundleBuildId("")).toBeNull();
    expect(bundleBuildId("  ")).toBeNull();
    expect(bundleBuildId("<html>")).toBeNull();
  });
  it("keeps a SHA or a timestamp", () => {
    expect(bundleBuildId(SHA)).toBe(SHA);
    expect(bundleBuildId(" 1765600000 ")).toBe("1765600000");
  });
});

describe("parseVersion", () => {
  it("reads id and builtAt", () => {
    expect(parseVersion(body({ id: SHA, builtAt: "2026-12-13T10:00:00Z" }))).toEqual({ id: SHA, builtAt: "2026-12-13T10:00:00Z" });
  });
  it("builtAt is optional", () => {
    expect(parseVersion(body({ id: SHA }))).toEqual({ id: SHA, builtAt: null });
  });
  it("rejects HTML (the catch-all rewrite answering a missing file), malformed JSON and wrong shapes", () => {
    expect(parseVersion("<!DOCTYPE html><html></html>")).toBeNull();
    expect(parseVersion("{")).toBeNull();
    expect(parseVersion("null")).toBeNull();
    expect(parseVersion("[]")).toBeNull();
    expect(parseVersion(body({ id: 42 }))).toBeNull();
    expect(parseVersion(body({ id: "" }))).toBeNull();
    expect(parseVersion(body({ id: "a b" }))).toBeNull();
  });
});

describe("compareBuild", () => {
  it("a dev build never prompts, whatever the server says", () => {
    expect(compareBuild(null, body({ id: OTHER }))).toEqual({ kind: "dev" });
    expect(compareBuild(null, null)).toEqual({ kind: "dev" });
  });
  it("same id is current", () => {
    expect(compareBuild(SHA, body({ id: SHA, builtAt: "x" }))).toEqual({ kind: "current" });
  });
  it("another id is newer and carries the remote version", () => {
    expect(compareBuild(SHA, body({ id: OTHER, builtAt: "2026-12-13T10:00:00Z" }))).toEqual({
      kind: "newer",
      remote: { id: OTHER, builtAt: "2026-12-13T10:00:00Z" },
    });
  });
  it("a failed fetch (offline) or a body that is not a version is unknown, never newer", () => {
    expect(compareBuild(SHA, null)).toEqual({ kind: "unknown" });
    expect(compareBuild(SHA, "<html>")).toEqual({ kind: "unknown" });
    expect(compareBuild(SHA, "")).toEqual({ kind: "unknown" });
  });
});

describe("autoAction", () => {
  const newer = compareBuild(SHA, body({ id: OTHER }));
  it("reloads on start and on return to the foreground when nothing holds it", () => {
    expect(autoAction(newer, "start", false)).toBe("reload");
    expect(autoAction(newer, "foreground", false)).toBe("reload");
  });
  it("only offers while the user is in the app (interval) or a flow holds it", () => {
    expect(autoAction(newer, "interval", false)).toBe("offer");
    expect(autoAction(newer, "foreground", true)).toBe("offer");
    expect(autoAction(newer, "start", true)).toBe("offer");
  });
  it("a quick return (picker, copying something) only offers; a real absence reloads", () => {
    expect(autoAction(newer, "foreground", false, false)).toBe("offer");
    expect(autoAction(newer, "foreground", false, true)).toBe("reload");
  });
  it("does nothing unless there is a newer build", () => {
    for (const r of [compareBuild(SHA, body({ id: SHA })), compareBuild(SHA, null), compareBuild(null, body({ id: OTHER }))]) {
      expect(autoAction(r, "foreground", false)).toBe("none");
    }
  });
});

describe("checkDue", () => {
  const now = 1_000_000_000;
  it("always on the first check", () => {
    expect(checkDue("interval", null, now)).toBe(true);
  });
  it("interval: at most every 30 minutes", () => {
    expect(checkDue("interval", now - CHECK_INTERVAL_MS + 1, now)).toBe(false);
    expect(checkDue("interval", now - CHECK_INTERVAL_MS, now)).toBe(true);
  });
  it("foreground: not again within a minute (switching apps back and forth)", () => {
    expect(checkDue("foreground", now - 30_000, now)).toBe(false);
    expect(checkDue("foreground", now - 60_000, now)).toBe(true);
  });
  it("a clock that went backwards counts as due", () => {
    expect(checkDue("interval", now + 5_000, now)).toBe(true);
  });
});

describe("awayLongEnough", () => {
  it("needs the page seen hidden, for at least two minutes", () => {
    expect(awayLongEnough(null, 1_000_000)).toBe(false);
    expect(awayLongEnough(1_000_000 - AWAY_MIN_MS + 1, 1_000_000)).toBe(false);
    expect(awayLongEnough(1_000_000 - AWAY_MIN_MS, 1_000_000)).toBe(true);
  });
});

describe("mayAutoReload", () => {
  it("reloads once per new id; a second time for the same id would loop on a stale page", () => {
    expect(mayAutoReload(null, OTHER)).toBe(true);
    expect(mayAutoReload(SHA, OTHER)).toBe(true);
    expect(mayAutoReload(OTHER, OTHER)).toBe(false);
  });
});

describe("small helpers", () => {
  it("shortId is 7 characters", () => {
    expect(shortId(SHA)).toBe("3f9c2a1");
    expect(shortId("123")).toBe("123");
  });
  it("auto update is on unless stored as off", () => {
    expect(readAutoSetting(null)).toBe(true);
    expect(readAutoSetting("on")).toBe(true);
    expect(readAutoSetting("garbage")).toBe(true);
    expect(readAutoSetting("off")).toBe(false);
  });
});
