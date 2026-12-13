import type { IntakeQuoteResult, Item, ItemTags, RedrawSpec } from "@fit-check/schema";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Button, ListRow, PhotoSourceButtons, Sheet, StatusLine } from "../../components/ui";
import { enhanceCutout, preparePhoto, reasonOf, removeBackground, sourceCropPath, wholePhotoGarment } from "../../data/intake";
import { quoteRedraw, saveRedrawSpec } from "../../data/redraw";
import { fetchVariantSource, redrawVariant } from "../../data/variants";
import type { PhotoIssue, PhotoSource, PickedAsset } from "../photos/photoRules";
import { usePhotoPicker } from "../photos/usePhotoPicker";
import { failureMessage, isRetryable } from "../intake/failure";
import { normalizeTags } from "../intake/tagRules";
import { RedrawComposer } from "../redraw/RedrawComposer";
import { VariantSheet } from "./VariantSheet";
import { colorHexFor, type ItemEdits } from "./edit";
import { recutReplacesImproved } from "./recut";

/** What the picture is doing, for the status line under the hero. */
export type ImageStatus =
  | { kind: "replacing" }
  | { kind: "recutting" }
  /** A colour variant's picture is being drawn with AI from its source garment. */
  | { kind: "drawing" }
  | { kind: "kept-uncut" }
  | { kind: "failed"; message: string; retry?: () => void }
  /** The camera gave no photo: refused or failed to open (`PhotoIssueLine`). */
  | { kind: "photo"; issue: PhotoIssue; source: PhotoSource; retry: () => void };

type Props = {
  item: Item;
  edits: ItemEdits;
  open: boolean;
  onClose: () => void;
  /** The item was archived: the screen closes. */
  onRemoved: () => void;
  /**
   * Asked before the archive: runs `archive` once nothing typed can be lost (an open change is saved first), and
   * `refused` instead when that save failed.
   */
  beforeRemove: (archive: () => void, refused: () => void) => void;
  onImageStatus: (status: ImageStatus | null) => void;
};

/** Reasons the data layer answers with (`intake.reason.*`); anything else reads as the generic failure. */
const KNOWN_REASONS = new Set([
  "billing_required",
  "rate_limited",
  "monthly_limit",
  "user_monthly_limit",
  "daily_limit",
  "network",
  "bad_response",
  "preview",
  "ai_failed",
  "not_found",
]);

class ReasonError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/**
 * What the sheet shows: the rows, or the confirm step of removing the item, of a re-cut that replaces an improved
 * picture, or of the paid AI picture of a colour variant.
 */
type Step = "rows" | "remove" | "recut" | "variantAi";

/** Display price of one redraw, as the composer shows it. */
const priceOf = (q: IntakeQuoteResult | null) => (q?.ok ? `$${q.price_usd.toFixed(3)}` : null);

/**
 * The item's `more_horiz` sheet (DESIGN.md section 3 "פריט" item 6 and "שלב 2"): replace the photo, improve with AI
 * (only when the picture has a source crop to redraw from; the price is on the row), remove the background again
 * from that same crop (free; behind a confirm step when the current picture is an AI redraw or a hand-cleaned one,
 * which the cutout of the raw photo would replace), and remove from the wardrobe behind a confirm
 * step inside the sheet. No accent anywhere: removal is ink text and an ink confirm button, not a red one.
 * The AI composer opens in its own sheet; its submit button carries the price, and that is the only confirmation.
 */
export function ItemActions({ item, edits, open, onClose, onRemoved, beforeRemove, onImageStatus }: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("rows");
  const [removing, setRemoving] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);
  const [quote, setQuote] = useState<IntakeQuoteResult | null>(null);
  // Composer: `composing` holds it mounted through its sheet's closing animation; `opening` is a fresh key per open.
  const [composing, setComposing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [opening, setOpening] = useState(0);
  // The composer's garment words are tag edits that stay a draft until a redraw succeeds (as in the old editor).
  const [draftTags, setDraftTags] = useState<ItemTags>(item.tags);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const canRedraw = sourceCropPath(item.cutout_path) !== null;
  // A colour variant has no photo of its own: its AI picture is drawn from the garment it was made from. Undefined
  // until asked, null when the item is not a variant.
  const [variantSource, setVariantSource] = useState<string | null | undefined>(undefined);
  const canDrawVariant = !canRedraw && typeof variantSource === "string";
  // A ref for the guard (the confirm button's closure is from an earlier render) and state for the rows: while the
  // drawing runs, a replaced photo would be overwritten by its late result, so the picture rows wait.
  const drawingVariant = useRef(false);
  const [drawingVariantNow, setDrawingVariantNow] = useState(false);
  // Asked once per opening, until it has an answer: a failed read asks again next time.
  const [sourceAsk, setSourceAsk] = useState(0);
  const [recutting, setRecutting] = useState(false);
  // The variant sheet: mounted from its first opening, with a fresh key per opening so it starts clean each time.
  const [variantOpen, setVariantOpen] = useState(false);
  const [variantKey, setVariantKey] = useState(0);
  // A ref, not the state: the retry on the failure line is a closure from an earlier render.
  const recutBusy = useRef(false);

  // Asked once, on the first opening, and only for an item without a photo of its own.
  const wantsSource = open && !canRedraw && variantSource === undefined;
  useEffect(() => {
    if (!wantsSource) return;
    let live = true;
    void fetchVariantSource(item.id).then((s) => live && setVariantSource(s));
    return () => {
      live = false;
    };
  }, [wantsSource, item.id, sourceAsk]);

  // The price is free to ask for; it is on the row before anything is spent. Asked once, on the first opening.
  const wantsQuote = open && (canRedraw || canDrawVariant);
  useEffect(() => {
    if (!wantsQuote || quote) return;
    let live = true;
    void quoteRedraw().then((q) => live && setQuote(q));
    return () => {
      live = false;
    };
  }, [wantsQuote, quote]);

  const close = () => {
    if (variantSource === undefined) setSourceAsk((n) => n + 1);
    setStep("rows");
    setRemoveFailed(false);
    onClose();
  };

  // The sheet closes before the camera or library opens, so a refused camera is said under the hero, not here.
  const photos = usePhotoPicker({ onIssue: (issue, source, retry) => onImageStatus({ kind: "photo", issue, source, retry }) });

  /** A new photo of the same garment (shot or picked): uploaded as a fresh crop, cut out when the worker can. */
  const replacePhoto = async (asset: PickedAsset) => {
    onImageStatus({ kind: "replacing" });
    try {
      const photo = await preparePhoto(asset.uri, asset.width, asset.height);
      const crop = await wholePhotoGarment(edits.userId, photo, `edit-${Date.now()}`);
      const cut = await removeBackground(crop.path);
      await edits.setImage(item.id, cut.ok ? cut.path : crop.path, cut.ok ? cut.thumb_path : null);
      // The photo is kept even without its background removed (better than nothing), but the user should know why
      // it looks different from the rest of the wardrobe.
      onImageStatus(cut.ok ? null : { kind: "kept-uncut" });
    } catch (error) {
      console.error("Item replacing failed", error);
      onImageStatus({ kind: "failed", message: t("item.edit.failed.replacing") });
    }
  };

  /**
   * Removes the background again from the item's own source crop, through the same worker call "replace photo" uses
   * (intake-cutout, free). Success points the item at the new cutout, so the hero shows it. A failure says why under
   * the hero, with a retry when trying again can help (never for the design preview, which blocks the call).
   */
  const recut = async () => {
    close();
    const source = sourceCropPath(item.cutout_path);
    if (!source || recutBusy.current) return;
    recutBusy.current = true;
    setRecutting(true);
    onImageStatus({ kind: "recutting" });
    try {
      const cut = await removeBackground(source);
      if (!cut.ok) throw new ReasonError(cut.reason);
      await edits.setImage(item.id, cut.path, cut.thumb_path);
      onImageStatus(null);
    } catch (error) {
      console.error("Item re-cut failed", error);
      const reason = error instanceof ReasonError ? error.reason : reasonOf(error);
      const message = reason === "not_configured" ? t("item.recut.notConfigured") : failureMessage(t, reason);
      onImageStatus({ kind: "failed", message, retry: isRetryable(reason) ? () => void recut() : undefined });
    } finally {
      recutBusy.current = false;
      setRecutting(false);
    }
  };

  const openComposer = () => {
    close();
    setDraftTags(item.tags);
    setDrawError(null);
    setOpening((n) => n + 1);
    setComposing(true);
    setComposerOpen(true);
  };

  /**
   * Redraws from the real crop (never from an earlier redraw), then removes the redraw's white background. Words
   * changed in the composer are tag edits, saved with the new image through the same payload builder as every other
   * edit: otherwise the wardrobe would show a navy shirt the engine still thinks is black. The spec is stored so the
   * next redraw starts from it.
   */
  const enhance = async (spec: RedrawSpec) => {
    setDrawing(true);
    setDrawError(null);
    try {
      const source = sourceCropPath(item.cutout_path);
      if (!source) throw new ReasonError("not_found");
      const drawn = await enhanceCutout(source, spec);
      if (!drawn.ok) throw new ReasonError(drawn.reason);
      await edits.save(item.id, { tags: draftTags });
      // The server usually clears the white itself; the worker is only asked when that check declined.
      if (drawn.transparent) await edits.setImage(item.id, drawn.path, drawn.thumb_path ?? null);
      else {
        const cut = await removeBackground(drawn.path);
        await edits.setImage(item.id, cut.ok ? cut.path : drawn.path, cut.ok ? cut.thumb_path : null);
        onImageStatus(cut.ok ? null : { kind: "kept-uncut" });
      }
      await saveRedrawSpec(item.id, spec);
      setComposerOpen(false);
    } catch (error) {
      console.error("Item enhancing failed", error);
      const reason = error instanceof ReasonError && KNOWN_REASONS.has(error.reason) ? error.reason : null;
      setDrawError(reason ? t(`intake.reason.${reason}`) : t("item.edit.failed.enhancing"));
    } finally {
      setDrawing(false);
    }
  };

  /**
   * The variant's picture drawn again with AI, in its own colour, from its source garment (paid, confirmed in the
   * sheet with the price on the button). The picture stays and pulses under the hero until the new one is there; a
   * refusal at the cap or the allowance says so there, and nothing was spent.
   */
  const drawVariant = async () => {
    close();
    if (!variantSource || drawingVariant.current) return;
    drawingVariant.current = true;
    setDrawingVariantNow(true);
    onImageStatus({ kind: "drawing" });
    try {
      const drawn = await redrawVariant(variantSource, item.tags.color_name, item.tags.color_hex);
      if (!drawn.ok) throw new ReasonError(drawn.reason);
      await edits.setImage(item.id, drawn.image_path, drawn.thumb_path);
      onImageStatus(null);
    } catch (error) {
      console.error("Variant drawing failed", error);
      const reason = error instanceof ReasonError ? error.reason : reasonOf(error);
      onImageStatus({ kind: "failed", message: variantFailure(reason) });
    } finally {
      drawingVariant.current = false;
      setDrawingVariantNow(false);
    }
  };

  /**
   * The failure line of a variant drawing. The intake's lines speak of separating and uploading photos, which a
   * variant never does, so only the reasons that mean the same thing here are reused.
   */
  const variantFailure = (reason: string) => {
    if (reason === "ai_failed") return t("item.variant.drawFailed");
    if (reason === "not_found" || reason === "no_picture" || reason === "has_background") return t("item.variant.noSource");
    if (reason === "monthly_limit") return t("item.variant.monthlyLimit");
    if (reason === "user_monthly_limit" || reason === "network" || reason === "preview") return t(`intake.reason.${reason}`);
    return t("item.edit.failed.enhancing");
  };

  /** Not removing after all: the confirm step and its failure line go together (an error belongs to its action). */
  const keep = () => {
    setStep("rows");
    setRemoveFailed(false);
  };

  /**
   * Removal goes through the screen's writing first (`beforeRemove`): an open, changed, valid field is saved once and
   * the item is archived only after that save succeeded. If the save fails the item stays, this sheet closes, and the
   * field is left open with its typed text and error line, where "נסה שוב" is.
   */
  const remove = () => {
    setRemoving(true);
    setRemoveFailed(false);
    beforeRemove(
      () => void archive(),
      () => {
        setRemoving(false);
        close();
      }
    );
  };

  const archive = async () => {
    try {
      await edits.archive(item.id);
      close();
      onRemoved();
    } catch (error) {
      console.error("Item removing failed", error);
      setRemoveFailed(true);
    } finally {
      setRemoving(false);
    }
  };

  const price = priceOf(quote);

  return (
    <>
      <Sheet open={open} onClose={close} title={item.name}>
        {step === "recut" ? (
          // An improved picture (AI redraw, hand-cleaned) would be replaced by a cutout of the raw photo: say so and
          // send nothing before the confirmation (verification D1: a silent re-cut replaced 82 of 82 such pictures).
          <View style={{ gap: 16 }}>
            <Text className="font-body text-body text-ink">{t("item.recut.confirmTitle")}</Text>
            <Text className="font-body text-body-sm text-ink-soft">{t("item.recut.confirmBody")}</Text>
            <View className="flex-row flex-wrap items-center" style={{ columnGap: 12, rowGap: 8 }}>
              <Button variant="ink" label={t("item.recut.confirm")} onPress={() => void recut()} />
              <Button variant="outline" label={t("item.recut.cancel")} onPress={() => setStep("rows")} />
            </View>
          </View>
        ) : step === "variantAi" ? (
          // Paid: the button carries the price, and it is the only confirmation (as in the redraw composer).
          <View style={{ gap: 16 }}>
            <Text className="font-body text-body text-ink">{t("item.variant.redrawTitle")}</Text>
            <Text className="font-body text-body-sm text-ink-soft">{t("item.variant.redrawBody")}</Text>
            <View className="flex-row flex-wrap items-center" style={{ columnGap: 24, rowGap: 8 }}>
              {/* No paid tap without its price: the button waits for the quote (money rule). */}
              <Button variant="ink" label={price ? t("item.variant.aiPrice", { price }) : t("item.variant.ai")} disabled={!price} onPress={() => void drawVariant()} />
              <Button variant="text" label={t("item.recut.cancel")} onPress={() => setStep("rows")} />
            </View>
          </View>
        ) : step === "remove" ? (
          <View style={{ gap: 16 }}>
            <Text className="font-body text-body text-ink">{t("item.actions.removeTitle")}</Text>
            <Text className="font-body text-body-sm text-ink-soft">{t("item.actions.removeBody")}</Text>
            {removeFailed ? <StatusLine variant="error" message={t("item.edit.failed.removing")} /> : null}
            <View className="flex-row flex-wrap items-center" style={{ columnGap: 24, rowGap: 8 }}>
              <Button variant="ink" label={removing ? t("item.edit.removing") : t("item.actions.removeConfirm")} disabled={removing} onPress={() => void remove()} />
              <Button variant="text" label={t("item.actions.keep")} disabled={removing} onPress={keep} />
            </View>
          </View>
        ) : (
          <View className="border-t border-hairline">
            <PhotoSourceButtons
              camera={photos.camera}
              // don't touch / the picker opens while the sheet is still up, and the sheet closes once a photo came back
              // or the pick ended: presenting the camera from a Modal that is mid-dismissal can fail on iOS, which
              // would show nothing at all (review of #103).
              onPick={(source) =>
                void photos
                  .pick(source, 1, ([asset]) => {
                    close();
                    return asset ? replacePhoto(asset) : undefined;
                  })
                  .finally(close)
              }
              lead="library"
              layout="rows"
              libraryLabel={t("item.edit.replacePhoto")}
              cameraLabel={t("item.edit.takePhoto")}
              disabled={drawingVariantNow}
            />
            {canRedraw ? <ListRow label={t("intake.enhance")} value={price ?? undefined} onPress={openComposer} /> : null}
            {canDrawVariant ? <ListRow label={t("intake.enhance")} value={price ?? undefined} onPress={() => setStep("variantAi")} disabled={drawingVariantNow} /> : null}
            {/* Free, so no price on the row; only when there is a source crop to cut from. */}
            {canRedraw ? (
              <ListRow
                label={t("item.recut.row")}
                onPress={() => (recutReplacesImproved(item.cutout_path) ? setStep("recut") : void recut())}
                disabled={recutting}
              />
            ) : null}
            <ListRow
              label={t("item.variant.row")}
              onPress={() => {
                close();
                setVariantKey((n) => n + 1);
                setVariantOpen(true);
              }}
            />
            <ListRow label={t("item.edit.remove")} onPress={() => setStep("remove")} />
          </View>
        )}
      </Sheet>
      {variantKey > 0 ? (
        <VariantSheet
          key={variantKey}
          item={item}
          open={variantOpen}
          onClose={() => setVariantOpen(false)}
          onSaved={() => {
            setVariantOpen(false);
            edits.reload?.();
          }}
        />
      ) : null}
      {composing ? (
        <RedrawComposer
          key={opening}
          sheet={{ open: composerOpen, title: t("intake.enhance") }}
          tags={draftTags}
          name={item.name}
          brand={item.brand ?? ""}
          itemId={item.id}
          onTagsChange={(patch) => setDraftTags((cur) => normalizeTags({ ...cur, ...patch }))}
          colorHex={(c) => colorHexFor(item, c)}
          onSubmit={(spec) => void enhance(spec)}
          onCancel={() => {
            // Closing the composer's sheet takes its failure line with it.
            setDrawError(null);
            setComposerOpen(false);
          }}
          busy={drawing}
          error={drawError}
        />
      ) : null}
    </>
  );
}
