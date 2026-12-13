import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { settingGetNow, settingSet } from "../../data/kv";
import { autoAction, awayLongEnough, bundleBuildId, checkDue, compareBuild, mayAutoReload, readAutoSetting, type BuildVersion, type CheckResult, type CheckTrigger } from "./version";

/**
 * Web app updates (Roy, 2026-12-13): a home-screen web app keeps the loaded page alive, so after a deploy it runs the
 * old bundle until it is killed. This module asks the server for the deployed build id (`/version.json`, written by
 * `scripts/site-head.mjs`, served `no-store`) and compares it with the id baked into this bundle. Web only: on native
 * every function is a no-op and `useUpdateState` stays "off".
 *
 * Failure modes: a failed or odd answer is "unknown" and changes nothing (never a reload, never a prompt); blocked
 * storage keeps the setting for this page load only.
 */

/** Inlined by Expo at build time; the build command sets it from the commit (apps/mobile/vercel.json). */
// don't touch / must be the literal `process.env.EXPO_PUBLIC_…` expression: babel-preset-expo inlines only that exact
// form. Read through a variable or a destructure and the bundle ships `undefined`, which reads as a dev build forever.
const CURRENT_ID = bundleBuildId(process.env.EXPO_PUBLIC_BUILD_ID);
const CURRENT_BUILT_AT = process.env.EXPO_PUBLIC_BUILT_AT ?? null;

const AUTO_KEY = "fitcheck.autoUpdate";
const RELOADED_KEY = "fitcheck.reloadedFor";
const VERSION_URL = "/version.json";
const TIMEOUT_MS = 8000;

export type UpdateState = {
  /** "off" on native and in a build without an id: nothing to show, nothing to check. */
  status: "off" | "idle" | "checking" | "current" | "available" | "failed";
  remote: BuildVersion | null;
  auto: boolean;
  /** The automatic check found a newer build but it was not a safe moment to reload: show the banner. */
  offered: boolean;
};

const enabled = Platform.OS === "web" && typeof window !== "undefined" && CURRENT_ID !== null;

let state: UpdateState = {
  status: enabled ? "idle" : "off",
  remote: null,
  auto: readAutoSetting(settingGetNow(AUTO_KEY)),
  offered: false,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<UpdateState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const OFF: UpdateState = { status: "off", remote: null, auto: true, offered: false };

/** The running build, for the profile row. Null when there is none (dev, native). */
export function currentBuild(): BuildVersion | null {
  return enabled && CURRENT_ID !== null ? { id: CURRENT_ID, builtAt: CURRENT_BUILT_AT } : null;
}

/** Live update state for a screen. */
export function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, () => state, () => OFF);
}

// Flows that must not be cut by a reload (an intake upload, an open try-on) hold it while they run.
let holds = 0;
/** Holds automatic reloads until the returned release is called. Release is idempotent. */
export function holdUpdates(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

/** React form of holdUpdates: holds while `active` is true. */
export function useHoldUpdates(active: boolean): void {
  useEffect(() => (active ? holdUpdates() : undefined), [active]);
}

let lastCheckAt: number | null = null;
let inFlight: Promise<CheckResult> | null = null;

async function fetchVersionBody(): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // The query defeats any cache in between that ignores no-store (an old proxy, a service worker added later).
    const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: "no-store", signal: controller.signal });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One check; concurrent callers share it. Updates the store with what it found. `quiet` (automatic checks): a failed
 * check leaves the state as it was, so a background check offline neither shows an error nobody asked for nor hides
 * an update found earlier.
 */
function check(quiet = false): Promise<CheckResult> {
  if (!enabled) return Promise.resolve({ kind: "dev" });
  if (inFlight) return inFlight;
  const previous = state.status === "checking" ? "idle" : state.status;
  set({ status: "checking" });
  inFlight = fetchVersionBody().then((body) => {
    inFlight = null;
    lastCheckAt = Date.now();
    const result = compareBuild(CURRENT_ID, body);
    if (result.kind === "newer") set({ status: "available", remote: result.remote });
    else if (result.kind === "current") set({ status: "current", remote: null, offered: false });
    else set({ status: quiet ? previous : "failed" });
    return result;
  });
  return inFlight;
}

/** The profile's "check now". Never reloads by itself: the user taps "update". */
export function checkNow(): Promise<CheckResult> {
  return check();
}

/** Loads the new build. index.html is served must-revalidate and the bundles are content-hashed, so a reload is enough. */
export function applyUpdate(): void {
  if (enabled) window.location.reload();
}

/** Turns automatic updates on or off on this device. */
export function setAutoUpdate(on: boolean): void {
  set({ auto: on, offered: on ? state.offered : false });
  void settingSet(AUTO_KEY, on ? "on" : "off");
}

/** Hides the banner until the next check finds the update again. */
export function dismissOffer(): void {
  set({ offered: false });
}

/** Session storage, read and written with every failure swallowed: a blocked store only loses the loop guard. */
function sessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
/** False when the value could not be stored: the caller must then not reload, or a stale page would loop forever. */
function sessionSet(key: string, value: string): boolean {
  try {
    window.sessionStorage.setItem(key, value);
    return window.sessionStorage.getItem(key) === value;
  } catch {
    return false;
  }
}

/** Reloads for an automatic update, or offers it when this tab already reloaded for the same build (see mayAutoReload). */
function autoReload(): void {
  const remote = state.remote;
  if (remote === null) return;
  if (!mayAutoReload(sessionGet(RELOADED_KEY), remote.id)) {
    set({ offered: true });
    return;
  }
  // don't touch / fail closed: without a stored guard a stale index.html would reload on every start, forever.
  if (!sessionSet(RELOADED_KEY, remote.id)) {
    set({ offered: true });
    return;
  }
  applyUpdate();
}

/** When the page was last hidden; null while it has stayed visible since the last return. */
let hiddenAt: number | null = null;

async function autoCheck(trigger: CheckTrigger, away = false): Promise<void> {
  if (!enabled || !state.auto) return;
  if (!checkDue(trigger, lastCheckAt, Date.now())) {
    // Nothing new to fetch, but an update found earlier can still be applied now that the moment is safe.
    if (state.status === "available" && trigger === "foreground" && away && holds === 0) autoReload();
    return;
  }
  const result = await check(true);
  const action = autoAction(result, trigger, holds > 0, away);
  if (!state.auto) return;
  if (action === "reload") autoReload();
  else if (action === "offer") set({ offered: true });
}

let started = false;
/**
 * Starts the automatic updater once per page: a check at start, one on each return to the foreground (reloading only
 * after at least two minutes away), and one every 30 minutes while visible. Mounted by the root layout. Returns
 * nothing to clean up: it lives as long as the page.
 */
export function startAutoUpdate(): void {
  if (!enabled || started) return;
  started = true;
  void autoCheck("start");
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt ??= Date.now();
    else if (document.visibilityState === "visible") {
      const away = awayLongEnough(hiddenAt, Date.now());
      hiddenAt = null;
      void autoCheck("foreground", away);
    }
  });
  // A minute's tick; checkDue keeps the real fetches to one per 30 minutes. Hidden pages skip (and browsers throttle).
  setInterval(() => {
    if (document.visibilityState === "visible") void autoCheck("interval");
  }, 60 * 1000);
}
