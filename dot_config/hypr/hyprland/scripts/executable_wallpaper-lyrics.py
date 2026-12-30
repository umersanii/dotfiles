#!/usr/bin/env python3
"""
wallpaper-lyrics: timed lyrics for the ASCII wallpaper, drawn as big letters made of characters.
Used by quickshell (services/WallpaperWind.qml) while music plays.

  wallpaper-lyrics.py PLAYER        follow a player (a name playerctl knows)
  wallpaper-lyrics.py --text "..."  show one line, for a preview
  wallpaper-lyrics.py --alphabet    shape the common letters ahead, so the first song starts at once
  wallpaper-lyrics.py --atlas FILE  write the characters the letters are made of, for the shader

Prints one JSON object per line:
  {"state": "searching" | "none"}
  {"state": "found", "sheet": FILE, "tiles": [ACROSS, DOWN]}
  {"line": N}     tile N of the sheet starts now; -1 = nothing to show
  {"sung": [A, B]}  the word from A to B (0..1 in reading order) is sung now

Songs played in Metrolist use the lyrics it has saved, if they are timed; its database is only read.
It saves them when its lyrics view is opened. Times of the same song at another speed are stretched. Everything else comes from lrclib.net: title and
artist of the song are sent there. Songs and letters are kept in ~/.cache/ascii-lyrics.
"""
import collections, hashlib, json, os, re, sqlite3, subprocess, sys, tempfile, threading, time, unicodedata
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "ascii-lyrics"
METROLIST = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")) / "metrolist/metrolist.db"
LOOKS = 1                    # raise when letters are shaped differently: old ones are then made anew
COLS, ROWS = 240, 34         # part of the wallpaper's grid that holds words: the sky
ACROSS = 2                   # tiles side by side in a sheet
W, H = 16, 24                # working pixels per character
SOON = 0.10                  # seconds a word lights up early, for the way to the screen
LEAD = 0.35                  # seconds a line starts early, so it stands when it is sung

EDGE = "/\\|_-=.~,:;'\"`()[]<>LJTY7VvoxiljrdbqpPFdg^+*"
DENSE = "8#%X0"
CHARS = "".join(dict.fromkeys(EDGE + "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&?!"))
INDEX = {c: i for i, c in enumerate(CHARS)}
# Heights in rows: capitals, small letters, below the line; columns between letters and words
SIZES = [(11, 8, 3, 3, 4), (9, 7, 3, 2, 4), (7, 5, 2, 2, 3), (6, 4, 2, 1, 3)]
JOINED = re.compile("[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u3040-\u9fff\uac00-\ud7af\ufb50-\ufdff\ufe70-\ufeff]")


def say(**what):
    print(json.dumps(what), flush=True)


def font_file(pattern):
    return subprocess.run(["fc-match", "-f", "%{file}", pattern], capture_output=True, text=True).stdout


def blur(a, sy, sx=None):
    for axis, s in ((0, sy), (1, sx or sy)):
        n = int(4 * s + .5)
        k = np.exp(-.5 * (np.arange(-n, n + 1) / s) ** 2)
        a = np.apply_along_axis(np.convolve, axis, a, k / k.sum(), "same") if min(a.shape) > 2 * n else \
            np.apply_along_axis(lambda v: np.convolve(np.pad(v, n), k / k.sum(), "valid"), axis, a)
    return a


def character(c, w=W, h=H):
    s = 4
    f = ImageFont.truetype(font_file("Liberation Mono:bold"), int(w * s / .6))
    im = Image.new("L", (w * s, h * s))
    up, down = f.getmetrics()
    ImageDraw.Draw(im).text(((w * s - f.getlength(c)) / 2, (h * s - up - down) / 2), c, font=f, fill=255)
    return np.asarray(im.resize((w, h), Image.BOX), float) / 255


def write_atlas(name):
    im = Image.new("L", (32 * len(CHARS), 48))
    for i, c in enumerate(CHARS):
        im.paste(Image.fromarray((np.clip(character(c, 32, 48) * 1.1, 0, 1) * 255).astype("uint8")), (32 * i, 0))
    im.save(name)


class Shapes:
    """Picks, for every cell of a drawing, the character that looks most like it."""

    def __init__(self):
        soft = lambda g: blur(np.pad(g, 6), 2.0)[6:-6, 6:-6].ravel()
        self.soft, self.chars = soft, "".join(dict.fromkeys(EDGE + DENSE))
        self.g = np.array([soft(character(c)) for c in self.chars])
        self.top = self.g.max()

    def ink(self, cover, fill):
        """Rows of text; `fill` stands in cells that are full, None = a mix of dense characters."""
        rows, cols = cover.shape[0] // H, cover.shape[1] // W
        cells = cover.reshape(rows, H, cols, W).transpose(0, 2, 1, 3)
        mean, out = cells.mean((2, 3)), []
        for r in range(rows):
            line = ""
            for c in range(cols):
                if mean[r, c] < .24:
                    line += " "
                elif mean[r, c] > .72:
                    line += fill or DENSE[(r * 7 + c * 3 + r * c) % len(DENSE)]
                else:
                    want = self.soft(cells[r, c]) * self.top * .95
                    line += self.chars[int(((self.g - want) ** 2).sum(1).argmin())]
            out.append(line)
        return out


class Face:
    """Letters of one size. Each is stretched and nudged a little until its strokes fill whole cells."""
    shapes = None

    def __init__(self, size):
        self.size = size
        self.rows, self.small, self.below, self.gap, self.space = SIZES[size]
        self.above = max(3, int(np.ceil(self.rows * .35)))  # rows over the capitals, for accents
        self.file = CACHE / f"letters-{LOOKS}-{size}.json"
        try:
            self.known = json.loads(self.file.read_text())
        except (OSError, ValueError):
            self.known = {}
        self.font, self.new = None, False

    def save(self):
        if self.new:
            CACHE.mkdir(parents=True, exist_ok=True)
            part = self.file.with_suffix(f".{os.getpid()}")
            part.write_text(json.dumps(self.known, ensure_ascii=False))
            part.replace(self.file)
            self.new = False

    def letter(self, c):
        if c not in self.known:
            self.known[c] = self.shape(c)
            self.new = True
        return self.known[c]

    def mark(self, c):
        big, base, wide = self.rows > 8, self.above + self.rows, 3 if self.rows > 8 else 2
        m = [[" "] * (wide + (0 if c in "',.’‘`" else 2 if c == "-" else 4)) for _ in range(base + self.below)]
        if c in "-–—":
            rows = [base - 1 - self.small // 2]
        elif c in ",.":
            rows = [base - 2, base - 1] if big else [base - 1]
        else:
            rows = [self.above, self.above + 1] if self.rows > 6 else [self.above]
        for r in rows:
            m[r] = ["8"] * len(m[r])
        if c == ",":
            m[base][:-1] = ["8"] * (len(m[base]) - 1)
        return ["".join(r) for r in m]

    def shape(self, c):
        if c in "-–—'’‘`,.":
            return self.mark(c)
        if not self.font:
            self.font = ImageFont.truetype(font_file("Google Sans Flex:bold"), 400)
            try:
                self.font.set_variation_by_axes([{"Weight": 640}.get(a["name"].decode() if isinstance(a["name"], bytes) else a["name"], a["default"])
                                                 for a in self.font.get_variation_axes()])
            except OSError:
                pass  # another font took its place, with a fixed weight
            box = lambda x: self.font.getbbox(x, anchor="ls")
            self.cap, self.xh, self.deep = -box("H")[1], -box("x")[1], box("p")[3]
            # round letters reach a little over the lines
            self.under, self.over, self.top = max(0, box("o")[3]), max(0, -box("o")[1] - self.xh), max(0, -box("O")[1] - self.cap)
        if Face.shapes is None:
            Face.shapes = Shapes()
        im = Image.new("L", (1100, 1400))
        ImageDraw.Draw(im).text((300, 800), c, font=self.font, fill=255, anchor="ls")
        a = np.asarray(im, float) / 255
        xs = np.nonzero(a.max(0) > .5)[0]
        if not len(xs):
            return []
        a = a[:, xs[0]:xs[-1] + 1]
        # Baseline, small letters and capitals land on whole rows
        r, n = self.rows, (self.above + self.rows + self.below) * H
        y = (np.arange(n) + .5) / H - self.above
        src = np.interp(y, [-self.above, 0, r - self.small, r, r + self.below],
                        [-self.cap - self.top - self.above * self.cap / r, -self.cap - self.top, -self.xh - self.over, self.under, self.deep]) + 800
        a = a[np.clip(src.astype(int), 0, 1399)]
        if c in "ij" and r - self.small > 1:  # the dot: whole rows, one free row under it
            free = (self.above + r - self.small - 1) * H
            stem = a[free + (3 if c == "i" else 2) * H] > .5
            a = a.copy()
            a[:free + H] = 0
            a[self.above * H:free] = stem
        width = a.shape[1] * r * H / self.cap
        flat = a.reshape(n // H, H, -1).mean(1)
        fit = lambda z, w: np.asarray(Image.fromarray(z.astype("float32")).resize((w, z.shape[0]), Image.BOX), float)
        best = None
        for w in range(max(W // 2, int(width * .86)), int(width * 1.16) + 2, 2):
            z = fit(flat, w)
            for off in range(0, W, 2):
                cells = -(-(w + off) // W)
                b = np.zeros((n // H, cells * W))
                b[:, off:off + w] = z
                m = b.reshape(n // H, cells, W).mean(2)
                cost = (m * (1 - m)).sum() / max(m.sum(), 1) + .5 * abs(np.log(w / width)) + .004 * (cells * W - w) / W
                if best is None or cost < best[0]:
                    best = (cost, w, off, cells)
        _, w, off, cells = best
        b = np.zeros((n, cells * W))
        b[:, off:off + w] = np.clip(fit(a, w), 0, 1)
        plain = unicodedata.normalize("NFD", c)[0].upper()
        return Face.shapes.ink(b, plain if plain in INDEX and (plain.isalnum() or plain in "?!&") else "8")

    def line(self, text):
        out = [""] * (self.above + self.rows + self.below)
        for c in text:
            if c == " ":
                out = [r + " " * (self.space - self.gap) for r in out]
            else:
                part = self.letter(c)
                if not part:
                    continue
                out = [r + p for r, p in zip(out, part)]
            out = [r + " " * self.gap for r in out]
        return [r[:-self.gap] for r in out]


class Whole:
    """Scripts whose letters join or stack, such as Urdu: Pango draws the line, all of it at once."""
    above = below = gap = 0
    space = 1

    def __init__(self, rows):
        self.rows, self.known = rows, {}

    def save(self):
        pass

    def line(self, text):
        if text not in self.known:
            if Face.shapes is None:
                Face.shapes = Shapes()
            with tempfile.NamedTemporaryFile(suffix=".png") as f:
                subprocess.run(["pango-view", "-q", "--no-display", "--font=Noto Kufi Arabic,Sans Bold 160", "--foreground=black",
                                "--background=white", "--margin=20", "-o", f.name, "-t", text], check=True, timeout=10)
                im = Image.open(f.name).convert("L").point(lambda x: 255 - x)
            im = im.crop(im.getbbox())
            k = self.rows * H / im.height
            a = np.asarray(im.resize((max(1, int(im.width * k)), self.rows * H), Image.LANCZOS), float) / 255
            b = np.zeros((self.rows * H, -(-a.shape[1] // W) * W))
            b[:, :a.shape[1]] = a
            self.known[text] = Face.shapes.ink(b, None)
        return self.known[text]


FACES = {}


def face(kind, size):
    if (kind, size) not in FACES:
        FACES[kind, size] = kind(size)
    return FACES[kind, size]


def splits(words, n):
    if n == 1:
        yield [" ".join(words)]
    else:
        for i in range(1, len(words) - n + 2):
            for rest in splits(words[i:], n - 1):
                yield [" ".join(words[:i])] + rest


def layout(text, room=228):
    """The largest size that fits, with the words spread evenly over the lines."""
    joined = JOINED.search(text)
    options = [(Whole, 15, 1), (Whole, 12, 1), (Whole, 11, 2), (Whole, 7, 3)] if joined else \
        [(Face, 0, 1), (Face, 1, 1), (Face, 1, 2), (Face, 2, 1), (Face, 2, 2), (Face, 3, 1), (Face, 3, 2), (Face, 3, 3)]
    words = text.split()
    while words:
        for kind, size, n in options:
            f = face(kind, size)
            if len(words) < n:
                continue
            wide = {w: len(f.line(w)[0]) for w in words} if not joined else None
            best = None
            for o in splits(words, n):
                w = max(sum(wide[x] for x in l.split()) + (f.space + f.gap) * l.count(" ") if wide else len(f.line(l)[0]) for l in o)
                if w <= room and (best is None or w < best[0]):
                    best = (w, o)
            if best:
                return f, best[1]
        words = words[:-1]  # longer than three lines: the end is cut off
    return None, []


def tile(text):
    """One lyric as ROWS x COLS x 3: character, place in reading order, room kept free around the letters."""
    out = np.zeros((ROWS, COLS, 3), "uint8")
    out[..., 0] = 255
    f, lines = layout(text)
    if not lines:
        return out
    pitch = f.rows + f.below + (2 if f.rows == 7 else 1)
    top = max(4, round(16.5 - (pitch * (len(lines) - 1) + f.rows) / 2))
    blocks = [f.line(l) for l in lines]
    total, before = sum(len(b[0]) for b in blocks), 0
    for b in blocks:
        x0, y0, full = round(COLS / 2 - len(b[0]) / 2), top - f.above, np.zeros((ROWS, COLS))
        for r, row in enumerate(b):
            for q, c in enumerate(row):
                if c != " " and 0 <= y0 + r < ROWS and 0 <= x0 + q < COLS:
                    out[y0 + r, x0 + q, 0] = INDEX[c]
                    full[y0 + r, x0 + q] = 1
        along = np.clip(np.arange(COLS) - x0, 0, len(b[0]))
        if re.search("[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]", lines[0]):
            along = len(b[0]) - along  # right to left
        near = np.clip(blur(full, 1.0, 1.6) * 6, 0, 1)
        far = np.clip(blur(full, 2.6, 4.0) * 2.2, 0, 1)
        room = np.where(near > .62, 255, far * 225).astype("uint8")
        order = ((before + along) / total * 255).astype("uint8")
        mine = room > out[..., 2]
        out[..., 1] = np.where(mine, order, out[..., 1])
        out[..., 2] = np.maximum(out[..., 2], room)
        before += len(b[0])
        top += pitch
    return out


def spans(text):
    """[(from, to)] of every word on its tile, 0..1 in reading order as in tile()."""
    f, lines = layout(text)
    total, before, out = max(1, sum(len(f.line(l)[0]) for l in lines)) if lines else 1, 0, []
    for l in lines:
        full, words = len(f.line(l)[0]), l.split()
        # Joined scripts are drawn as a whole: their words are placed by their letters
        wide = [len(f.line(w)[0]) for w in words] if isinstance(f, Face) else [full * len(w) / len(l) for w in words]
        gap = (full - sum(wide)) / max(1, len(words) - 1)
        x = 0
        for w in wide:
            out.append((round((before + max(0, x - gap / 2)) / total, 4), round((before + min(full, x + w + gap / 2)) / total, 4)))
            x += w + gap
        before += full
    return out


def sung(lines):
    """Seconds at which each word of each line is sung, estimated where they are not known.

    lines: [(second, text, end or None, word seconds or None)]"""
    size = lambda w: 2 + len(re.sub(r"\W", "", w))
    ends = [min([x for x in (end, lines[i + 1][0] if i + 1 < len(lines) else None) if x and x > t] or [t + 5]) for i, (t, _, end, _) in enumerate(lines)]
    paces = sorted((e - t) / sum(map(size, x.split())) for (t, x, _, _), e in zip(lines, ends) if len(x.split()) > 2)
    # Lines that follow each other closely show how fast the singer is; the others end in a pause
    pace = paces[len(paces) * 2 // 5] if paces else .11
    out = []
    for (t, x, end, known), e in zip(lines, ends):
        words = x.split()
        if known and len(known) == len(words):
            out.append(known)
            continue
        letters = np.cumsum([0] + [size(w) for w in words])
        whole = letters[-1] or 1
        out.append([t + float(n) / whole * min((e - t) * .95, whole * pace * 1.15) for n in letters[:-1]])
    return out


def write_sheet(texts):
    """All different lines of a song in one picture. Returns its name and size in tiles."""
    down = -(-len(texts) // ACROSS)
    name = CACHE / f"sheet-{LOOKS}-{hashlib.sha1(chr(10).join(texts).encode()).hexdigest()[:16]}.png"
    if not name.exists():
        sheet = np.zeros((down * ROWS, ACROSS * COLS, 3), "uint8")
        sheet[..., 0] = 255
        for i, t in enumerate(texts):
            y, x = i // ACROSS * ROWS, i % ACROSS * COLS
            sheet[y:y + ROWS, x:x + COLS] = tile(t)
        for f in FACES.values():
            f.save()
        CACHE.mkdir(parents=True, exist_ok=True)
        part = name.with_suffix(f".{os.getpid()}")
        Image.fromarray(sheet).save(part, "PNG")
        part.replace(name)
        for old in sorted(CACHE.glob("sheet-*.png"), key=lambda p: p.stat().st_mtime)[:-40]:
            old.unlink(missing_ok=True)
            old.with_suffix(".json").unlink(missing_ok=True)
    os.utime(name)
    return str(name), [ACROSS, down]


# --- Finding the words ---

INDIC = re.compile("[\u0900-\u0d7f]")   # Hindi script and its relatives
LETTERS = dict(zip("कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळऩऱ",
                   "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h l n r".split()))
DOTTED = {"क": "q", "ख": "kh", "ग": "gh", "ज": "z", "ड": "r", "ढ": "rh", "फ": "f"}
SIGNS = dict(zip("ािीुूृेैोौॅॉॆॊ", "aa i ee u oo ri e ai o au e o e o".split()))
VOWELS = dict(zip("अआइईउऊऋएऐओऔऍऑऎऒ", "a aa i ee u oo ri e ai o au e o e o".split()))
USUAL = {"में": "mein", "नहीं": "nahin", "ये": "yeh", "यह": "yeh", "वो": "woh", "वह": "woh", "पे": "pe", "ॐ": "om"}


def is_hindi(lines):
    return any(INDIC.search(l[1]) for l in lines)


def roman(text):
    """Hindi script in Latin letters, the way people type it. Every word stays one word."""
    def word(m):
        w = m[0]
        if w in USUAL:
            return USUAL[w]
        out = []  # [consonants, vowel, nasal]; vowel None = the unwritten a
        for c in w:
            if c in LETTERS:
                if out and out[-1][1] == "":  # joined to the one before
                    before = out[-1][0]
                    out[-1][0] = "gy" if (before, c) == ("j", "ञ") else before + ("w" if c == "व" else LETTERS[c])
                    out[-1][1] = None
                else:
                    out.append([LETTERS[c], None, "", c])
                out[-1][3] = c
            elif c == "़" and out:
                old = LETTERS.get(out[-1][3], "")
                if out[-1][3] in DOTTED:
                    out[-1][0] = out[-1][0][:len(out[-1][0]) - len(old)] + DOTTED[out[-1][3]]
            elif c == "्" and out:
                out[-1][1] = ""
            elif c in SIGNS and out:
                out[-1][1] = SIGNS[c]
            elif c in VOWELS:
                out.append(["", VOWELS[c], "", c])
            elif c in "ंँ" and out:
                out[-1][2] = "n"
        # The unwritten a is silent at the end, and between two syllables that can do without it
        if len(out) > 1 and out[-1][1] is None and not out[-1][2]:
            out[-1][1] = ""
        single = lambda x: x[0] in ("", *LETTERS.values(), *DOTTED.values())
        for i in range(len(out) - 2, 0, -1):
            x, before, after = out[i], out[i - 1], out[i + 1]
            if x[1] is None and not x[2] and x[0] and single(x) and single(after) and after[0] and after[1] != "" and before[1] != "" and not before[2]:
                x[1] = ""
        done = ""
        for i, (a, v, n, _) in enumerate(out):
            v = "a" if v is None else v
            if i == len(out) - 1 and not n and a:
                v = {"aa": "a", "ee": "i", "oo": "u"}.get(v, v)
            elif i == len(out) - 1 and not n:
                v = {"ee": "i", "oo": "u"}.get(v, v)
            if n and i + 1 < len(out) and out[i + 1][0][:1] in ("p", "b", "m"):
                n = "m"
            done += a + v + n
        return done

    if not INDIC.search(text):
        return text
    # The other scripts of India have the same letters in the same places
    text = re.sub("[\u0980-\u0d7f]", lambda m: {"\u0a70": "ं", "\u0a71": ""}.get(m[0], chr(0x900 + ord(m[0]) % 0x80)), unicodedata.normalize("NFC", text))
    text = unicodedata.normalize("NFKC", text).translate({0x964: ".", 0x965: ".", **{0x966 + i: str(i) for i in range(10)}})
    text = INDIC.sub("", re.sub("[\u0900-\u097f]+", word, text))
    return text[:1].upper() + text[1:]


def with_words(lines, own):
    """Lines from lrclib, with the word times Metrolist has for them where it is clearly the same line."""
    out = []
    for t, x in lines:
        o = min(own, key=lambda o: abs(o[0] - t))
        fits = abs(o[0] - t) <= .7 and o[3] and len(o[3]) == len(x.split())
        out.append((o[0], x, o[2], o[3]) if fits else (t, x, None, None))
    return sorted(out, key=lambda l: l[0])


def is_edited(title):
    """Slowed and sped up uploads, in any wording, such as "Slowed to Perfection + reverb"."""
    return bool(re.search(r"\b(slowed|sped|speed(ed)? up|nightcore|daycore|reverb|pitched)\b", unicodedata.normalize("NFKC", title), re.I))


def timed(entries, seconds, edited):
    """Lines in the time of what is playing, from entries of (length, lines, ...) of one song.

    Lengths in the database are often wrong: people add the words of the original to a slowed upload
    without changing the times. So entries are sorted by their times, and what most agree on is the
    original."""
    kinds = []
    for length, lines, *_ in entries:
        sung = [t for t, text in lines if text]
        for k in kinds:
            if abs(k["first"] - sung[0]) <= 1 and abs(k["last"] - sung[-1]) <= 2.5:
                break
        else:
            k = dict(first=sung[0], last=sung[-1], lines=lines, lengths=[])
            kinds.append(k)
        k["lengths"].append(round(length))
    for k in kinds:
        real = [l for l in k["lengths"] if l >= k["last"] - 2]  # nobody sings after the end
        k["length"], k["votes"] = collections.Counter(real).most_common(1)[0] if real else (0, 0)
        k["all"] = len(real)
    kinds = sorted((k for k in kinds if k["length"]), key=lambda k: -k["all"])
    if not kinds:
        return None
    if not seconds:
        return kinds[0]["lines"]
    if not edited:
        # The same times are listed under several lengths: this one needs half the votes of the top one,
        # so that a single wrong length does not count
        fits = lambda k: sum(abs(l - seconds) <= 6 for l in k["lengths"] if l >= k["last"] - 2)
        near = max(kinds, key=fits)
        return near["lines"] if fits(near) * 2 >= near["votes"] else None  # else another version, whose times would not fit
    original = kinds[0]
    ratio = seconds / original["length"]
    for k in kinds[1:]:
        # Made for this very version: right length, and sung slower by just as much
        if abs(k["length"] - seconds) <= 3 and abs(ratio - 1) > .05 and abs(k["last"] / original["last"] / ratio - 1) < .04:
            return k["lines"]
    return [(t * ratio, text) for t, text in original["lines"]] if .5 <= ratio <= 2 else None


def fetch(title, artist, seconds):
    """[(second, text)] or None. Takes the version whose length fits what is playing."""
    import requests
    import lyrics_service as ls
    title, artist = (unicodedata.normalize("NFKC", x or "") for x in (title, artist))  # 𝐀 is an A
    edited = is_edited(title)
    plain = lambda s: re.sub(r"\W+", "", re.sub(r"\s*-\s*topic$", "", (s or "").lower()))
    bare = lambda s: plain(re.sub(r"\s*[(\[].*?[)\]]", "", s or "")) or plain(s)
    # Every artist by themselves: they are listed in any order, joined in any language
    people = lambda s: {p for p in map(plain, re.split(r"[,;/&+\x00]|\s(?:feat\.?|ft\.?|featuring|with|and|x|y|e|и|und|et|-)\s|\s-?ו-", s or "", flags=re.I)) if p}
    same = lambda a, b: any(p == q or (min(len(p), len(q)) > 4 and (p in q or q in p)) for p in people(a) for q in people(b))
    broken, hindi = False, None
    names = [x for x in (artist, *ls.parse_title(title)) if x]
    for song, by in ls._search_attempts(title, artist or None, edited):
        if not song:
            continue
        try:
            r = requests.get("https://lrclib.net/api/search", timeout=8,
                             params={"track_name": song, **({"artist_name": by} if by else {})})
            r.raise_for_status()
            found = r.json()
        except (requests.RequestException, ValueError):
            broken = True
            continue
        right, others = [], []
        for x in found:
            if not x.get("syncedLyrics") or bare(x.get("trackName")) != bare(song):
                continue
            lines = sorted((ms / 1000, re.sub(r"\s+", " ", text).strip()) for ms, text in ls.parse_lrc_text(x["syncedLyrics"]))
            if sum(1 for _, text in lines if text) < 2:
                continue
            who = x.get("artistName")
            known = same(who, by) if by else any(same(who, n) for n in names if plain(n) != plain(song))
            (right if known else others).append((x.get("duration") or 0, lines, people(who)))
        if not right and not by and edited and len(others) >= 4:
            # The uploader is not the artist: fine if nearly everything of this name is by the same one
            count = collections.Counter(p for o in others for p in o[2])
            most = count.most_common(1)[0]
            if most[1] >= .7 * len(others):
                right = [o for o in others if most[0] in o[2]]
        lines = timed([o for o in right if not is_hindi(o[1])], seconds, edited)
        if lines:
            return lines
        hindi = hindi or timed(right, seconds, edited)
    if broken:
        raise ConnectionError
    return [(t, roman(x)) for t, x in hindi] if hindi else None


def read_saved(text):
    """[(second, text, end or None, [second of each word] or None)] from what Metrolist keeps: JSON,
    or LRC with ends and word times."""
    def whole(parts):
        """Second of each word, from [(second, piece of text)]: a word may come in several pieces."""
        out, open_ = [], False
        for t, piece in parts:
            for bit in re.findall(r"\s+|\S+", piece):
                if bit.isspace():
                    open_ = False
                elif not open_:
                    out.append(t)
                    open_ = True
        return out or None

    if text.lstrip().startswith("{"):
        return [(x["startMs"] / 1000, x.get("text") or "", x["endMs"] / 1000 if x.get("endMs") else None,
                 whole([(w["startMs"] / 1000, w.get("text") or "") for w in x.get("words") or [] if w.get("startMs") is not None]))
                for x in json.loads(text).get("lines", []) if x.get("startMs") is not None]
    second = lambda t: int(t.split(":")[0]) * 60 + float(t.split(":")[1])
    lines = []
    for l in text.splitlines():
        m = re.match(r"\s*\[(\d+:\d+(?:\.\d+)?)(?:~(\d+:\d+(?:\.\d+)?))?\](.*)", l)
        if m:
            # [Music] and the like: sounds, not words
            inner = re.sub(r"\[[^\]]*\]|\{[^}]*\}|(?<![\w<~])>>+", "", m[3])
            words = re.sub(r"<\d+:[\d.]+>", "", inner)
            parts = [(second(t), piece) for t, piece in re.findall(r"<(\d+:[\d.]+)>([^<]*)", inner)]
            lines.append((second(m[1]), words, second(m[2]) if m[2] else None, whole(parts)))
    return lines


def saved(title, seconds):
    """Timed lyrics Metrolist has for a song: (lines, whether the times are surely of this version), or None."""
    try:
        db = sqlite3.connect(f"file:{METROLIST}?mode=ro", uri=True, timeout=1)
        try:
            found = db.execute("SELECT coalesce(nullif(l.userLyrics, ''), l.lyrics), l.offsetMs, l.provider, coalesce(l.userLyrics, '') != '' OR l.isUserSelected FROM song s JOIN lyrics l ON l.id = s.id"
                               " WHERE s.title = ? AND abs(s.duration - ?) <= 2 ORDER BY abs(s.duration - ?)", (title, seconds, seconds)).fetchall()
        finally:
            db.close()
        for text, offset, source, chosen in found:
            lines = [(max(0, t - offset / 1000), re.sub(r"\s+", " ", x).strip(), e and e - offset / 1000, w and [n - offset / 1000 for n in w])
                     for t, x, e, w in read_saved(text)]
            if sum(1 for _, x, *_ in lines if x) > 1:
                # Subtitles belong to the very video. Others may be of the original although this is a
                # slowed upload; some tell the length they were made for.
                made = json.loads(text).get("song", {}).get("durationMs") if text.lstrip().startswith("{") else None
                fits = abs(made / 1000 - seconds) <= 3 if made else not is_edited(title)
                return sorted(lines, key=lambda l: l[0]), bool(chosen or fits or source == "YouTube Subtitle")
    except (sqlite3.Error, ValueError, KeyError, TypeError, AttributeError):
        pass  # not installed, busy, or a new version that keeps them differently
    return None


def relative(title, artist, seconds):
    """Lines of the same song at another speed that Metrolist has timed, such as "x (slowed)" for "x"."""
    def kind(title):
        t = unicodedata.normalize("NFKC", title).lower()
        t = re.sub(r"\b(super|ultra|extra|slightly|slowed|sped|speed|up|down|reverb|nightcore|daycore|version|to perfection|and)\b", " ", t)
        return " ".join(sorted(re.findall(r"\w+", t)))  # a remix or live version keeps its own words

    people = lambda names: {n.strip().lower() for n in re.split(r"[,&]", names or "") if n.strip()}
    if not kind(title) or not seconds:
        return None
    try:
        db = sqlite3.connect(f"file:{METROLIST}?mode=ro", uri=True, timeout=1)
        try:
            others = db.execute("SELECT s.title, s.duration, (SELECT group_concat(a.name, ', ') FROM song_artist_map x JOIN artist a ON a.id = x.artistId"
                                " WHERE x.songId = s.id) FROM song s JOIN lyrics l ON l.id = s.id WHERE s.duration > 0").fetchall()
        finally:
            db.close()
    except sqlite3.Error:
        return None
    fits = []
    for name, length, by in others:
        ratio = seconds / length
        if name != title and kind(name) == kind(title) and people(by) & people(artist) and .5 <= ratio <= 2:
            has = saved(name, length)
            if has and has[1]:
                fits.append((abs(ratio - 1), ratio, has[0]))
    if not fits:
        return None
    _, k, lines = min(fits, key=lambda f: f[0])
    return [(t * k, x, e and e * k, w and [n * k for n in w]) for t, x, e, w in lines]


def song(title, artist, seconds, own=None):
    """Lines and sheet of a song: {"times": [...], "tiles": [...], "sheet":, "size":}, or None."""
    hindi = own and is_hindi(own[0])  # then Urdu or Latin letters written by somebody come first
    if own and own[1] and not hindi:
        return draw(own[0])
    name = CACHE / ("timed-" + hashlib.sha1(f"{title}|{artist}|{round(seconds)}".encode()).hexdigest()[:16] + ".json")
    try:
        lines = json.loads(name.read_text())
        if not lines and time.time() - name.stat().st_mtime > 7 * 86400:
            raise ValueError  # somebody may have added them since
        if is_hindi(lines):
            raise ValueError  # kept before these were avoided
    except (OSError, ValueError):
        try:
            lines = fetch(title, artist, seconds) or []
        except ConnectionError:
            near = own[0] if own else relative(title, artist, seconds)
            if near:
                return draw(near)
            raise
        CACHE.mkdir(parents=True, exist_ok=True)
        name.write_text(json.dumps(lines, ensure_ascii=False))
    if hindi:
        return draw(with_words(lines, own[0]) if lines else own[0])
    if own:
        # Not sure about Metrolist's times: they count if they span the same as the ones worked out here,
        # or if there is nothing to compare them with
        last = lambda l: max((x[0] for x in l if x[1]), default=0)
        if not lines or abs(last(own[0]) / max(1, last(lines)) - 1) < .04:
            return draw(own[0])
    if not lines:
        lines = relative(title, artist, seconds)
        return draw(lines) if lines else None
    return draw([(t, x, None, None) for t, x in lines])


def draw(lines):
    clean = [(t, "" if re.fullmatch(r"[\W_]*", x) else x.strip("♪♫ "), e, w)
             for t, x, e, w in ((t, roman(x), e, w) for t, x, e, w in lines)]  # never Hindi script
    texts = list(dict.fromkeys(x for _, x, *_ in clean if x))
    if not texts:
        return None
    times, tiles, words = [], [], []  # words: [(second, from, to)] of each entry
    sheet, size = write_sheet(texts)
    where = Path(sheet).with_suffix(".json")  # joined scripts take a while, so it is kept
    try:
        places = json.loads(where.read_text())
    except (OSError, ValueError):
        places = {x: spans(x) for x in texts}
        where.write_text(json.dumps(places, ensure_ascii=False))
    said = sung(clean)
    for i, (t, x, end, _) in enumerate(clean):
        times.append(max(0, t - LEAD))
        tiles.append(texts.index(x) if x else -1)
        words.append([(n - SOON, *at) for n, at in zip(said[i], places.get(x, []))])
        after = clean[i + 1][0] if i + 1 < len(clean) else t + 12
        stay = max(2, end - t + 1) if end else max(6, 2 + len(x) * .18)
        if x and after - t > stay + 4:  # a long pause: do not leave the line hanging
            times.append(t + stay)
            tiles.append(-1)
            words.append([])
    return dict(times=times, tiles=tiles, words=words, sheet=sheet, size=size)


# --- Following the player ---

class Clock:
    """Players round their position, always down, and may stand still while a song loads. The furthest
    one of the last seconds is right; a jump counts once a second reading confirms it."""

    def __init__(self):
        self.seen, self.odd = collections.deque(maxlen=12), None

    def tell(self, position, now):
        off = position - now
        if self.seen and abs(off - max(self.seen)) > 1.6:
            if self.odd is None or abs(off - self.odd) > .4:
                self.odd = off
                return
            self.seen.clear()  # somebody skipped to another place
        self.odd = None
        self.seen.append(off)

    def at(self, now):
        return now + max(self.seen) if self.seen else None


def named(cover):
    """(title, artist) of a YouTube cover. Metrolist sends no title if it has letters like 𝐀 or 𝙏."""
    m = re.search(r"/vi(?:_webp)?/([\w-]{11})/", cover)
    try:
        db = sqlite3.connect(f"file:{METROLIST}?mode=ro", uri=True, timeout=1)
        try:
            found = m and db.execute("SELECT s.title, (SELECT group_concat(a.name, ', ') FROM song_artist_map x JOIN artist a ON a.id = x.artistId"
                                     " WHERE x.songId = s.id) FROM song s WHERE s.id = ?", (m[1],)).fetchone()
        finally:
            db.close()
        return (found[0] or "", found[1] or "") if found else ("", "")
    except sqlite3.Error:
        return "", ""


def ask(player):
    r = subprocess.run(["playerctl", "-p", player, "metadata", "--format",
                        "{{status}}\t{{title}}\t{{artist}}\t{{mpris:length}}\t{{position}}\t{{mpris:artUrl}}"], capture_output=True, text=True)
    p = r.stdout.rstrip("\n").split("\t")
    if r.returncode or len(p) != 6:
        return None
    number = lambda s: int(s) / 1e6 if s.lstrip("-").isdigit() else 0
    title, artist = p[1], p[2]
    if not title and player.startswith("metrolist"):
        title, artist = named(p[5])
    return p[0], title, artist, number(p[3]), number(p[4])


def follow(player):
    now_playing, words, clock, shown, asked = None, None, Clock(), -1, 0
    box, own, checked, lit = {}, None, 0, None
    keeps = player.startswith("metrolist")

    def look(key, own):
        for wait in (3, 10, 0):
            try:
                box[key] = song(*key, own)
                return
            except ConnectionError:
                if wait == 3:
                    say(state="none")  # birds may come meanwhile
                time.sleep(wait)
            except Exception as e:
                print(f"wallpaper-lyrics: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
                break
        box[key] = None

    while True:
        now = time.monotonic()
        if now - asked >= 1:
            asked = now
            is_now = ask(player)
            now = time.monotonic()
            if is_now:
                status, title, artist, length, position = is_now
                key = (title, artist, length)
                if title and (not now_playing or key[:2] != now_playing[:2] or abs(length - now_playing[2]) > 1):
                    now_playing, words, clock, shown = key, None, Clock(), -1
                    box.clear()
                    own, checked = saved(title, length) if keeps else None, now
                    say(line=-1)
                    say(state="searching")
                    threading.Thread(target=look, args=(key, own), daemon=True).start()
                if status == "Playing":
                    clock.tell(position, now)
        if keeps and now_playing and words is not None and now - checked >= 5:
            checked = now
            newer = saved(now_playing[0], now_playing[2])
            if newer and newer != own:  # Metrolist found some, or they were edited
                own, words, shown = newer, None, -1
                box.clear()
                say(line=-1)
                threading.Thread(target=look, args=(now_playing, own), daemon=True).start()
        if words is None and now_playing in box:
            words = box[now_playing] or {}
            say(**(dict(state="found", sheet=words["sheet"], tiles=words["size"]) if words else dict(state="none")))
        at = clock.at(now)
        pause = 1.0
        if words and at is not None:
            i = int(np.searchsorted(words["times"], at, "right")) - 1
            mark = words["tiles"][i] if i >= 0 else -1
            if (i, mark) != shown and not (mark == -1 and shown in (-1, None)):
                say(line=mark, at=i)
                lit = None
            shown = (i, mark) if mark >= 0 else -1
            sings = words["words"][i] if i >= 0 else []
            now_lit = max((k for k, w in enumerate(sings) if w[0] <= at), default=None)
            if now_lit is not None and (i, now_lit) != lit:
                say(sung=sings[now_lit][1:])
                lit = (i, now_lit)
            if i + 1 < len(words["times"]):
                pause = words["times"][i + 1] - at
            pause = min([pause] + [w[0] - at for w in sings if w[0] > at])
        elif words is None:
            pause = .1
        time.sleep(max(.01, min(pause, asked + 1 - time.monotonic(), 1)))


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    if len(sys.argv) == 3 and sys.argv[1] == "--atlas":
        write_atlas(sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] == "--alphabet":
        for size in range(len(SIZES)):
            f = face(Face, size)
            for c in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?!&\"():;/…éèáàóíúñüöäçøå":
                f.letter(c)
            f.save()
    elif len(sys.argv) == 3 and sys.argv[1] == "--text":
        name, size = write_sheet([sys.argv[2]])
        say(state="found", sheet=name, tiles=size)
        say(line=0, at=0)
        time.sleep(1)
        for at in spans(sys.argv[2]):  # as if somebody sang it
            say(sung=at)
            time.sleep(.45)
    elif len(sys.argv) == 2:
        follow(sys.argv[1])
    else:
        sys.exit(__doc__)
