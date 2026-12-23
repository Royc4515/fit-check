/**
 * Where a link that opened the native app should lead (used by app/+native-intent.ts). Pure, never throws.
 *
 * don't touch / Android delivers the Google sign-in's return address (`fitcheck://auth?code=...`) twice: to the
 * browser session waiting in signIn.ts, which finishes the sign-in, and to Expo Router as a deep link. There is no
 * `/auth` screen, so without this the user signs in and lands on "page not found". While the app is running the link
 * is dropped (null = stay where you are); if the link itself started the app, the waiting session is gone and the
 * root is the only sane place (the route guard shows sign-in again).
 *
 * @param path the address as the system handed it over: a full URL or a bare path
 * @param initial whether this link started the app
 * @returns the path to open, or null to stay on the current screen
 */
export function nativeRedirect(path: string, initial: boolean): string | null {
  // Photos sent from another app's share sheet arrive under this made-up address; useSharedPhotos picks them up there.
  if (/^(?:fitcheck:\/\/)?\/*expo-sharing\/?(?:[?#]|$)/.test(path)) return "/intake";
  // `/auth/google` is the website's own callback route and stays a normal route.
  const isAuthReturn = /^(?:fitcheck:\/\/)?\/*auth\/?(?:[?#]|$)/.test(path);
  if (!isAuthReturn) return path;
  return initial ? "/" : null;
}
