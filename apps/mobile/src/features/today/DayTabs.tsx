import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { TextTabs } from "../../components/ui";
import type { ReactNode } from "react";
import { dayTabKeys, type DayTabsInput } from "./dayInForce";

/**
 * The day tabs (DESIGN.md "שלב 4.1" item 2): today, then each planned day, as the library `TextTabs` with the tabs
 * pattern's ids. One piece for Today and the saved outfit's screen, so both show the same tabs, labels and keyboard
 * behaviour (arrow keys move and select; focus stays on the tab). Renders nothing when the day has no planned day.
 *
 * @param idPrefix - ids of the tabs and the `TabPanel` they control; each screen its own.
 * @param inset - start and end padding of the scrolling row (the screen's gutter when the row is full-bleed).
 */
export function DayTabs(props: {
  day: DayTabsInput;
  value: string;
  onChange: (date: string) => void;
  inset: number;
  idPrefix: string;
  /** An action at the end of the tabs' own row (Today's "what do you have?"), so it takes no height from the outfit. */
  trailing?: ReactNode;
}) {
  const { t } = useTranslation();
  const keys = dayTabKeys(props.day);
  if (keys.length === 0) return null;
  const tabs = (
    <TextTabs
      tabs={keys.map((k) => ({ key: k.key, label: t(k.labelKey) }))}
      value={props.value}
      onChange={props.onChange}
      accessibilityLabel={t("today.tabs.label")}
      inset={props.inset}
      idPrefix={props.idPrefix}
    />
  );
  if (!props.trailing) return tabs;
  return (
    <View className="flex-row items-center" style={{ gap: 8, paddingEnd: props.inset }}>
      <View className="flex-1">{tabs}</View>
      {props.trailing}
    </View>
  );
}
