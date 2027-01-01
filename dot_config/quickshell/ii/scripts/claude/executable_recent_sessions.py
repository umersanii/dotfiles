#!/usr/bin/env python3
"""Print the most recent Claude Code sessions as JSON, newest first.

Each: {id, title, named, prompt, cwd, at, tint} where `at` is the last activity in ms,
`named` is the /rename title if any, and `tint` matches the session's statusline.
Sessions nobody typed in, and ones whose folder is gone, are left out.
"""
import json
import mmap
import sys
from datetime import datetime
from pathlib import Path

from session_tint import tint

LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 30
PROJECTS = Path.home() / ".claude" / "projects"
CACHE = Path.home() / ".cache" / "claude-stats" / "recent-sessions-2.json"


def record(mm, key, last=True):
    """The last (or first) whole JSON line holding `key`; transcripts reach 80 MB, so never parse them all."""
    at = mm.rfind(key) if last else mm.find(key)
    while at >= 0:
        start = mm.rfind(b"\n", 0, at) + 1
        end = mm.find(b"\n", at)
        try:
            return json.loads(mm[start:end if end >= 0 else len(mm)])
        except ValueError:  # a line still being written
            at = mm.rfind(key, 0, start) if last else -1
    return {}


def read(path):
    with open(path, "rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as mm:
        prompt = record(mm, b'"type":"last-prompt"').get("lastPrompt")
        if not prompt:
            return None
        named = record(mm, b'"type":"custom-title"').get("customTitle") or ""
        title = (named or record(mm, b'"type":"ai-title"').get("aiTitle") or prompt)
        stamp = record(mm, b'"timestamp":"').get("timestamp")
        at = datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() if stamp else path.stat().st_mtime
        return {
            "id": path.stem,
            "title": " ".join(title.split())[:200],
            "named": named,
            "prompt": " ".join(prompt.split())[:300],
            # The folder it started in: `claude --resume` only finds it from there.
            "cwd": record(mm, b'"cwd":"', last=False).get("cwd", ""),
            "at": int(at * 1000),
        }


def main():
    try:
        cache = json.loads(CACHE.read_text())
    except (OSError, ValueError):
        cache = {}
    files = []
    for p in PROJECTS.glob("*/*.jsonl"):
        try:
            st = p.stat()
        except OSError:
            continue
        if st.st_size:
            files.append((st.st_mtime, p))
    files.sort(reverse=True)

    out, fresh = [], {}
    for mtime, p in files:
        if len(out) >= LIMIT:
            break
        hit = cache.get(str(p))
        try:
            item = hit[1] if hit and hit[0] == mtime else read(p)
        except (OSError, ValueError):
            continue
        fresh[str(p)] = [mtime, item]
        if item and item["cwd"] and Path(item["cwd"]).is_dir():
            # Looked up each time rather than cached: a hue can be handed out later.
            out.append({**item, "tint": tint(item["named"], item["cwd"])})
    if fresh != cache:
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        tmp = CACHE.with_suffix(".tmp")
        tmp.write_text(json.dumps(fresh))
        tmp.replace(CACHE)
    out.sort(key=lambda s: -s["at"])
    print(json.dumps(out))


if __name__ == "__main__":
    main()
