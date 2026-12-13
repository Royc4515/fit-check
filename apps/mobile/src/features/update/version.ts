/**
 * Pure rules for "is there a newer web build than the one running" (web only; Roy, 2026-12-13). No fetch, no clock,
 * no window: the controller (`updateController.ts`) passes them in, so every case is a plain unit test.
 */

/** What `dist/version.json` holds; the same id is baked into the bundle as `EXPO_PUBLIC_BUILD_ID`. */
export type BuildVersion = { id: string; builtAt: string | null };

/** What one check found. `unknown` = could not tell (offline, 404, not JSON): never a prompt, never a reload. */
export type CheckResult =
  | { kind: "dev" }
  | { kind: "current" }
  | { kind: "newer"; remote: BuildVersion }
  | { kind: "unknown" };

/** Ids are a commit SHA or a timestamp; anything else (an HTML page served in its place, a typo) is not a build. */
const ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Reads the bundle's own build id from the inlined env value. Null for a dev build or a local export without one,
 * and for a value that is not an id: such a build has nothing to compare and never checks.
 */
export function bundleBuildId(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const id = raw.trim();
  return ID.test(id) ? id : null;
}

/**
 * Parses the body of `version.json`. Null for anything that is not `{ id: <build id>, builtAt?: string }`: a missing
 * file answered by the site's catch-all rewrite would be the app's HTML, and that must read as "unknown", not "newer".
 */
export function parseVersion(body: string): BuildVersion | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const id: unknown = Reflect.get(data, "id");
  const builtAt: unknown = Reflect.get(data, "builtAt");
  if (typeof id !== "string" || !ID.test(id)) return null;
  return { id, builtAt: typeof builtAt === "string" && builtAt.length > 0 ? builtAt : null };
}

/**
 * Compares the running bundle with what the server says. `fetched` is the response body, or null when the request
 * failed (offline, timeout, non-2xx). A build without an id never reports newer, whatever the server says.
 */
export function compareBuild(current: string | null, fetched: string | null): CheckResult {
  if (current === null) return { kind: "dev" };
  if (fetched === null) return { kind: "unknown" };
  const remote = parseVersion(fetched);
  if (remote === null) return { kind: "unknown" };
  return remote.id === current ? { kind: "current" } : { kind: "newer", remote };
}

/** Why the automatic check ran: the moment decides whether reloading is safe. */
export type CheckTrigger = "start" | "foreground" | "interval";

/**
 * What the automatic updater does with a result. A reload is safe right after the app starts and when it comes back
 * to the foreground (the user was away; nothing is mid-gesture), and only when no flow holds it (an intake upload, a
 * try-on sheet, a typed draft). A return counts only after `away` (awayLongEnough). Otherwise, and on the 30-minute
 * check while the user is in the app, it only offers the update.
 */
export function autoAction(result: CheckResult, trigger: CheckTrigger, held: boolean, away = true): "reload" | "offer" | "none" {
  if (result.kind !== "newer") return "none";
  if (held || trigger === "interval" || (trigger === "foreground" && !away)) return "offer";
  return "reload";
}

/**
 * Whether the automatic updater may reload for `remoteId`. `reloadedFor` is the id it last reloaded for in this tab
 * (session storage). Already reloaded for that id and still running the old bundle = the reload did not bring the new
 * page (a stale cached index.html): reloading again would loop forever, so it offers the update instead.
 */
export function mayAutoReload(reloadedFor: string | null, remoteId: string): boolean {
  return reloadedFor !== remoteId;
}

/** How long the page must have been hidden before a return to it may reload (see awayLongEnough). */
export const AWAY_MIN_MS = 2 * 60 * 1000;

/**
 * Whether the user was away long enough that a return is a fresh start. A quick switch (copying something, a photo
 * picker or camera that hides the page) comes back to what was on screen; reloading under it would lose it.
 * `hiddenAt` null = the page was never seen hidden, so this is not a return.
 */
export function awayLongEnough(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt >= AWAY_MIN_MS;
}

/** Minimum time between two automatic checks while the app stays visible (Roy's brief: at most every 30 minutes). */
export const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Whether an automatic check is due. `lastAt` null = never checked. A foreground return checks at once only when the
 * last check is older than a minute, so flicking between apps does not fetch on every switch.
 */
export function checkDue(trigger: CheckTrigger, lastAt: number | null, now: number): boolean {
  if (lastAt === null) return true;
  const age = now - lastAt;
  // A clock moved backwards reads as "due": a negative age would otherwise block checks until it caught up.
  if (age < 0) return true;
  if (trigger === "interval") return age >= CHECK_INTERVAL_MS;
  if (trigger === "foreground") return age >= 60 * 1000;
  return true;
}

/** The id as people read it: the first 7 characters, like a short commit SHA. */
export function shortId(id: string): string {
  return id.slice(0, 7);
}

/** The stored "update automatically" setting: on unless it was explicitly turned off. */
export function readAutoSetting(raw: string | null): boolean {
  return raw !== "off";
}
