import { Linking, Platform, Pressable } from "react-native";
import { hoverProps } from "./interaction";
import { layout } from "../../theme/tokens";
import { Meta } from "./Type";

/**
 * A `Meta` line that opens an address: attribution and credits (the OpenStreetMap line on the location screen).
 * Ink-faint like any meta, underlined so it reads as a link without colour, a 44 hit area, link semantics, and the keyboard focus ring on web.
 * Under a resting mouse pointer the line turns ink.
 * On web it is a real anchor (new tab, noopener), so Enter, middle-click and "copy link" work; on native it opens
 * through Linking.
 * Failure modes: if the address cannot be opened the press does nothing (a credit is not worth an error state).
 */
export function MetaLink({ label, href }: { label: string; href: string }) {
  // react-native-web renders `href` as an <a>. A typed object spread because RN's types have no `href`, like
  // hoverProps.
  const anchor: object = Platform.OS === "web" ? { href, hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } } : {};
  return (
    <Pressable
      {...hoverProps("ink", true)}
      {...anchor}
      accessibilityRole="link"
      accessibilityLabel={label}
      // don't touch / no onPress on web: the anchor already navigates, and a handler too would open the page twice.
      onPress={Platform.OS === "web" ? undefined : () => void Linking.openURL(href).catch(() => undefined)}
      className="justify-center self-start"
      style={{ minHeight: layout.hit }}
    >
      {/* Sentence with a proper name, so no English uppercase from the Meta default. Underlined because a link in the
          same ink as the text beside it ("Built by Roy Carmelli") is otherwise told apart by nothing (DESIGN.md 1). */}
      <Meta style={{ textTransform: "none", textDecorationLine: "underline" }}>{label}</Meta>
    </Pressable>
  );
}
