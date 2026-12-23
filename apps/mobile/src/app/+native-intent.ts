import { nativeRedirect } from "../features/auth/nativeRedirect";

/** Expo Router's hook for every link the system opens the native app with; never called on web. See nativeRedirect. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  return nativeRedirect(path, initial);
}
