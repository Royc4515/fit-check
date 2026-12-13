import { ENHANCE_PRICE_USD } from "../_shared/ai/gemini.ts";
import { sniffImageType } from "../_shared/media.ts";
import { createVariant, DuplicateInput, type VariantDeps } from "../_shared/variant.ts";
import { liveVariantDeps } from "../_shared/variantLive.ts";
import type { ToolContent, ToolContext, ToolResult } from "./tools.ts";

const fail = (message: string): ToolResult => ({ content: [{ type: "text", text: message }], isError: true });

const b64 = (bytes: Uint8Array) => {
  let s = "";
  // don't touch / chunked: String.fromCharCode(...bytes) on a large PNG overflows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/**
 * item_duplicate: the same garment in another colour, without a photo. The picture is a free recolour by default;
 * "ai" is the paid redraw and is refused, before anything is saved, at the Google cap or the user's allowance.
 * Returns the new item, the picture mode actually used, the recolour quality with a hint when it is poor, and the
 * picture itself so Claude can show it.
 * @param deps injectable for tests; live dependencies for the caller's user otherwise.
 */
export async function itemDuplicate(args: unknown, ctx: ToolContext, deps: VariantDeps = liveVariantDeps(ctx.db, ctx.userId)): Promise<ToolResult> {
  const parsed = DuplicateInput.safeParse(args);
  if (!parsed.success) return fail(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  const created = await createVariant(deps, parsed.data);
  if (!created.ok) return fail(created.message);

  const { image } = created;
  const notes: string[] = [];
  if (created.source_archived) notes.push("The source garment is archived (removed from the wardrobe); the variant was added as active anyway.");
  if (image.note) notes.push(image.note);
  if (image.recolor_quality === "poor") {
    notes.push(
      `The free recolour is rough (${image.reasons.join("; ")}). An AI redraw (image "ai", about $${ENHANCE_PRICE_USD}) would look right: ` +
        `offer it to Roy and do not call it without his yes. With his yes, item_archive this variant (${created.id}) first, then ` +
        'call item_duplicate again with image "ai", so the wardrobe does not keep two copies.',
    );
  }
  const content: ToolContent[] = [
    {
      type: "text",
      text: JSON.stringify(
        {
          created: created.name,
          id: created.id,
          variant_of: parsed.data.source_id,
          color: created.tags.color_name,
          color_hex: created.tags.color_hex,
          type: created.tags.subcategory,
          image_mode: image.mode,
          recolor_quality: image.recolor_quality,
          image_url: image.thumb_path || image.image_path ? deps.store.publicUrl((image.thumb_path ?? image.image_path)!) : null,
          notes,
        },
        null,
        2,
      ),
    },
  ];
  const shown = image.thumb_path ?? image.image_path;
  if (shown) {
    const bytes = await deps.store.read(shown);
    if (bytes && bytes.length < 3_000_000) content.push({ type: "image", data: b64(bytes), mimeType: sniffImageType(bytes, "image/png") });
  }
  return { content };
}
