import { useCallback, useEffect, useState } from "react";
import { settingGet, settingGetNow, settingSet } from "../../data/kv";
import { readAheadNotes, type AheadNotes } from "./planAhead";

const KEY = "fitcheck:ahead:v1";

/**
 * The evening's notes of `date`, kept on the device (planAhead.ts AheadNotes). `ready` is false until they are read
 * (native only: the web reads them before the first render), so a recorded evening outfit is not shown as today's for a
 * moment. Storage that fails only loses them for the next start.
 */
export function useAheadNotes(date: string): { notes: AheadNotes; ready: boolean; update: (fn: (n: AheadNotes) => AheadNotes) => void } {
  const [notes, setNotes] = useState(() => readAheadNotes(settingGetNow(KEY), date));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void settingGet(KEY).then((raw) => {
      if (!active) return;
      setNotes(readAheadNotes(raw, date));
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [date]);
  // Written after the change, never on the first read: an effect on `notes` alone would store what was just read.
  const update = useCallback((fn: (n: AheadNotes) => AheadNotes) => {
    setNotes((cur) => {
      const next = fn(cur);
      void settingSet(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return { notes, ready, update };
}
