import { useTranslation } from "react-i18next";
import { StatusLine } from "./StatusLine";

type Props = {
  /** From `usePhotoPicker`: null shows nothing. */
  issue: "denied" | "failed" | null;
  onOpenSettings: () => void;
  onRetry: () => void;
  /** Hides a refused-camera line the user has read. */
  onDismiss?: () => void;
  disabled?: boolean;
};

/**
 * Why the camera gave no photo, the same words everywhere: refused (with "פתח הגדרות", where the permission is
 * turned back on) or failed to open (with a retry). A cancel is not an issue and shows nothing.
 */
export function PhotoIssueLine({ issue, onOpenSettings, onRetry, onDismiss, disabled }: Props) {
  const { t } = useTranslation();
  if (issue === "denied") {
    return (
      <StatusLine
        variant="error"
        message={t("photos.denied")}
        action={{ label: t("photos.openSettings"), onPress: onOpenSettings }}
        secondaryAction={onDismiss ? { label: t("ui.close"), onPress: onDismiss } : undefined}
        disabled={disabled}
      />
    );
  }
  if (issue === "failed") return <StatusLine variant="error" message={t("photos.failed")} action={{ label: t("photos.retry"), onPress: onRetry }} disabled={disabled} />;
  return null;
}
