import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Linking } from "react-native";
import { useObservesShabbat } from "../../data/useObservance";
import { DEFAULT_TIME, type ReminderTime } from "./plan";
import { ReminderRows } from "./ReminderRows";
import { allowReminders, lastSync, onSync, remindersAllowed, syncReminders } from "./schedule.native";
import { saveReminder, useReminder } from "./store";

/**
 * The daily reminder in the profile, on the phone. The permission is asked for only by turning the reminder on.
 *
 * Failure modes: a refused permission leaves the reminder off and says so, with a way to the phone's settings; a
 * permission taken away later is noticed on return to the app; a plan that could not be made, here or when the app was
 * opened, offers another try.
 */
export function ReminderSection() {
  const time = useReminder();
  const observes = useObservesShabbat();
  const [denied, setDenied] = useState(false);
  const synced = useSyncExternalStore(onSync, lastSync, () => null);
  const on = time !== null && time !== undefined;

  useEffect(() => {
    const check = () =>
      void remindersAllowed().then((allowed) => setDenied((shown) => (allowed ? false : on || shown)));
    check();
    const sub = AppState.addEventListener("change", (state) => state === "active" && check());
    return () => sub.remove();
  }, [on]);

  const change = async (next: ReminderTime | null) => {
    await saveReminder(next);
    setDenied(false);
    await syncReminders();
  };
  const turnOn = async () => {
    if (await allowReminders()) await change(time ?? DEFAULT_TIME);
    else setDenied(true);
  };
  const issue = denied ? "denied" : on && (synced === "noCalendar" || synced === "failed") ? synced : null;
  const resolve = () => {
    if (issue !== "denied") return void change(time ?? null);
    void Linking.openSettings().catch((error: unknown) => console.error("Opening settings failed", error));
  };

  // Storage answers within a frame or two; showing "off" first would flicker for everyone who turned it on.
  if (time === undefined) return null;
  return (
    <ReminderRows time={time} observes={observes} issue={issue} onChange={(next) => void change(next)} onTurnOn={() => void turnOn()} onResolve={resolve} />
  );
}
