import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { settingGet, settingGetNow, settingSet } from "../../data/kv";
import { readAheadNotes, type AheadNotes } from "./planAhead";

const KEY = "fitcheck:ahead:v1";

// One copy for every mounted screen, as stored: Today writes it and a saved outfit's screen must see at once which of
// today's wears is the evening's, or its "wear today" would replace tonight's record.
let raw: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const set = (next: string | null) => {
  raw = next;
  loaded = true;
  for (const fn of listeners) fn();
};

/**
 * The notes of `date`, kept on the device (planAhead.ts AheadNotes). `ready` is false until they are read, so a recorded
 * evening outfit is not shown as today's for a moment. Storage that fails only loses them for the next start.
 */
export function useAheadNotes(date: string): { notes: AheadNotes; ready: boolean; update: (fn: (n: AheadNotes) => AheadNotes) => void } {
  const stored = useSyncExternalStore(subscribe, () => (loaded ? raw : settingGetNow(KEY)), () => null);
  const ready = useSyncExternalStore(subscribe, () => loaded, () => false);
  useEffect(() => {
    if (loaded) return;
    void settingGet(KEY).then((value) => {
      // An answer given meanwhile is newer than what was stored.
      if (!loaded) set(value);
    });
  }, []);
  const notes = useMemo(() => readAheadNotes(stored, date), [stored, date]);
  const update = useCallback(
    (fn: (n: AheadNotes) => AheadNotes) => {
      const next = JSON.stringify(fn(readAheadNotes(loaded ? raw : settingGetNow(KEY), date)));
      set(next);
      void settingSet(KEY, next);
    },
    [date]
  );
  return { notes, ready, update };
}
