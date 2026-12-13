import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { PhotoTile, Skeleton, StatusLine, WaitLine } from "../../components/ui";
import { failureMessage, isRetryable } from "./failure";

/** Where one picked photo is in the pipeline. */
export type JobStatus = "waiting" | "uploading" | "separating" | "cropping" | "done" | "failed";

type Props = {
  /** The picked photo (a local URI), shown small so the user knows which photo the line is about. */
  preview: string;
  status: JobStatus;
  /** Garments found; shown when done. */
  count: number;
  /** Why it failed; read when `status` is "failed". */
  reason?: string;
  lowRes: boolean;
  /** Crops that could not be made. */
  skipped: number;
  /** Runs the photo again. Offered only for a failure where trying again can change the answer. */
  onRetry?: () => void;
  /** The garments' review cards, under the status. */
  children?: ReactNode;
  /** A garment card's width when the cards sit two up; the reserved card takes the same width. Full width otherwise. */
  cardWidth?: number;
};

const ltr = (s: string | number) => `⁦${s}⁩`;

/**
 * The steps a photo goes through before its garments can be reviewed, in order: the track fills by them. Waiting
 * (queued behind other photos) is not one: nothing has started, so no track and no clock.
 */
const STEPS: readonly JobStatus[] = ["uploading", "separating", "cropping"];
/** The garment card's photo, as GarmentReview draws it (40% of the card, 4:5): the reserved card matches it. */
const CARD_IMAGE_SHARE = "40%";
const CARD_IMAGE_ASPECT = 1.25;

/**
 * One photo's row: a small thumbnail on a tile ground and one status line for the current step (info while it runs,
 * ok when done, error with the reason and a retry when it failed). The low-resolution warning and the skipped-crops
 * count sit under it as info lines. Presentational: the container owns the pipeline.
 */
export function JobCard({ preview, status, count, reason, lowRes, skipped, onRetry, children, cardWidth }: Props) {
  const { t } = useTranslation();
  const failed = status === "failed";
  const step = STEPS.indexOf(status);
  const running = step >= 0 || status === "waiting";
  const message = failed
    ? failureMessage(t, reason ?? "unknown", "upload")
    : status === "done"
      ? t("intake.status.done", { count, n: ltr(count) })
      : t(`intake.status.${status}`);
  return (
    <View className="border-t border-hairline pt-4">
      <View className="flex-row items-start" style={{ gap: 16 }}>
        <PhotoTile uri={preview} size="mini" width={64} aspect={1.25} fit="cover" accessibilityLabel={t("intake.photo")} />
        <View className="flex-1">
          {running ? (
            // One line for all the steps, so the words cross-fade and the track fills; the clock restarts per step
            // ("separating, up to half a minute" counts the separating).
            <WaitLine message={message} step={step >= 0 ? { index: step, total: STEPS.length } : undefined} clock={step >= 0} clockKey={status} />
          ) : (
            <StatusLine
              variant={failed ? "error" : "ok"}
              message={message}
              action={failed && onRetry && isRetryable(reason ?? "unknown") ? { label: t("intake.fail.retry"), onPress: onRetry } : undefined}
            />
          )}
          {lowRes ? <StatusLine variant="info" message={t("intake.lowRes")} /> : null}
          {skipped > 0 ? <StatusLine variant="info" message={t("intake.skipped", { n: ltr(skipped) })} /> : null}
        </View>
      </View>
      {running && status !== "waiting" ? (
        // The first garment card's place, while the photo is still being separated: the card arrives into it.
        <View
          className="mt-4 flex-row"
          style={{ gap: 16, width: cardWidth ?? "100%" }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
        >
          <Skeleton width={CARD_IMAGE_SHARE} aspect={CARD_IMAGE_ASPECT} />
          <View className="flex-1" style={{ gap: 8 }}>
            <Skeleton width="70%" height={20} radius="sm" />
            <Skeleton width="45%" height={12} radius="sm" />
          </View>
        </View>
      ) : null}
      {children}
    </View>
  );
}
