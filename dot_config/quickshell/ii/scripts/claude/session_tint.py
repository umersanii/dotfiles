"""The text colour that matches a session's statusline.

The statusline (~/.local/bin/ccstatusline-wrapper.sh) gives each /rename'd session, else
each project folder, its own hue and remembers it. This only looks that hue up: it never
hands one out, so a session with no statusline yet gets "" and stays white.
"""
import colorsys
import json
import sys
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

sys.dont_write_bytecode = True

# White text with a hint of the hue: the state dot must stay the strongest colour in a row.
LIGHTNESS, SATURATION = 0.86, 0.32

try:
    _loader = SourceFileLoader("cc_tint_config", str(Path.home() / ".local/bin/cc-tint-config.py"))
    _gen = module_from_spec(spec_from_loader("cc_tint_config", _loader))
    _loader.exec_module(_gen)
    _slots = json.loads(Path(_gen.CACHE, "assignments.json").read_text())
except Exception:
    _gen, _slots = None, {}


def tint(name, folder):
    """`name` is the title the user gave with /rename, or "" if they never did."""
    # Same key as the wrapper, which cuts the name at its first quote.
    raw = json.dumps(name, ensure_ascii=False)[1:-1].split('"')[0] if name else ""
    slot = _slots.get(f"name:{raw}" if raw else f"dir:{folder}")
    if slot is None:
        return ""
    hue = _gen.SPREAD[slot % _gen.HUES] / _gen.HUES
    return "#%02x%02x%02x" % tuple(round(c * 255) for c in colorsys.hls_to_rgb(hue, LIGHTNESS, SATURATION))
