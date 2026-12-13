"""
Split the sign-in cover (apps/mobile/assets/cover/sign-in-cover.webp) into the garment layers LayeredCover stacks.

Run once, by hand, when the cover changes:
    python3 -m venv /tmp/v && /tmp/v/bin/pip install opencv-python-headless scipy numpy
    /tmp/v/bin/python -I scripts/split-cover.py apps/mobile/assets/cover/sign-in-cover.webp apps/mobile/assets/cover/layers
It prints each layer's box in the cover's frame; copy them into COVER_LAYERS (apps/mobile/src/components/brand/
coverLayers.ts). A test there checks the boxes against the files' sizes.

Why local and not an image model: the cover is already cut out, so alpha alone separates the trousers and the shoes,
and colour separates the white shirt from the burgundy knit under it. It costs nothing (money rule, CLAUDE.md). The one
thing it cannot do is see the knit the shirt hides: that strip is filled with the knit's own colour and grain, BAND px
wide, so the shirt may move only a little against the sweater (SEAM_LIMIT in coverLayers.ts). An image model that
returns layers (Nano Banana 3, about 0.03 USD a layer) would give a whole sweater; swapping its files in needs only
new boxes.
"""
import json
import sys

import cv2
import numpy as np
from scipy import ndimage as ndi

# How far the filled knit reaches under the shirt, in source px. SEAM_LIMIT in coverLayers.ts must stay below it.
BAND = 24


def main(src: str, outdir: str) -> None:
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    if im is None or im.ndim != 3 or im.shape[2] != 4:
        sys.exit(f"{src}: expected an image with an alpha channel")
    h, w = im.shape[:2]
    a, bgr = im[:, :, 3], im[:, :, :3]

    fg = a > 8
    lab, n = ndi.label(fg)
    if n < 4:
        sys.exit(f"expected four garment shapes (sweater with shirt, trousers, two shoes), found {n}")
    sizes = ndi.sum(fg, lab, range(1, n + 1))
    order = np.argsort(-sizes) + 1
    top, chinos = lab == order[0], lab == order[1]
    shoes = (lab == order[2]) | (lab == order[3])

    lab_px = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.int32)
    lightness, red = lab_px[:, :, 0], lab_px[:, :, 1]
    # The knit: everything in the top shape that is not light and near neutral; the largest piece, holes filled.
    knit = ndi.binary_opening(top & ~((lightness > 110) & (red < 145)), iterations=2)
    kl, _ = ndi.label(knit)
    sweater = ndi.binary_fill_holes(kl == largest(knit, kl)) & top
    # The shirt is its own body plus its soft rim against the background; specks the opening shaved off the knit
    # go back to the knit. Taking 3px of the knit's border too drew a dark line round a shifted shirt.
    rest = ndi.binary_opening(top & ~sweater, iterations=2)
    rl, _ = ndi.label(rest)
    body = rl == largest(rest, rl)
    shirt = top & ~sweater & (body | (ndi.binary_dilation(body, iterations=3) & (a < 250)))
    sweater = top & ~shirt

    # The knit hidden under the shirt that a small shift can reveal, kept inside the sweater's convex hull so it
    # never sticks out past the shoulder or the hem.
    hull = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(hull, cv2.convexHull(cv2.findNonZero(sweater.astype(np.uint8))), 1)
    band = ndi.binary_opening(ndi.binary_dilation(sweater, iterations=BAND) & shirt & hull.astype(bool), iterations=2)
    # Its colour comes from 8px inside the knit (the edge carries the shirt's shadow), with the knit's grain on top.
    inner = ndi.binary_erosion(sweater, iterations=8)
    _, (iy, ix) = ndi.distance_transform_edt(~inner, return_indices=True)
    rng = np.random.default_rng(7)
    grain = rng.normal(0, 1, (h, w, 1)).astype(np.float32) * (bgr[inner].astype(np.float32).std(axis=0) * 0.35)
    filled = np.clip(bgr[iy, ix].astype(np.float32) + grain, 0, 255).astype(np.uint8)

    sweater_img = layer(sweater, bgr, a)
    soft = cv2.GaussianBlur((band | sweater).astype(np.float32), (0, 0), 1.2)
    sweater_img[band, :3] = filled[band]
    sweater_img[band, 3] = np.clip(soft[band] * 255, 0, 255).astype(np.uint8)

    # Where shirt and knit meet, each pixel is part of both. The shirt takes the share its lightness says, in its
    # own nearby colour, and the knit under it is the fill: stacked, the two give the original pixel back.
    seam = sweater & ndi.binary_dilation(shirt, iterations=3)
    _, (sy, sx) = ndi.distance_transform_edt(~ndi.binary_erosion(shirt, iterations=4), return_indices=True)
    shirt_col = bgr[sy, sx]
    l_shirt = cv2.cvtColor(shirt_col, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
    l_knit = cv2.cvtColor(filled, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
    mix = np.clip((lightness.astype(np.float32) - l_knit) / np.maximum(l_shirt - l_knit, 1), 0, 1)
    shirt_img = layer(shirt, bgr, a)
    shirt_img[seam, :3] = shirt_col[seam]
    shirt_img[seam, 3] = (mix[seam] * 255).astype(np.uint8)
    sweater_img[seam, :3] = filled[seam]

    layers = {"sweater": sweater_img, "shirt": shirt_img, "chinos": layer(chinos, bgr, a), "loafers": layer(shoes, bgr, a)}
    boxes = {}
    for name, img in layers.items():
        ys, xs = np.where(img[:, :, 3] > 0)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        cv2.imwrite(f"{outdir}/{name}.webp", img[y0:y1, x0:x1], [cv2.IMWRITE_WEBP_QUALITY, 90])
        boxes[name] = {"x": int(x0), "y": int(y0), "w": int(x1 - x0), "h": int(y1 - y0)}

    # Stacked back to front, the layers must give the old cover back: at rest nothing on the screen changes.
    comp = np.zeros((h, w, 3), np.float32)
    for name in ["sweater", "shirt", "chinos", "loafers"]:
        img = layers[name].astype(np.float32)
        al = img[:, :, 3:4] / 255
        comp = img[:, :, :3] * al + comp * (1 - al)
    diff = float(np.abs(comp - bgr.astype(np.float32))[fg].mean())
    print(json.dumps({"frame": {"width": w, "height": h}, "boxes": boxes}, indent=2))
    print(f"mean difference from the original on the garments: {diff:.2f} of 255")
    if diff > 2:
        sys.exit("the stacked layers no longer match the cover")


def largest(mask: np.ndarray, labels: np.ndarray) -> int:
    sizes = ndi.sum(mask, labels, range(1, labels.max() + 1))
    return int(np.argmax(sizes)) + 1


def layer(mask: np.ndarray, bgr: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    out = np.zeros((*mask.shape, 4), np.uint8)
    out[:, :, :3] = bgr
    out[:, :, 3] = np.where(mask, alpha, 0)
    return out


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: split-cover.py <cover.webp> <out dir>")
    main(sys.argv[1], sys.argv[2])
