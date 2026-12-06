import { Text, View } from "react-native";
import { Button } from "./Button";
import { Display, type HeadingLevel } from "./Type";

type Props = {
  title: string;
  body: string;
  /** The one thing that fixes the emptiness. Ink, not accent: the screen's accent belongs to its main action. */
  action?: { label: string; onPress: () => void };
  /** Outline depth of the title: 2 inside a screen that has its own title, 1 when the empty state is the whole screen. */
  level?: HeadingLevel;
  /**
   * `top`: no space above the title, for an empty state that heads a column beside a title it should line up with
   * (desktop Today, whose masthead is in the next column). The 48 above it is the gap under a masthead on a phone, and
   * set the heading 40 px under the page title there (independent check, 2026-12-06).
   */
  flush?: "top";
};

/**
 * Designed empty state (DESIGN.md section 4): a display heading, one body line, at most one action. Start-aligned
 * like the rest of the editorial layout, never centred hero-style (section 1).
 */
export function EmptyState({ title, body, action, level = 2, flush }: Props) {
  return (
    <View className={flush === "top" ? "pb-12" : "py-12"}>
      <Display level={level}>{title}</Display>
      <Text className="mt-3 font-body text-body text-ink-soft">{body}</Text>
      {action ? (
        <View className="mt-6">
          <Button variant="ink" label={action.label} onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}
