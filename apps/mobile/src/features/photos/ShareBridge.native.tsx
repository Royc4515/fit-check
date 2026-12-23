import { getSharedPayloads } from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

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
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const check = () => {
      if (getSharedPayloads().length > 0) router.dismissTo("/intake");
    };
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, [router]);
  return null;
}
