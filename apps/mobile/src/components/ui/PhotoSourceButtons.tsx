import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button } from "./Button";
import { ListRow } from "./ListRow";

/** Where a photo comes from. */
export type PhotoSource = "camera" | "library";

type Props = {
  /** Offer the camera (from `usePhotoPicker`: native, or a touch-first browser). Without it only the library shows. */
  camera: boolean;
  onPick: (source: PhotoSource) => void;
  /** The source of the first, stronger control when both show. Without a camera the library takes its place. */
  lead: PhotoSource;
  /**
   * `stack`: full-width buttons, one under the other (a screen's main action). `row`: buttons placed in the caller's
   * flex row, the second as a text button. `rows`: `ListRow`s, for a sheet.
   */
  layout: "stack" | "row" | "rows";
  /** Variant of the first button (`stack` and `row`). The second is outline in a stack, text in a row. */
  leadVariant?: "primary" | "ink" | "outline";
  /** Labels; default to the shared "צלם" and "מהגלריה". */
  cameraLabel?: string;
  libraryLabel?: string;
  disabled?: boolean;
};

/**
 * The one control for getting a photo, used everywhere a photo is taken or picked (DESIGN.md section 4): the camera
 * and the library side by side, with the camera hidden where there is none (desktop web). Picking itself, and the
 * line that says why the camera gave nothing (`PhotoIssueLine`), come from `usePhotoPicker`.
 */
export function PhotoSourceButtons({ camera, onPick, lead, layout, leadVariant = "outline", cameraLabel, libraryLabel, disabled = false }: Props) {
  const { t } = useTranslation();
  const label = (s: PhotoSource) => (s === "camera" ? (cameraLabel ?? t("photos.camera")) : (libraryLabel ?? t("photos.library")));
  const first: PhotoSource = camera ? lead : "library";
  const second: PhotoSource | null = camera ? (lead === "camera" ? "library" : "camera") : null;

  if (layout === "rows") {
    return (
      <>
        <ListRow label={label(first)} onPress={() => onPick(first)} disabled={disabled} />
        {second ? <ListRow label={label(second)} onPress={() => onPick(second)} disabled={disabled} /> : null}
      </>
    );
  }
  if (layout === "row") {
    return (
      <>
        <Button variant={leadVariant} label={label(first)} disabled={disabled} onPress={() => onPick(first)} />
        {second ? <Button variant="text" label={label(second)} disabled={disabled} onPress={() => onPick(second)} /> : null}
      </>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      <Button variant={leadVariant} label={label(first)} fullWidth disabled={disabled} onPress={() => onPick(first)} />
      {second ? <Button variant="outline" label={label(second)} fullWidth disabled={disabled} onPress={() => onPick(second)} /> : null}
    </View>
  );
}
