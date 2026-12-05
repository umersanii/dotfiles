#!/usr/bin/env python3
"""Build the glyph atlas + shape vectors for the ASCII wallpaper shader.

Shape-vector technique (Alex Harri, "ASCII characters are not pixels"):
each glyph is described by how much ink falls inside 6 sampling circles
(2 columns x 3 staggered rows). The shader samples the wallpaper with the
same circles per cell and picks the glyph with the nearest vector, so
characters follow edges and contours instead of only matching brightness.

Outputs (in assets/images/):
  ascii-atlas.png    all printable ASCII glyphs in one row, white on black
  ascii-vectors.png  95x2 RGB: row 0 = circles 0-2, row 1 = circles 3-5
Circle layout must match CIRCLES in shaders/ascii-cells.frag.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/TTF/JetBrainsMonoNerdFontMono-Medium.ttf"
CHARS = "".join(chr(c) for c in range(32, 127))  # 95 printable ASCII
CELL_W, CELL_H = 48, 86      # ~ the 8x14.4 cell aspect used by the shader
RADIUS = 0.28                # circle radius, as a fraction of cell width
# (x, y) circle centres in cell-normalized coordinates; left column higher
CIRCLES = [(0.30, 0.18), (0.70, 0.26), (0.30, 0.46), (0.70, 0.54), (0.30, 0.74), (0.70, 0.82)]


def render(ch, font):
    img = Image.new("L", (CELL_W, CELL_H), 0)
    d = ImageDraw.Draw(img)
    # Place on a common baseline so glyphs keep their natural vertical position
    asc, desc = font.getmetrics()
    d.text((CELL_W / 2, (CELL_H - (asc + desc)) / 2), ch, fill=255, font=font, anchor="ma")
    return img


def shape_vector(tile):
    a = np.asarray(tile, dtype=np.float32) / 255
    ys, xs = np.mgrid[0:CELL_H, 0:CELL_W]
    r = RADIUS * CELL_W
    return [a[(xs + 0.5 - cx * CELL_W) ** 2 + (ys + 0.5 - cy * CELL_H) ** 2 <= r * r].mean() for cx, cy in CIRCLES]


def main(outdir):
    outdir = Path(outdir)
    font = ImageFont.truetype(FONT, 58)
    tiles = [render(c, font) for c in CHARS]
    vecs = np.array([shape_vector(t) for t in tiles])
    vecs /= vecs.max(axis=0, keepdims=True)  # normalize each circle across the glyph set

    atlas = Image.new("L", (CELL_W * len(CHARS), CELL_H), 0)
    for i, t in enumerate(tiles):
        atlas.paste(t, (i * CELL_W, 0))
    atlas.convert("RGB").save(outdir / "ascii-atlas.png")

    v8 = np.clip(np.round(vecs * 255), 0, 255).astype(np.uint8)
    tex = np.stack([v8[:, 0:3], v8[:, 3:6]])  # (2, 95, 3)
    Image.fromarray(tex, "RGB").save(outdir / "ascii-vectors.png")
    print(f"{len(CHARS)} glyphs -> {outdir}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "assets/images")
