import { COLOR_NAMES, variantName, type ColorName, type IntakeQuoteResult, type Item } from "@fit-check/schema";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, PhotoTile, Sheet, StatusLine, TextField } from "../../components/ui";
import { quoteRedraw } from "../../data/redraw";
import { previewVariant, saveVariant, type VariantPreview } from "../../data/variants";
import { Row } from "../intake/ChoiceRow";
import { failureMessage } from "../intake/failure";
import { COLOR_HEX } from "../intake/palette";

type Props = {
  item: Item;
  open: boolean;
  onClose: () => void;
  /** The new variant is saved: the screen reloads the wardrobe and opens it. */
  onSaved: (id: string) => void;
};

/** What the sheet is doing; each step's failure stays with it until the next action (an error belongs to its action). */
type Step =
  | { kind: "idle" }
  | { kind: "previewing"; ai: boolean }
  | { kind: "shown"; preview: VariantPreview }
  | { kind: "noPicture" }
  | { kind: "failed"; reason: string; preview?: VariantPreview }
  | { kind: "saving"; preview: VariantPreview | null };

const HEX = /^#?([0-9A-Fa-f]{6})$/;
const PREVIEW_ASPECT = 4 / 3;
const PREVIEW_WIDTH = 200;

/** The first colour that is not the item's own: the sheet never opens on "the same colour". */
const firstOther = (own: ColorName) => COLOR_NAMES.find((c) => c !== own) ?? COLOR_NAMES[0];

/**
 * "יש לי גם בצבע אחר" (Roy, 2026-12-13): the same garment in another colour, without a photo. Pick the colour from
 * the app's palette (or type an exact hex), check the name, see the picture before anything is saved: a free
 * recolour of this item's picture, or, when that comes out rough, the paid AI drawing as a secondary action with its
 * price. Nothing is written until "שמור לארון"; the save reuses the previewed picture.
 */
export function VariantSheet({ item, open, onClose, onSaved }: Props) {
  const { t } = useTranslation();
  const [color, setColor] = useState<ColorName>(firstOther(item.tags.color_name));
  const [hexText, setHexText] = useState("");
  const [name, setName] = useState(() => variantName(item.name, item.tags.color_name, firstOther(item.tags.color_name)));
  // Once the user typed a name, a colour change no longer rewrites it.
  const nameEdited = useRef(false);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [quote, setQuote] = useState<IntakeQuoteResult | null>(null);

  const typedHex = HEX.exec(hexText.trim());
  const hex = typedHex ? `#${typedHex[1]!.toUpperCase()}` : COLOR_HEX[color];
  const hexBad = hexText.trim() !== "" && !typedHex;

  // The AI price is free to ask for, and shown on its button before anything is spent.
  useEffect(() => {
    if (!open || quote) return;
    let live = true;
    void quoteRedraw().then((q) => live && setQuote(q));
    return () => {
      live = false;
    };
  }, [open, quote]);

  const pickColor = (c: ColorName) => {
    setColor(c);
    setStep({ kind: "idle" });
    if (!nameEdited.current) setName(variantName(item.name, item.tags.color_name, c));
  };

  const preview = async (ai: boolean) => {
    setStep({ kind: "previewing", ai });
    const r = await previewVariant(item.id, color, hex, ai ? "ai" : "recolor");
    if (r.ok) setStep({ kind: "shown", preview: r });
    else if (r.reason === "no_picture") setStep({ kind: "noPicture" });
    else setStep((s) => ({ kind: "failed", reason: r.reason, preview: s.kind === "shown" ? s.preview : undefined }));
  };

  const save = async (shown: VariantPreview | null) => {
    setStep({ kind: "saving", preview: shown });
    const r = await saveVariant({
      sourceId: item.id,
      colorName: color,
      colorHex: hex,
      name: name.trim(),
      image: shown ? shown.image : "none",
      imagePath: shown?.image_path ?? null,
      thumbPath: shown?.thumb_path ?? null,
    });
    if (r.ok) onSaved(r.id);
    else setStep({ kind: "failed", reason: r.reason, preview: shown ?? undefined });
  };

  const shown = step.kind === "shown" ? step.preview : step.kind === "failed" || step.kind === "saving" ? (step.preview ?? null) : null;
  const busy = step.kind === "previewing" || step.kind === "saving";
  const price = quote?.ok ? `$${quote.price_usd.toFixed(3)}` : null;
  const aiLabel = price ? t("item.variant.aiPrice", { price }) : t("item.variant.ai");
  const nameOk = name.trim().length >= 2;

  return (
    <Sheet open={open} onClose={onClose} title={t("item.variant.title")}>
      <View style={{ gap: 16 }}>
        <Row
          title={t("item.spec.color")}
          unsure={false}
          values={COLOR_NAMES.filter((c) => c !== item.tags.color_name)}
          proposed={undefined}
          selected={color}
          label={(v) => t(`wardrobe.color.${v}`)}
          swatch={(v) => COLOR_HEX[v]}
          onPick={pickColor}
        />
        <TextField
          label={t("item.variant.hex")}
          value={hexText}
          onChangeText={(v) => {
            setHexText(v);
            setStep({ kind: "idle" });
          }}
          placeholder={COLOR_HEX[color]}
          maxLength={7}
        />
        {hexBad ? <StatusLine message={t("item.variant.hexBad")} /> : null}
        <TextField
          label={t("item.variant.name")}
          value={name}
          onChangeText={(v) => {
            nameEdited.current = true;
            setName(v);
          }}
          maxLength={80}
        />

        {shown ? (
          <View style={{ width: PREVIEW_WIDTH }}>
            <PhotoTile uri={shown.url} aspect={PREVIEW_ASPECT} accessibilityLabel={t("item.variant.picture")} />
          </View>
        ) : null}

        {step.kind === "previewing" ? <StatusLine message={step.ai ? t("item.variant.drawing") : t("item.variant.previewing")} /> : null}
        {step.kind === "saving" ? <StatusLine message={t("item.variant.saving")} /> : null}
        {shown && step.kind === "shown" ? (
          shown.recolor_quality === "poor" ? (
            <StatusLine message={t("item.variant.poor")} />
          ) : (
            <StatusLine variant="ok" message={t("item.variant.good")} />
          )
        ) : null}
        {step.kind === "noPicture" ? <StatusLine message={t("item.variant.noPicture")} /> : null}
        {step.kind === "failed" ? <StatusLine variant="error" message={failureMessage(t, step.reason)} /> : null}

        <View className="flex-row flex-wrap items-center" style={{ columnGap: 12, rowGap: 8 }}>
          {shown ? (
            <Button variant="ink" label={t("item.variant.save")} disabled={busy || !nameOk} onPress={() => void save(shown)} />
          ) : step.kind === "noPicture" ? (
            <Button variant="ink" label={t("item.variant.saveNoPicture")} disabled={busy || !nameOk} onPress={() => void save(null)} />
          ) : (
            <Button variant="ink" label={t("item.variant.preview")} disabled={busy} onPress={() => void preview(false)} />
          )}
          {/* Paid: offered only when the free recolour is rough or impossible, never pressed for the user. */}
          {(shown?.recolor_quality === "poor" && shown.image === "recolor") || step.kind === "noPicture" ? (
            <Button variant="text" label={aiLabel} disabled={busy} onPress={() => void preview(true)} />
          ) : null}
        </View>
      </View>
    </Sheet>
  );
}
