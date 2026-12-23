import { t } from "i18next";
import * as Notifications from "expo-notifications";
import { calendarFromToday } from "../../data/dayContext";
import { getObservesShabbat } from "../../data/useObservance";
import { planReminders, type Reminder } from "./plan";
import { getReminder } from "./store";

/**
 * Hands the planned reminders to the phone. Local notifications only: no server, no push token, nothing to pay for.
 * The whole plan is replaced each time, so a changed hour, place or Shabbat setting never leaves an old one behind.
 */

const CHANNEL = "daily";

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

async function replaceAll(signedIn: boolean): Promise<SyncResult> {
  try {
    const time = signedIn ? await getReminder() : null;
    if (time === null) {
      await Notifications.cancelAllScheduledNotificationsAsync();
      return "off";
    }
    const observes = await getObservesShabbat();
    const calendar = observes ? await calendarFromToday() : null;
    const reminders = planReminders({ now: new Date(), time, observes, calendar });
    await Notifications.cancelAllScheduledNotificationsAsync();
    await openChannel();
    for (const reminder of reminders) {
      await Notifications.scheduleNotificationAsync({
        content: textOf(reminder),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: CHANNEL },
      });
    }
    return observes && calendar === null ? "noCalendar" : "scheduled";
  } catch (error) {
    console.error("Scheduling the daily reminder failed", error);
    return "failed";
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Plans the reminders again from the current settings. Never throws.
 * @param signedIn false clears them: a signed-out phone has no outfit to announce.
 */
export function syncReminders(signedIn: boolean): Promise<SyncResult> {
  // don't touch / one at a time. Two runs side by side both cancel first and then both schedule, and the phone rings
  // twice every morning.
  const run = queue.then(() => replaceAll(signedIn));
  queue = run;
  return run;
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
