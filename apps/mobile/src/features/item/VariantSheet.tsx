import { COLOR_NAMES, variantName, type ColorName, type IntakeQuoteResult, type Item } from "@fit-check/schema";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Meta, PhotoTile, Sheet, StatusLine, TextField, WaitLine } from "../../components/ui";
import { quoteRedraw } from "../../data/redraw";
import { previewVariant, saveVariant, type VariantPreview } from "../../data/variants";
import { Row } from "../intake/ChoiceRow";
import { failureMessage } from "../intake/failure";
import { COLOR_HEX } from "../intake/palette";
import { SwatchRow } from "../wardrobe/SwatchRow";
import { shadesOf } from "./shades";

type Props = {
  item: Item;
  open: boolean;
  onClose: () => void;
  /** The new variant is saved: the screen reloads, and the variant appears in this item's list. */
  onSaved: (id: string) => void;
};

/** What the sheet is doing; each step's failure stays with it until the next action (an error belongs to its action). */
type Step =
  | { kind: "idle" }
  | { kind: "previewing"; ai: boolean; earlier?: Shown }
  | { kind: "shown"; preview: Shown }
  /** `canDraw`: the source picture still has its background, which the paid AI can draw from; false when there is no picture at all. */
  | { kind: "noPicture"; canDraw: boolean }
  | { kind: "failed"; reason: string; preview?: Shown }
  | { kind: "saving"; preview: Shown | null };

/**
 * A preview together with the colour it was made for. The save sends this colour, never the one picked since, so a
 * picture can never be saved under another colour's name and tags (2026-12-13 review).
 */
type Shown = VariantPreview & { color: ColorName; hex: string };

const HEX = /^#?([0-9A-Fa-f]{6})$/;
const PREVIEW_ASPECT = 4 / 3;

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
  // Bumped by every colour change and every new preview: an answer for an earlier one is dropped on arrival.
  const generation = useRef(0);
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

  /** A new colour drops the preview, and any preview still on its way. Ignored while saving: the save is already sent. */
  const changeColour = (apply: () => void) => {
    if (step.kind === "saving") return;
    generation.current++;
    apply();
    setStep({ kind: "idle" });
  };

  const pickColor = (c: ColorName) =>
    changeColour(() => {
      setColor(c);
      // A shade of the previous colour does not carry over to this one; a code the user typed does.
      if (typedHex && shadesOf(COLOR_HEX[color]).some((s) => s.hex === hex)) setHexText("");
      if (!nameEdited.current) setName(variantName(item.name, item.tags.color_name, c));
    });

  const preview = async (ai: boolean) => {
    // Kept so a failed AI attempt falls back to the recolour already on screen instead of an empty sheet.
    const earlier = step.kind === "shown" ? step.preview : undefined;
    const mine = ++generation.current;
    const asked = { color, hex };
    setStep({ kind: "previewing", ai, earlier });
    const r = await previewVariant(item.id, asked.color, asked.hex, ai ? "ai" : "recolor");
    if (mine !== generation.current) return;
    if (r.ok) setStep({ kind: "shown", preview: { ...r, ...asked } });
    else if (r.reason === "has_background" || r.reason === "no_picture") setStep({ kind: "noPicture", canDraw: r.reason === "has_background" });
    else setStep({ kind: "failed", reason: r.reason, preview: earlier });
  };

  const save = async (shown: Shown | null) => {
    setStep({ kind: "saving", preview: shown });
    const r = await saveVariant({
      sourceId: item.id,
      colorName: shown?.color ?? color,
      colorHex: shown?.hex ?? hex,
      name: name.trim(),
      image: shown ? shown.image : "none",
      imagePath: shown?.image_path ?? null,
      thumbPath: shown?.thumb_path ?? null,
    });
    if (r.ok) onSaved(r.id);
    else setStep({ kind: "failed", reason: r.reason, preview: shown ?? undefined });
  };

  const shown =
    step.kind === "shown" ? step.preview : step.kind === "failed" || step.kind === "saving" ? (step.preview ?? null) : step.kind === "previewing" ? (step.earlier ?? null) : null;
  const busy = step.kind === "previewing" || step.kind === "saving";
  const price = quote?.ok ? `$${quote.price_usd.toFixed(3)}` : null;
  const aiLabel = price ? t("item.variant.aiPrice", { price }) : t("item.variant.ai");
  const nameOk = name.trim().length >= 2;
  // The chosen colour's shades, darkest first; the middle one is the palette's own. A shade is an exact hex under the
  // same colour name, so it goes through the hex field: picking one fills it, picking it again empties it.
  const shades = shadesOf(COLOR_HEX[color]);
  const base = shades.find((s) => s.level === 2)?.hex ?? COLOR_HEX[color].toUpperCase();
  const picked = shades.find((s) => s.hex === (typedHex ? hex : base))?.hex;
  const shadeLabel = (h: string) => t(`item.variant.shade.${shades.find((s) => s.hex === h)?.level ?? 2}`);

  return (
    <Sheet open={open} onClose={onClose} title={t("item.variant.title")}>
      <View className="gap-4">
        <Row
          title={t("item.spec.color")}
          unsure={false}
          values={COLOR_NAMES}
          proposed={undefined}
          selected={color}
          label={(v) => t(`wardrobe.color.${v}`)}
          swatch={(v) => COLOR_HEX[v]}
          onPick={pickColor}
        />
        <View className="gap-2">
          <Meta tone="text-ink-soft">{t("item.variant.shades")}</Meta>
          <SwatchRow
            swatches={shades.map((s) => ({ name: s.hex, hex: s.hex }))}
            selected={picked}
            onToggle={(h) => changeColour(() => setHexText(h === picked || h === base ? "" : h))}
            inset={0}
            label={shadeLabel}
            rowLabel={t("item.variant.shades")}
            selectedLabel={(name) => t("item.variant.shadeSelected", { shade: name })}
          />
        </View>
        <TextField
          label={t("item.variant.hex")}
          value={hexText}
          onChangeText={(v) => changeColour(() => setHexText(v))}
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
          <View className="w-1/2">
            {/* A new attempt pulses the earlier picture in place; the result, waited for, dissolves in slowly. */}
            <PhotoTile
              uri={shown.url}
              aspect={PREVIEW_ASPECT}
              developing={step.kind === "previewing"}
              reveal="slow"
              accessibilityLabel={t("item.variant.picture")}
            />
          </View>
        ) : null}

        {step.kind === "previewing" ? <WaitLine message={step.ai ? t("item.variant.drawing") : t("item.variant.previewing")} clock /> : null}
        {step.kind === "saving" ? <WaitLine message={t("item.variant.saving")} /> : null}
        {shown && step.kind === "shown" ? (
          shown.recolor_quality === "poor" ? (
            <StatusLine message={t("item.variant.poor")} />
          ) : (
            <StatusLine variant="ok" message={t("item.variant.good")} />
          )
        ) : null}
        {step.kind === "noPicture" ? <StatusLine message={t(step.canDraw ? "item.variant.noPicture" : "item.variant.noSource")} /> : null}
        {step.kind === "failed" ? <StatusLine variant="error" message={failureMessage(t, step.reason)} /> : null}

        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
          {shown && step.kind !== "previewing" ? (
            <Button variant="ink" label={t("item.variant.save")} disabled={busy || !nameOk} onPress={() => void save(shown)} />
          ) : step.kind === "noPicture" ? (
            <Button variant="ink" label={t("item.variant.saveNoPicture")} disabled={busy || !nameOk} onPress={() => void save(null)} />
          ) : (
            <Button variant="ink" label={t("item.variant.preview")} disabled={busy} onPress={() => void preview(false)} />
          )}
          {/* Paid: offered only when the free recolour is rough or impossible, never pressed for the user. */}
          {(shown?.recolor_quality === "poor" && shown.image === "recolor") || (step.kind === "noPicture" && step.canDraw) ? (
            <Button variant="text" label={aiLabel} disabled={busy} onPress={() => void preview(true)} />
          ) : null}
        </View>
      </View>
    </Sheet>
  );
}
