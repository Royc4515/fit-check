import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Chip, Meta, Segmented, StatusLine } from "../../components/ui";
import { REMINDER_TIMES, type ReminderTime } from "./plan";

/** What stands in the way of a reminder that is on. */
export type ReminderIssue = "denied" | "noCalendar" | "failed";

type Props = {
  time: ReminderTime | null;
  /** The meta line names the Shabbat and holiday rule only to those it applies to. */
  observes: boolean;
  issue: ReminderIssue | null;
  onChange: (time: ReminderTime | null) => void;
  onTurnOn: () => void;
  /** Opens the phone's settings (`denied`) or tries again. */
  onResolve: () => void;
};

/**
 * The daily reminder's row in the profile (DESIGN.md "תזכורת יומית"): on or off, the hour once it is on, and one line
 * for what stands in the way. Only draws; the phone side is in ReminderSection.native.tsx, so the web gallery can
 * show every state.
 */
export function ReminderRows({ time, observes, issue, onChange, onTurnOn, onResolve }: Props) {
  const { t } = useTranslation();
  return (
    <View className="border-b border-hairline py-3" style={{ gap: 8 }}>
      <Text className="font-body text-body text-ink">{t("reminder.title")}</Text>
      <Segmented<"on" | "off">
        accessibilityLabel={t("reminder.title")}
        segments={[
          { key: "on", label: t("reminder.on") },
          { key: "off", label: t("reminder.off") },
        ]}
        value={time === null ? "off" : "on"}
        onChange={(next) => (next === "on" ? onTurnOn() : onChange(null))}
      />
      {time !== null ? (
        <View className="flex-row flex-wrap" style={{ gap: 8 }} accessibilityLabel={t("reminder.hour")}>
          {REMINDER_TIMES.map((option) => (
            <Chip key={option} label={option} selected={option === time} onPress={() => onChange(option)} />
          ))}
        </View>
      ) : null}
      <Meta style={{ textTransform: "none" }}>{t(observes ? "reminder.metaObserves" : "reminder.meta")}</Meta>
      {issue !== null ? (
        <StatusLine
          variant="error"
          message={t(`reminder.issue.${issue}`)}
          action={{ label: t(issue === "denied" ? "photos.openSettings" : "common.retry"), onPress: onResolve }}
        />
      ) : null}
    </View>
  );
}
