import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button } from "./Button";
import { PhotoTile } from "./PhotoTile";
import { Meta } from "./Type";

/** Side of a shot's thumbnail: on the 4px scale, small enough for ten in two rows on a phone. */
const THUMB = 64;
/** Meta is uppercase and tracked in English; this line is a sentence. */
const SENTENCE = { textTransform: "none", letterSpacing: 0 } as const;

type Props = {
  /** The photos shot so far, in order. */
  shots: readonly { uri: string }[];
  max: number;
  /** Adds the shots (ink: the screen's accent stays on its main action). */
  onSend: () => void;
  /** Another shot; hidden once the tray is full. */
  onMore: () => void;
  onDiscard: () => void;
  /** An earlier batch still runs: sending waits, shooting does not. */
  sendDisabled?: boolean;
};

/**
 * Shots waiting to be added (DESIGN.md "צילום"): thumbnails, "2 מתוך 10", and add / shoot another / discard.
 * Several garments can be shot in a row before anything is uploaded or paid for.
 */
export function ShotTray({ shots, max, onSend, onMore, onDiscard, sendDisabled = false }: Props) {
  const { t } = useTranslation();
  const full = shots.length >= max;
  return (
    <View style={{ gap: 12 }}>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {shots.map((s, i) => (
          <PhotoTile key={s.uri} uri={s.uri} width={THUMB} aspect={1} fit="cover" size="grid" accessibilityLabel={t("photos.tray.shot", { n: i + 1 })} />
        ))}
      </View>
      <Meta style={SENTENCE}>{full ? t("photos.tray.full", { max }) : t("photos.tray.count", { count: shots.length, max })}</Meta>
      <View className="flex-row flex-wrap items-center" style={{ columnGap: 12, rowGap: 8 }}>
        <Button variant="ink" label={t("photos.tray.send", { count: shots.length })} disabled={sendDisabled} onPress={onSend} />
        {full ? null : <Button variant="outline" label={t("photos.tray.more")} onPress={onMore} />}
        <Button variant="text" label={t("photos.tray.discard")} onPress={onDiscard} />
      </View>
    </View>
  );
}
