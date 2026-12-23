import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AppState } from "react-native";
import { onLocationChange } from "../../data/location";
import { useObservesShabbat } from "../../data/useObservance";
import { syncReminders } from "./schedule.native";

/**
 * Keeps the planned reminders true to the settings while the app lives (mounted once, in the root layout), and opens
 * Today when one is tapped. Draws nothing.
 *
 * Plans again when the app opens and when it leaves the screen: by then Today has stored the newest calendar, and the
 * thirty days start over.
 */
export function ReminderBridge({ signedIn }: { signedIn: boolean }): null {
  const router = useRouter();
  const observes = useObservesShabbat();
  // The texts are written into the notifications when they are planned, so a language switch plans them again.
  const { i18n } = useTranslation();
  const language = i18n.language;

  useEffect(() => {
    void syncReminders(signedIn);
    const off = onLocationChange(() => void syncReminders(signedIn));
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void syncReminders(signedIn);
    });
    return () => {
      off();
      sub.remove();
    };
  }, [signedIn, observes, language]);

  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || !signedIn) return;
    // Cleared first: the phone keeps the last tap, and the next start would jump to Today again for no reason.
    Notifications.clearLastNotificationResponse();
    router.navigate("/");
  }, [response, signedIn, router]);
  return null;
}
