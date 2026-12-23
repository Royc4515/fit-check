import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { settingGet, settingGetNow, settingSet } from "../../data/kv";
import { readAheadNotes, type AheadNotes } from "./planAhead";

/** By user: on a shared device one user's meeting must not show for the next. */
const keyOf = (userId: string) => `fitcheck:ahead:v1:${userId}`;

// One copy for every mounted screen, as stored: Today writes it and a saved outfit's screen must see at once which of
// today's wears is the evening's, or its "wear today" would replace tonight's record.
let raw: string | null = null;
let loaded: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const set = (key: string, next: string | null) => {
  raw = next;
  loaded = key;
  for (const fn of listeners) fn();
};

/**
 * The user's notes of `date`, kept on the device (planAhead.ts AheadNotes). `ready` is false until they are read, so a recorded
 * evening outfit is not shown as today's for a moment. Storage that fails only loses them for the next start.
 */
export function useAheadNotes(userId: string, date: string): { notes: AheadNotes; ready: boolean; update: (fn: (n: AheadNotes) => AheadNotes) => void } {
  const key = keyOf(userId);
  const stored = useSyncExternalStore(subscribe, () => (loaded === key ? raw : settingGetNow(key)), () => null);
  const ready = useSyncExternalStore(subscribe, () => loaded === key, () => false);
  useEffect(() => {
    if (loaded === key) return;
    let active = true;
    void settingGet(key).then((value) => {
      // An answer given meanwhile is newer than what was stored.
      if (active && loaded !== key) set(key, value);
    });
    return () => {
      active = false;
    };
  }, [key]);
  const notes = useMemo(() => readAheadNotes(stored, date), [stored, date]);
  const update = useCallback(
    (fn: (n: AheadNotes) => AheadNotes) => {
      const next = JSON.stringify(fn(readAheadNotes(loaded === key ? raw : settingGetNow(key), date)));
      set(key, next);
      void settingSet(key, next);
    },
    [key, date]
  );
  return { notes, ready, update };
}
