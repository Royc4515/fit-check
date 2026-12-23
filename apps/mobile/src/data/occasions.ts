import { OCCASION_TYPES, type OccasionType } from "@fit-check/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { cacheGet, cacheSet } from "./kv";
import { manualPayload, mergeOccasionRead, occasionsFromRows, otherOccasionTypes, type OccasionRow } from "./occasionRows";
import { isPreview, PreviewReadOnlyError } from "./preview";

/**
 * What is on a date (DESIGN.md "שלב 4.5", PRD 7.1): the occasion rows of `contexts`, which the app writes by hand and
 * the user's AI assistant writes through the MCP server. Signed-in client: RLS scopes every row to the user, and the
 * writes pass `user_id` because RLS checks it but does not fill it in.
 */

const CACHE_MS = 30 * 24 * 3600 * 1000;
const cacheKey = (date: string) => `fitcheck:occasion:v1:${date}`;

/**
 * The occasion in effect for each date, newest row wins. Throws on a network or permission error (the hook falls back
 * to the copy cached on the device). In design preview the read goes out like any read (anonymous: RLS returns no rows).
 */
export async function fetchOccasions(dates: readonly string[]): Promise<Record<string, OccasionRow | null>> {
  const { data, error } = await supabase
    .from("contexts")
    .select("date,type,source,payload,created_at")
    .in("date", [...dates])
    .in("type", [...OCCASION_TYPES])
    .order("created_at", { ascending: false });
  if (error) throw error;
  return occasionsFromRows(data ?? [], dates);
}

/**
 * Stores `type` by hand for `date`: the row FIRST (upsert on the unique user/date/type), THEN the other occasion types
 * are deleted, in the server's order (supabase/functions/mcp/context.ts): a failure between the two leaves two rows,
 * never none, and every reader takes the newest. Throws on failure; preview throws its read-only error.
 */
export async function storeOccasion(userId: string, date: string, type: OccasionType, existing: OccasionRow | null): Promise<OccasionRow> {
  if (isPreview()) throw new PreviewReadOnlyError("storeOccasion");
  const createdAt = new Date().toISOString();
  const payload = manualPayload(existing, type);
  const up = await supabase
    .from("contexts")
    .upsert({ user_id: userId, date, type, source: "manual", payload, created_at: createdAt }, { onConflict: "user_id,date,type" });
  if (up.error) throw up.error;
  const del = await supabase.from("contexts").delete().eq("date", date).in("type", otherOccasionTypes(type));
  // don't touch / the new row is stored and newest: it is the one in effect even if the cleanup failed, so this is
  // logged, not thrown (a retry of the same choice finishes it, as on the server).
  if (del.error) console.warn("Occasion cleanup failed", del.error.message);
  return { type, source: "manual", date, payload, createdAt };
}

/** Removes the occasion of `date` (every occasion type; calendar day types are never touched). Throws on failure. */
export async function clearOccasion(date: string): Promise<void> {
  if (isPreview()) throw new PreviewReadOnlyError("clearOccasion");
  const { error } = await supabase.from("contexts").delete().eq("date", date).in("type", [...OCCASION_TYPES]);
  if (error) throw error;
}

export type OccasionsState = {
  /** date -> occasion; a date not loaded yet is absent (the screen plans by the calendar meanwhile). */
  byDate: Readonly<Record<string, OccasionRow | null>>;
  /** Date -> what could not be stored, for the dates whose last write failed. */
  failed: Readonly<Record<string, OccasionType | null>>;
  /** Takes a date's failure off the screen: a newer answer that needs no write has replaced it. */
  dismissFailure: (date: string) => void;
  /** The server's answer for the dates on screen has arrived, or failed (the device copy then stands). */
  settled: boolean;
  /** Sets (or with null clears) the occasion of a date, at once on screen; rolled back if the write fails. Resolves to whether it is stored; never rejects. */
  choose: (date: string, type: OccasionType | null) => Promise<boolean>;
};

/**
 * The occasions of the dates on screen (today and the planned days): the copy cached on the device first, so the
 * screen works offline (item 4), then the server's answer, which is cached per date. Writes are optimistic with
 * rollback, and one at a time so a quick second tap cannot interleave with the first write.
 */
export function useOccasions(userId: string, dates: readonly string[]): OccasionsState {
  const key = dates.join(",");
  const [byDate, setByDate] = useState<Readonly<Record<string, OccasionRow | null>>>({});
  // Which set of dates has had its read answered (or failed): stored with its key so a new set reads as unsettled.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [failures, setFailures] = useState<Readonly<Record<string, OccasionType | null>>>({});
  const current = useRef(byDate);
  useEffect(() => {
    current.current = byDate;
  }, [byDate]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  // How many times the user has changed each date. A read applies to a date only if no change happened since the read
  // started: a slow first read answering "none" must not wipe a choice made while it was on its way.
  const changes = useRef<Record<string, number>>({});
  // What each date is known to hold, without the choices still on their way: where a failed write goes back to.
  const confirmed = useRef<Record<string, OccasionRow | null>>({});
  const pending = useRef<Record<string, Promise<boolean>>>({});
  const dismissFailure = useCallback((date: string) => setFailures(({ [date]: _gone, ...others }) => others), []);

  useEffect(() => {
    let active = true;
    const list = key.split(",");
    const startedAt = { ...changes.current };
    void (async () => {
      const cached = await Promise.all(list.map(async (d) => [d, await cacheGet<OccasionRow | null>(cacheKey(d), CACHE_MS)] as const));
      if (active) {
        const known = Object.fromEntries(cached.filter(([, v]) => v !== null));
        confirmed.current = { ...known, ...confirmed.current };
        // The device copy only fills dates nothing else has answered yet.
        setByDate((cur) => mergeOccasionRead(cur, Object.fromEntries(Object.entries(known).filter(([d]) => !(d in cur))), startedAt, changes.current));
      }
      try {
        // don't touch / after the writes already on their way: a read that starts beside one can answer without its row
        // and take the choice off the screen for a moment (seen in the check of 2026-12-23).
        // Until none is left: a choice made during the wait is on its way too.
        for (let seen: Promise<void> | null = null; seen !== queue.current; ) {
          seen = queue.current;
          await seen;
        }
        const readAt = { ...changes.current };
        const fresh = await fetchOccasions(list);
        if (!active) return;
        setByDate((cur) => mergeOccasionRead(cur, fresh, readAt, changes.current));
        for (const [d, v] of Object.entries(fresh)) {
          if ((changes.current[d] ?? 0) !== (readAt[d] ?? 0)) continue;
          confirmed.current[d] = v;
          void cacheSet(cacheKey(d), v);
        }
      } catch (error) {
        console.warn("Occasions unavailable, using the device copy", error);
      } finally {
        if (active) setSettledKey(key);
      }
    })();
    return () => {
      active = false;
    };
  }, [key]);

  const choose = useCallback(
    (date: string, type: OccasionType | null) => {
      const before = current.current[date] ?? null;
      dismissFailure(date);
      // A date that was never read is not known to be empty: clearing it must still reach the server.
      if (date in current.current && (before?.type ?? null) === type) return pending.current[date] ?? Promise.resolve(true);
      const change = (changes.current[date] ?? 0) + 1;
      changes.current = { ...changes.current, [date]: change };
      // Optimistic: the chip and the outfit change now (item 4).
      setByDate((cur) => ({ ...cur, [date]: type ? { type, source: "manual", date, payload: {}, createdAt: new Date().toISOString() } : null }));
      const written = queue.current.then(async () => {
        try {
          const stored = type ? await storeOccasion(userId, date, type, before) : null;
          if (!type) await clearOccasion(date);
          confirmed.current[date] = stored;
          // A newer choice for the date is already on screen and must stay there.
          if (changes.current[date] === change) setByDate((cur) => ({ ...cur, [date]: stored }));
          void cacheSet(cacheKey(date), stored);
          return true;
        } catch (error) {
          console.error("Occasion write failed", error);
          if (changes.current[date] === change) {
            // don't touch / a date that was never read goes back to unknown and not to "none": as "none", trying again to
            // clear it did nothing (found in the check of 2026-12-23).
            setByDate(({ [date]: _failed, ...others }) => (date in confirmed.current ? { ...others, [date]: confirmed.current[date] ?? null } : others));
            setFailures((cur) => ({ ...cur, [date]: type }));
          }
          return false;
        }
      });
      queue.current = written.then(() => undefined);
      pending.current[date] = written;
      void written.then(() => {
        if (pending.current[date] === written) delete pending.current[date];
      });
      return written;
    },
    [userId, dismissFailure]
  );

  return { byDate, failed: failures, dismissFailure, settled: settledKey === key, choose };
}
