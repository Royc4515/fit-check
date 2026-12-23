import { getSharedPayloads } from "expo-sharing";
import { useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { openTab } from "../nav/openTab";

/**
 * Opens Add clothes when photos shared from another app are waiting (mounted once, in the root layout, for a signed-in
 * user). Draws nothing.
 *
 * The share's own address (nativeRedirect) covers an app that is running or was closed. It is lost when Android stopped
 * the app in the background, and the route guard drops it for a signed-out user: both would land on Today with the
 * photos waiting and nothing said.
 */
export function ShareBridge(): null {
  const router = useRouter();
  // don't touch / waits until sign-in has left the screen: its guard goes to Today by itself a moment later, over
  // whatever was opened here, and the share would be read into a tray nobody sees.
  const signingIn = useSegments()[0] === "sign-in";
  useEffect(() => {
    if (Platform.OS !== "android" || signingIn) return;
    const check = () => {
      if (getSharedPayloads().length > 0) openTab(router, "/intake");
    };
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, [router, signingIn]);
  return null;
}
