#!/usr/bin/env python3
"""
music-beats: listens to what the computer plays and prints a line for every beat, with its
strength (0..1). Used by quickshell (services/WallpaperWind.qml) for the lyrics and the birds. Nothing is
recorded: each 23 ms of sound is looked at once and dropped.

  music-beats.py       listen to the default output
  music-beats.py -     read s16le mono 22050 Hz from stdin, print beat times (for testing)
"""
import collections, ctypes, signal, subprocess, sys
import numpy as np

RATE, HOP, WINDOW = 22050, 512, 1024
SHORTEST = 0.27          # seconds between two beats (220 bpm)

shape = np.hanning(WINDOW).astype(np.float32)
freqs = np.fft.rfftfreq(WINDOW, 1 / RATE)
edges = [30, 75, 130, 220, 400, 800, 1600, 3200, 6400]
bands = np.array([(freqs >= a) & (freqs < b) for a, b in zip(edges, edges[1:])], np.float32)
bands /= bands.sum(axis=1, keepdims=True)
weights = np.array([1.6, 1.6, 1.0, 0.6, 0.5, 0.4, 0.3, 0.2])  # kick and bass carry the beat


def beats(stream):
    """Yields (time, strength) for every beat."""
    sound = np.zeros(WINDOW, np.float32)
    before = collections.deque(maxlen=2)
    rises = collections.deque(maxlen=int(3 * RATE / HOP))  # the last 3 seconds
    last, n, peak = -1.0, 0, None
    while True:
        raw = stream.read(HOP * 2)
        if len(raw) < HOP * 2:
            return
        n += 1
        sound = np.concatenate((sound[HOP:], np.frombuffer(raw, "<i2").astype(np.float32) / 32768))
        power = np.abs(np.fft.rfft(sound * shape)) ** 2
        now = np.log10(bands @ power + 1e-5)
        rise = float((np.maximum(0, now - before[0]) * weights).sum()) if len(before) == 2 else 0.0
        before.append(now)
        t = n * HOP / RATE
        if len(rises) > 20:
            if n % 8 == 0 or peak is None:
                past = np.array(rises)
                usual, spread, peak = np.median(past), past.std(), np.percentile(past, 97)
            if rise > max(0.30, usual + 1.0 * spread, 0.38 * peak) and t - last > SHORTEST:
                last = t
                yield t, min(1.0, rise / max(peak, 0.8))
        rises.append(rise)


def main():
    if sys.argv[1:] == ["-"]:
        for t, strength in beats(sys.stdin.buffer):
            print(f"{t:.3f} {strength:.2f}")
        return
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    # The recorder ends with this script, however it ends
    die = lambda: ctypes.CDLL(None).prctl(1, signal.SIGTERM)
    rec = subprocess.Popen(["parec", "-d", "@DEFAULT_MONITOR@", "--format=s16le", f"--rate={RATE}",
                            "--channels=1", "--latency-msec=20", "--client-name=wallpaper-beats"],
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, preexec_fn=die)
    try:
        for _, strength in beats(rec.stdout):
            print(f"{strength:.2f}", flush=True)
    finally:
        rec.terminate()


if __name__ == "__main__":
    main()
