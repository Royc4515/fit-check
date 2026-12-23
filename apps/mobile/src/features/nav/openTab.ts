import type { Href, useRouter } from "expo-router";

/**
 * Opens a tab from the root layout, outside every screen.
 * don't touch / two calls on purpose. `dismissTo` closes what is open over the tabs, and with nothing open it does
 * nothing at all when another tab is on screen. `navigate` changes the tab, and over an open item it adds a second set
 * of tabs, with whatever waited in Add left behind in the first.
 */
export function openTab(router: ReturnType<typeof useRouter>, href: Href): void {
  if (router.canDismiss()) router.dismissTo(href);
  else router.navigate(href);
}
