import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { applyUpdate, dismissOffer, useUpdateState } from "../features/update/updateController";
import { layout } from "../theme/tokens";
import { StatusLine } from "./ui";

/**
 * The automatic updater found a newer version at a moment it would not reload by itself (the user is in the app, or an
 * intake or try-on is running): one quiet line over a hairline, "update" and "later", never a dialog (Roy,
 * 2026-12-13). Placed where the preview banner goes (root layout, tab bar, desktop tabs), in the flow, for the same
 * reason (PreviewBanner.tsx). Renders nothing otherwise, and nothing on native.
 * `safeArea` is off when the banner sits above the tab bar, which already pads the bottom inset.
 */
export function UpdateBanner({ safeArea = true }: { safeArea?: boolean }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const update = useUpdateState();
  if (!update.offered || !update.auto || update.status !== "available") return null;
  return (
    <View className="border-t border-hairline bg-ivory" style={{ paddingBottom: safeArea ? insets.bottom : 0, paddingHorizontal: layout.gutter }}>
      <StatusLine
        variant="info"
        message={t("update.banner")}
        action={{ label: t("profile.update.apply"), onPress: applyUpdate }}
        secondaryAction={{ label: t("update.later"), onPress: dismissOffer }}
      />
    </View>
  );
}
