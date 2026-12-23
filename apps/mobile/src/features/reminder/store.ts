import { useEffect, useState } from "react";
import { settingGet, settingSet } from "../../data/kv";
import { parseReminder, type ReminderTime } from "./plan";

/**
 * The reminder's setting: the chosen hour, or off. On the device only, not on the profile: the reminder belongs to the
 * phone that rings, and each phone has its own permission.
 */
const KEY = "fitcheck:daily-reminder";

const listeners = new Set<(time: ReminderTime | null) => void>();

/** The stored hour, or null for off (also when storage cannot be read). */
export async function getReminder(): Promise<ReminderTime | null> {
  return parseReminder(await settingGet(KEY));
}

/** Stores the hour (null = off) and tells every mounted reader. */
export async function saveReminder(time: ReminderTime | null): Promise<void> {
  await settingSet(KEY, time ?? "off");
  for (const fn of listeners) fn(time);
}

/** The setting, live; undefined until storage has answered. */
export function useReminder(): ReminderTime | null | undefined {
  const [time, setTime] = useState<ReminderTime | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    listeners.add(setTime);
    void getReminder().then((stored) => {
      if (active) setTime((shown) => (shown === undefined ? stored : shown));
    });
    return () => {
      active = false;
      listeners.delete(setTime);
    };
  }, []);
  return time;
}
