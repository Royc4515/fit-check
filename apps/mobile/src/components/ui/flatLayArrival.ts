/** What an outfit's arrival needs to know about one garment. */
type ArrivingPiece = { item: { id: string; cutout_path: string | null } };

/**
 * `key` names the set of garments; `pending` is true while one of their photos is still on its way; `started` is true
 * once something of the set is there to show (a drawing, or a photo that has loaded or failed).
 */
export type Arrival = { key: string; pending: boolean; started: boolean };

/**
 * Whether an outfit can be shown as one picture yet. A garment with no photo is a drawing and is there at once; a
 * garment with a photo counts once its id is in `settled` (loaded or failed). The key changes whenever the set of
 * garments does, in any slot, so a wait is measured from the moment that set arrived.
 *
 * `started` is what the wait's cap counts from. On the web a photo outside the viewport is not requested at all
 * (`loading="lazy"`), so a tile far down a grid would use its whole cap up before anyone scrolled to it and then
 * assemble garment by garment after all (independent check, 2026-12-06). Until something has settled there is
 * nothing a cap could show anyway.
 */
export function arrivalOf(
  pieces: readonly ArrivingPiece[],
  settled: ReadonlySet<string>,
): Arrival {
  return {
    key: pieces.map((p) => p.item.id).join(","),
    pending: pieces.some(
      (p) => p.item.cutout_path !== null && !settled.has(p.item.id),
    ),
    started: pieces.some(
      (p) => p.item.cutout_path === null || settled.has(p.item.id),
    ),
  };
}
