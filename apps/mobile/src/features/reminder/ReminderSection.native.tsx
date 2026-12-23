import { useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { useObservesShabbat } from "../../data/useObservance";
import { DEFAULT_TIME, type ReminderTime } from "./plan";
import { ReminderRows, type ReminderIssue } from "./ReminderRows";
import { allowReminders, remindersAllowed, syncReminders } from "./schedule.native";
import { saveReminder, useReminder } from "./store";

/**
 * The daily reminder in the profile, on the phone. The permission is asked for only by turning the reminder on.
 *
 * Failure modes: a refused permission leaves the reminder off and says so, with a way to the phone's settings; a
 * permission taken away later is noticed on return to the app; a plan that could not be made offers another try.
 */
export function ReminderSection() {
  const time = useReminder();
  const observes = useObservesShabbat();
  const [issue, setIssue] = useState<ReminderIssue | null>(null);
  const on = time !== null && time !== undefined;

  useEffect(() => {
    const check = () =>
      void remindersAllowed().then((allowed) =>
        setIssue((shown) => (allowed ? (shown === "denied" ? null : shown) : on ? "denied" : shown)),
      );
    check();
    const sub = AppState.addEventListener("change", (state) => state === "active" && check());
    return () => sub.remove();
  }, [on]);

  const change = async (next: ReminderTime | null) => {
    await saveReminder(next);
    const result = await syncReminders(true);
    setIssue(result === "noCalendar" || result === "failed" ? result : null);
  };
  const turnOn = async () => {
    if (await allowReminders()) await change(time ?? DEFAULT_TIME);
    else setIssue("denied");
  };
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
