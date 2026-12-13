import { useRef, useState } from "react";
import { selectionHaptic } from "../../components/ui";
import { canUseCamera, openPhotoSettings, pickPhotos } from "./pickPhotos";
import type { PhotoIssue, PhotoSource, PickedAsset } from "./photoRules";

type OnPhotos = (assets: PickedAsset[], source: PhotoSource) => void;
type Request = { source: PhotoSource; limit: number; onPhotos: OnPhotos };

/**
 * One place on a screen that takes photos. `camera` feeds `PhotoSourceButtons`, whose `onPick` calls
 * `pick(source, limit, onPhotos)` (from the press handler, never during render); `issueProps` feed `PhotoIssueLine`, which says why the camera gave nothing (refused: with the settings;
 * failed: with a retry). `onPhotos` runs only with at least one photo. A cancel changes nothing.
 * `onIssue`: the issue goes there instead of `issueProps`, for a screen that shows it elsewhere (the item screen,
 * where the sheet with the buttons has closed by then).
 */
export function usePhotoPicker(options: { onIssue?: (issue: PhotoIssue, retry: () => void) => void } = {}) {
  // Read once: whether a device is touch-first does not change while a screen is open.
  const [camera] = useState(canUseCamera);
  const [issue, setIssue] = useState<PhotoIssue | null>(null);
  // A ref, not state: the retry on the issue line is a closure from an earlier render.
  const last = useRef<Request | null>(null);
  const { onIssue } = options;

  const run = async (request: Request) => {
    last.current = request;
    const result = await pickPhotos({ source: request.source, limit: request.limit });
    if (result.kind === "photos") {
      setIssue(null);
      if (request.source === "camera") selectionHaptic();
      request.onPhotos(result.assets, request.source);
    } else if (result.kind !== "cancelled") {
      if (onIssue) onIssue(result.kind, retry);
      else setIssue(result.kind);
    }
  };

  function retry() {
    if (last.current) void run(last.current);
  }

  return {
    camera,
    /** Opens the camera or the library for up to `limit` photos; `onPhotos` gets them. */
    pick: (source: PhotoSource, limit: number, onPhotos: OnPhotos) => void run({ source, limit, onPhotos }),
    /** Props for `PhotoIssueLine`. */
    issueProps: { issue, onRetry: retry, onOpenSettings: openPhotoSettings, onDismiss: () => setIssue(null) },
  };
}
