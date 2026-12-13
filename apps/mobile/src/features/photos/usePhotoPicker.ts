import { useRef, useState } from "react";
import { selectionHaptic } from "../../components/ui";
import { canUseCamera, holdForPick, openPhotoSettings, pickPhotos } from "./pickPhotos";
import type { PhotoIssue, PhotoSource, PickedAsset } from "./photoRules";

/** What a screen does with the photos. A returned promise keeps automatic updates held until it settles. */
type OnPhotos = (assets: PickedAsset[], source: PhotoSource) => void | Promise<unknown>;
type Request = { source: PhotoSource; limit: number; onPhotos: OnPhotos };
/** Why the last pick gave nothing, and from which source (a failed gallery is not "the camera did not open"). */
type Issue = { kind: PhotoIssue; source: PhotoSource };

/**
 * One place on a screen that takes photos. `camera` feeds `PhotoSourceButtons`, whose `onPick` calls
 * `pick(source, limit, onPhotos)` from the press handler, never during render; `issueProps` feed `PhotoIssueLine`,
 * which says why the pick gave nothing (camera refused: with the settings; failed: with a retry).
 * `onPhotos` runs only with at least one photo. A cancel changes nothing, and clears an earlier issue line.
 * `onIssue`: the issue goes there instead of `issueProps`, for a screen that shows it elsewhere (the item screen,
 * where the sheet with the buttons has closed by then).
 * Automatic web updates are held from opening the picker until `onPhotos` has settled (#102), once, here.
 */
export function usePhotoPicker(options: { onIssue?: (issue: PhotoIssue, source: PhotoSource, retry: () => void) => void } = {}) {
  // Read once: whether a device is touch-first does not change while a screen is open.
  const [camera] = useState(canUseCamera);
  const [issue, setIssue] = useState<Issue | null>(null);
  // A ref, not state: the retry on the issue line is a closure from an earlier render.
  const last = useRef<Request | null>(null);
  const { onIssue } = options;

  const run = async (request: Request) => {
    last.current = request;
    // don't touch / held until onPhotos settles, not until the picker closes: the item screen uploads the new photo
    // in onPhotos, and a reload in between lost it (review of #103).
    const release = holdForPick();
    try {
      const result = await pickPhotos({ source: request.source, limit: request.limit });
      if (result.kind === "photos") {
        setIssue(null);
        if (request.source === "camera") selectionHaptic();
        await request.onPhotos(result.assets, request.source);
      } else if (result.kind === "cancelled") {
        setIssue(null);
      } else if (onIssue) {
        onIssue(result.kind, request.source, retry);
      } else {
        setIssue({ kind: result.kind, source: request.source });
      }
    } catch (error) {
      // onPhotos is the screen's code; its failures are its own to show, but must not leave the hold behind.
      console.error("Using picked photos failed", error);
    } finally {
      release();
    }
  };

  function retry() {
    if (last.current) void run(last.current);
  }

  return {
    camera,
    /** Opens the camera or the library for up to `limit` photos; `onPhotos` gets them. Settles when all is done. */
    pick: (source: PhotoSource, limit: number, onPhotos: OnPhotos) => run({ source, limit, onPhotos }),
    /** Props for `PhotoIssueLine`. */
    issueProps: { issue: issue?.kind ?? null, source: issue?.source, onRetry: retry, onOpenSettings: openPhotoSettings, onDismiss: () => setIssue(null) },
  };
}
