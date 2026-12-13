import { useTranslation } from "react-i18next";
import type { PhotoSource } from "./PhotoSourceButtons";
import { StatusLine } from "./StatusLine";

type Props = {
  /** From `usePhotoPicker`: null shows nothing. */
  issue: "denied" | "failed" | null;
  /** Which source the issue came from: a gallery that failed is not "the camera did not open". */
  source?: PhotoSource;
  onOpenSettings: () => void;
  onRetry: () => void;
  /** Hides the line once the user has read it. */
  onDismiss?: () => void;
  disabled?: boolean;
};

/**
 * Why a pick gave no photo, the same words everywhere: the camera refused (with "פתח הגדרות", where the permission
 * is turned back on), or the camera or gallery failed to open (with a retry). A cancel is not an issue.
 */
export function PhotoIssueLine({ issue, source = "camera", onOpenSettings, onRetry, onDismiss, disabled }: Props) {
  const { t } = useTranslation();
  if (!issue) return null;
  const close = onDismiss ? { label: t("ui.close"), onPress: onDismiss } : undefined;
  if (issue === "denied") {
    return <StatusLine variant="error" message={t("photos.denied")} action={{ label: t("photos.openSettings"), onPress: onOpenSettings }} secondaryAction={close} disabled={disabled} />;
  }
  return (
    <StatusLine
      variant="error"
      message={source === "library" ? t("photos.libraryFailed") : t("photos.failed")}
      action={{ label: t("photos.retry"), onPress: onRetry }}
      secondaryAction={close}
      disabled={disabled}
    />
  );
}
