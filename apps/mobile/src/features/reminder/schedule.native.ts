import { t } from "i18next";
import * as Notifications from "expo-notifications";
import { calendarFromToday } from "../../data/dayContext";
import { getObservesShabbat } from "../../data/useObservance";
import { settingGet, settingSet } from "../../data/kv";
import { parseBasis, planReminders, planStands, storedBasis, type Reminder } from "./plan";
import { getReminder } from "./store";

/**
 * Hands the planned reminders to the phone. Local notifications only: no server, no push token, nothing to pay for.
 * The whole plan is replaced each time, so a changed hour, place or Shabbat setting never leaves an old one behind.
 */

const CHANNEL = "daily";
/** What the plan on the phone was made with (plan.ts PlanBasis); empty when it was made without a calendar. */
const BASIS_KEY = "fitcheck:daily-reminder:basis";

/** `noCalendar`: the user keeps Shabbat and Hebcal has never answered on this phone, so nothing is planned yet. */
export type SyncResult = "off" | "scheduled" | "noCalendar" | "failed";

function textOf(reminder: Reminder): { title: string; body: string } {
  if (reminder.kind === "morning") return { title: t("reminder.morningTitle"), body: t("reminder.morningBody") };
  return {
    title: t(reminder.kind === "shabbat" ? "reminder.shabbatTitle" : "reminder.holidayTitle"),
    body: t("reminder.eveBody", { time: reminder.candles }),
  };
}

/** Android shows nothing without a channel; on iOS this does nothing. Repeating it only renames the channel. */
async function openChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: t("reminder.title"),
    // eslint-disable-next-line import/namespace -- it is exported (the type checker agrees); the rule misreads the package's compiled enum
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Takes every planned reminder off the phone. The basis goes first: a plan half removed must not count as standing. */
async function cancelAll(): Promise<void> {
  await settingSet(BASIS_KEY, "");
  await Notifications.cancelAllScheduledNotificationsAsync();
}

async function replaceAll(): Promise<SyncResult> {
  try {
    const time = await getReminder();
    if (time === null) {
      await cancelAll();
      return "off";
    }
    const observes = await getObservesShabbat();
    const { tz, calendar } = observes ? await calendarFromToday() : { tz: "", calendar: null };
    // No network and no stored calendar for this spot: a right plan made earlier is better than none.
    if (observes && calendar === null && planStands(parseBasis(await settingGet(BASIS_KEY)), { time, tz })) return "scheduled";
    const reminders = planReminders({ now: new Date(), time, observes, calendar });
    await cancelAll();
    await openChannel();
    for (const reminder of reminders) {
      await Notifications.scheduleNotificationAsync({
        content: textOf(reminder),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: CHANNEL },
      });
    }
    if (!observes) return "scheduled";
    if (calendar === null) return "noCalendar";
    await settingSet(BASIS_KEY, storedBasis({ time, tz }));
    return "scheduled";
  } catch (error) {
    console.error("Scheduling the daily reminder failed", error);
    return "failed";
  }
}

let queue: Promise<unknown> = Promise.resolve();
let last: SyncResult | null = null;
const listeners = new Set<() => void>();

/** Lets the profile follow `lastSync`, also for plans made while it was not the one asking. */
export function onSync(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** How the last planning ended; null before the first one. */
export const lastSync = (): SyncResult | null => last;

function enqueue(work: () => Promise<SyncResult>): Promise<SyncResult> {
  // don't touch / one at a time. Two runs side by side both cancel first and then both schedule, and the phone rings
  // twice every morning.
  const run = queue.then(work).then((result) => {
    last = result;
    for (const fn of listeners) fn();
    return result;
  });
  queue = run;
  return run;
}

/** Plans the reminders again from the current settings, for a signed-in user. Never throws. */
export function syncReminders(): Promise<SyncResult> {
  return enqueue(replaceAll);
}

/** Clears the plan and leaves the setting: a signed-out phone has no outfit to announce. Never throws. */
export function clearReminders(): Promise<SyncResult> {
  return enqueue(async () => {
    try {
      await cancelAll();
      return "off";
    } catch (error) {
      console.error("Clearing the daily reminder failed", error);
      return "failed";
    }
  });
}

/** Asks for the permission if it can still be asked. False = refused; only the phone's settings can change that. */
export async function allowReminders(): Promise<boolean> {
  try {
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    // don't touch / Android 13 shows its question only once the app has a channel; without it the request is refused.
    await openChannel();
    return (await Notifications.requestPermissionsAsync()).granted;
  } catch (error) {
    console.error("Asking for the notification permission failed", error);
    return false;
  }
}

/** Whether the phone lets the app show notifications now. True when it cannot be read: no false alarm. */
export async function remindersAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return true;
  }
}
