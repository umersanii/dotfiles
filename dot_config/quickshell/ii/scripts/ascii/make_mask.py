#!/usr/bin/env python3
"""Subject mask for the ASCII wallpaper, without an ML model.

Rough hand-traced outlines say where the subjects are; inside them (plus a
margin), pixels that are dark and darker than their surroundings refine the
edge. Output is a soft greyscale mask (white = subject).

Usage: make_mask.py <image> <out.png> <polygons.json> [preview.png]
polygons.json: {"width": W, "polygons": [[[x, y], ...], ...]} with points
in a W-pixel-wide copy of the image (scaled to the real size here).
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi


def main(src, out, polys_path, preview=None):
    img = Image.open(src).convert("L")
    W, H = img.size
    spec = json.load(open(polys_path))
    s = W / spec["width"]

    rough = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(rough)
    for poly in spec["polygons"]:
        d.polygon([(x * s, y * s) for x, y in poly], fill=255)
    rough = np.asarray(rough) > 0
    near = ndi.binary_dilation(rough, iterations=int(5 * s))
    core = ndi.binary_erosion(rough, iterations=int(4 * s))

    L = np.asarray(img, dtype=np.float32) / 255
    bg = ndi.gaussian_filter(L, 45)
    dark = (bg - L > 0.04) & (L < 0.28)

    m = (dark & near) | core
    m = ndi.binary_opening(m, iterations=2)
    m = ndi.binary_closing(m, iterations=3)
    m = ndi.binary_fill_holes(m)
    soft = ndi.gaussian_filter(m.astype(np.float32), 2.5)
    Image.fromarray((soft * 255).astype(np.uint8)).save(out)

    if preview:
        rgb = np.stack([L, L, L], -1) * 0.6
        rgb[..., 0] = np.maximum(rgb[..., 0], soft * 0.9)
        Image.fromarray((rgb * 255).astype(np.uint8)).resize((900, int(900 * H / W))).save(preview)


if __name__ == "__main__":
    main(*sys.argv[1:5])
