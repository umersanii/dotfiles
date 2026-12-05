#!/usr/bin/env python3
"""Build the glyph atlas for the ASCII wallpaper shader.

One row of glyphs from RAMP, white on black, least to most ink, so the
shader maps brightness -> glyph index directly. Rendered large; the shader
samples it with mipmaps so it stays crisp at any cell size.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/TTF/JetBrainsMonoNerdFontMono-Medium.ttf"
RAMP = " .:-=+*#%@"           # must match GLYPHS in shaders/ascii.frag
CELL_W, CELL_H = 48, 86        # ~ the 8x14.4 cell aspect used by the shader


def main(out):
    font = ImageFont.truetype(FONT, 58)
    atlas = Image.new("L", (CELL_W * len(RAMP), CELL_H), 0)
    d = ImageDraw.Draw(atlas)
    for i, ch in enumerate(RAMP):
        l, t, r, b = d.textbbox((0, 0), ch, font=font)
        d.text((i * CELL_W + (CELL_W - (r - l)) / 2 - l, (CELL_H - (b - t)) / 2 - t), ch, fill=255, font=font)
    atlas.convert("RGB").save(out)
    print(f"{len(RAMP)} glyphs -> {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2] / "assets/images/ascii-atlas.png"))
