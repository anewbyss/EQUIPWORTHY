#!/usr/bin/env python3
"""Fingerprints of every printing's picture, for the card scanner (cyberpunk/src/lib/scan.ts).

Needs Pillow. Usage: build_scan.py [--cache DIR]
Run it after a new set is added. Until then the app works out missing fingerprints itself.
The steps here must match `describe` in scan.ts.
"""

import argparse
import base64
import concurrent.futures
import io
import json
import math
import os
import urllib.request

from PIL import Image

DATA = os.path.join(os.path.dirname(__file__), "../../cyberpunk/public/data")
W, H, CW, CH, EDGE = 14, 20, 7, 10, 0.04


def unit(v):
    m = sum(v) / len(v)
    v = [x - m for x in v]
    n = math.sqrt(sum(x * x for x in v)) or 1
    return [x / n for x in v]


def describe(im):
    w, h = im.size
    im = im.convert("RGB").crop((round(w * EDGE), round(h * EDGE), round(w * (1 - EDGE)), round(h * (1 - EDGE))))
    px = list(im.resize((W, H), Image.BOX).get_flattened_data() if hasattr(im, "get_flattened_data") else im.resize((W, H), Image.BOX).getdata())
    lum = [(r + 2 * g + b) / 4 for r, g, b in px]
    # Subtract the neighbourhood so uneven light matters less.
    flat = []
    for y in range(H):
        for x in range(W):
            near = [lum[j * W + i] for j in range(max(0, y - 3), min(H, y + 4)) for i in range(max(0, x - 3), min(W, x + 4))]
            flat.append(lum[y * W + x] - 0.7 * sum(near) / len(near))
    red, blue = [], []
    for y in range(CH):
        for x in range(CW):
            four = [(j * W + i) for j in (2 * y, 2 * y + 1) for i in (2 * x, 2 * x + 1)]
            red.append(sum(px[k][0] - lum[k] for k in four) / 4)
            blue.append(sum(px[k][2] - lum[k] for k in four) / 4)
    red, blue = [x - sum(red) / len(red) for x in red], [x - sum(blue) / len(blue) for x in blue]
    v = unit(flat) + unit(red + blue)
    return bytes(max(-127, min(127, round(x * 420))) & 255 for x in v)


def fetch(pid, cache):
    path = cache and os.path.join(cache, f"{pid}.jpg")
    if path and os.path.exists(path):
        return open(path, "rb").read()
    try:
        with urllib.request.urlopen(f"https://tcgplayer-cdn.tcgplayer.com/product/{pid}_200w.jpg", timeout=30) as r:
            return r.read()
    except OSError:
        return None  # no picture yet


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache")
    a = ap.parse_args()
    with open(f"{DATA}/catalog.json", encoding="utf-8") as f:
        pids = sorted(p["pid"] for c in json.load(f)["cards"] for p in c["prints"])
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        got = dict(zip(pids, pool.map(lambda p: fetch(p, a.cache), pids)))
    out = {str(p): base64.b64encode(describe(Image.open(io.BytesIO(d)))).decode() for p, d in got.items() if d}
    with open(f"{DATA}/scan.json", "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"{len(out)} of {len(pids)} pictures")


if __name__ == "__main__":
    main()
