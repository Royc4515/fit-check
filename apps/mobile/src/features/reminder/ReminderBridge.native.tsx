import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AppState } from "react-native";
import { onLocationChange } from "../../data/location";
import { useObservesShabbat } from "../../data/useObservance";
import { supabase } from "../../lib/supabase";
import { openTab } from "../nav/openTab";
import { clearReminders, syncReminders } from "./schedule.native";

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

  // don't touch / cleared by the sign-out itself and not by "no session": opened offline with an expired token, the app
  // has no session either, and that must not take a month of reminders away from somebody who never signed out.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") void clearReminders();
    });
    return () => data.subscription.unsubscribe();
  }, []);
  // The server can end the session while the app starts, before the listener above exists. No session and no error means
  // there is none to come back to; offline, the same question answers with an error.
  useEffect(() => {
    if (signedIn) return;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!data.session && !error) void clearReminders();
    });
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn) return;
    void syncReminders();
    const off = onLocationChange(() => void syncReminders());
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void syncReminders();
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
    openTab(router, "/");
  }, [response, signedIn, router]);
  return null;
}
