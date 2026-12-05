#!/usr/bin/env python3
"""Build the glyph atlas for the ASCII wallpaper shader.

One row of glyphs, white on black, ordered from least to most ink so the
shader can map brightness -> glyph index directly. Rendered large; the
shader samples it with mipmaps so it stays crisp at any cell size.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/TTF/JetBrainsMonoNerdFontMono-Medium.ttf"
CANDIDATES = " .'`,:;-_~\"^!i|l/\\()[]{}?+=<>*rcvunxzjtfLJCYUXZO0QqpdbkhaoemwMW#&%8B@$"
GLYPHS = 24          # how many brightness steps the shader gets
CELL_W, CELL_H = 48, 86  # ~ the 8x14.4 cell aspect used by the shader


def render(ch, font):
    img = Image.new("L", (CELL_W, CELL_H), 0)
    d = ImageDraw.Draw(img)
    l, t, r, b = d.textbbox((0, 0), ch, font=font)
    d.text(((CELL_W - (r - l)) / 2 - l, (CELL_H - (b - t)) / 2 - t), ch, fill=255, font=font)
    return img


def main(out):
    font = ImageFont.truetype(FONT, 58)
    tiles = {c: render(c, font) for c in CANDIDATES}
    ink = {c: np.asarray(tiles[c], dtype=np.float32).mean() for c in CANDIDATES}
    ranked = sorted(CANDIDATES, key=lambda c: ink[c])
    # Pick glyphs at evenly spaced ink levels so each brightness step is visible
    levels = np.linspace(0, ink[ranked[-1]], GLYPHS)
    chosen = []
    for lv in levels:
        c = min((c for c in ranked if c not in chosen), key=lambda c: abs(ink[c] - lv))
        chosen.append(c)
    chosen.sort(key=lambda c: ink[c])
    atlas = Image.new("L", (CELL_W * GLYPHS, CELL_H), 0)
    for i, c in enumerate(chosen):
        atlas.paste(tiles[c], (i * CELL_W, 0))
    atlas.convert("RGB").save(out)
    print("".join(chosen))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2] / "assets/images/ascii-atlas.png"))
