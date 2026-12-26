#!/usr/bin/env python3
"""Night City Bingo Book daily data job for the Cyberpunk TCG.

Reads TCGCSV's copy of TCGplayer's catalogue (category 92) and writes:
  catalog.json  cards, their printings, sets and sealed products
  prices.json   daily market prices per printing and finish
  meta.json     tournament Legend trios, from Deckodex's open data
See docs/CYBERPUNK.md.

Usage: build_data.py --out DIR [--date YYYY-MM-DD]
Files already in DIR are the starting point, so history accumulates.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request

BASE = "https://tcgcsv.com/tcgplayer/92"
META_URL = "https://raw.githubusercontent.com/deckodex/tcg-data/main/data/cyberpunk/meta.json"
UA = {"User-Agent": "BingoBook-daily-data/1.0"}
HISTORY_DAYS = 400

RARITY = {"C": "Common", "UC": "Uncommon", "R": "Rare", "E": "Epic", "S": "Secret", "IS": "Iconic Secret",
          "IL": "Iconic Legend", "IO": "Iconic", "NR": "Nova Rare"}

# Same card, spelled differently between printings on TCGplayer.
ALIASES = {"tetratronic-rippler": "tetratonic-rippler"}

# Corrections where TCGplayer's entry is wrong or contradicts itself, checked against the printed card.
FIXES = {
    "memory-relapse": {"cost": 4},
    "johnny-silverhand-never-stop-fighting": {"sell": False},
}


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return ALIASES.get(s, s)


def split_variant(name: str) -> tuple[str, str]:
    """'V - Streetkid (Iconic) (Foil)' -> ('V - Streetkid', 'Iconic, Foil')"""
    # A leading bracket belongs to the name: "(Don't Fear) The Reaper".
    return re.sub(r"(?<=\S)\s*\([^)]*\)", "", name).strip(), ", ".join(re.findall(r"(?<=\S)\s*\(([^)]*)\)", name))


def number(v) -> int | None:
    m = re.search(r"\d+", v or "")
    return int(m.group()) if m else None


def clean_text(v: str) -> str:
    v = re.sub(r"<br\s*/?>|</p>|</li>", "\n", v or "", flags=re.I)
    v = html.unescape(re.sub(r"<[^>]+>", "", v))
    v = re.sub(r"\(Street Cred\)", "", v)
    v = re.sub(r"\[Spend Icon:\]\s*:?|\[TAP\]\s*:?|^TAP:", "[SPEND] ", v, flags=re.M)
    v = re.sub(r"\[(Play|Call)\]:*", lambda m: f"[{m.group(1).upper()}]", v)
    v = v.replace("]]", "]").replace("[Flavour Text]", "")
    v = re.sub(r"[ \t\xa0]+", " ", v)
    return "\n".join(x.strip() for x in v.split("\n") if x.strip())


def parse_product(p: dict) -> dict:
    ext = {x["name"]: x["value"] for x in p.get("extendedData") or []}
    name, variant = split_variant(p["name"])
    out = {"pid": p["productId"], "set": p["groupId"]}
    if "CardType" not in ext:
        return {**out, "sealed": True, "name": p["name"]}
    text = clean_text(ext.get("Description", ""))
    legend = ext["CardType"] == "Legend"
    cost = number(ext.get("Cost"))
    power = number(ext.get("Power"))
    if legend and not cost:  # Legends without GO SOLO have no printed cost or power
        cost = power = None
    return {
        **out,
        "sealed": False,
        "name": name,
        "print": {"pid": p["productId"], "set": p["groupId"], "num": ext.get("Number", ""),
                  "rarity": RARITY.get(ext.get("Rarity", ""), ext.get("Rarity", "")), "variant": variant},
        "facts": {
            "type": ext["CardType"], "color": ext.get("Color"), "cost": cost, "power": power,
            "ram": number(ext.get("RAM")), "sell": ext.get("Eddies", "").lower() == "true",
            "tags": tuple(t.strip() for t in ext.get("Tags", "").split(";") if t.strip()), "text": text,
        },
    }


def most_common(values):
    """Most frequent known value; ties go to the first seen."""
    known = [v for v in values if v not in (None, "", ())]
    return max(known, key=known.count) if known else None


def build_catalog(groups: list[dict], products: dict[int, list[dict]], today: str) -> dict:
    cards: dict[str, dict] = {}
    sealed = []
    for g in sorted(groups, key=lambda g: (g["publishedOn"], g["groupId"])):
        for p in products.get(g["groupId"], []):
            r = parse_product(p)
            if r["sealed"]:
                sealed.append({"pid": r["pid"], "set": r["set"], "name": r["name"]})
                continue
            c = cards.setdefault(slug(r["name"]), {"names": [], "facts": [], "prints": []})
            c["names"].append(r["name"])
            c["facts"].append(r["facts"])
            c["prints"].append(r["print"])
    out = []
    released = {g["groupId"]: g["publishedOn"][:10] for g in groups}
    for cid, c in cards.items():
        card = {"id": cid, "name": most_common(c["names"])}
        for f in ("type", "color", "cost", "power", "ram", "sell", "tags", "text"):
            card[f] = most_common([x[f] for x in c["facts"]])
        card["tags"] = list(card["tags"] or [])
        card["text"] = card["text"] or ""
        card["sell"] = bool(card["sell"])
        card.update(FIXES.get(cid, {}))
        card["upcoming"] = all(released[p["set"]] > today for p in c["prints"])
        card["prints"] = c["prints"]
        out.append(card)
    out.sort(key=lambda c: c["name"])
    return {
        "updated": today,
        "sets": [{"id": g["groupId"], "name": g["name"], "date": g["publishedOn"][:10]} for g in groups],
        "cards": out,
        "sealed": sealed,
    }


def price_rows(results: list[dict]) -> dict[str, dict]:
    out = {}
    for r in results:
        key = f"{r['productId']}{'F' if r['subTypeName'] == 'Foil' else 'N'}"
        out[key] = {"m": r.get("marketPrice"), "l": r.get("lowPrice")}
    return out


def add_day(hist: dict, date: str, rows: dict[str, dict]) -> dict:
    """Add (or replace) one day. Every series stays the same length as `dates`; no price is null."""
    dates = sorted(set(hist["dates"]) | {date})
    old = {d: i for i, d in enumerate(hist["dates"])}
    keep = dates[-HISTORY_DAYS:]
    p = {}
    for key in sorted(set(hist["p"]) | set(rows)):
        prev = hist["p"].get(key, [])
        series = []
        for d in keep:
            v = prev[old[d]] if d in old and old[d] < len(prev) else None
            if d == date and rows.get(key, {}).get("m") is not None:
                v = rows[key]["m"]
            series.append(v)
        if any(v is not None for v in series):
            p[key] = series
    low = dict(hist.get("low", {}))
    if date == keep[-1]:
        for k, v in rows.items():
            if v["l"] is not None:
                low[k] = v["l"]
            else:
                low.pop(k, None)
    return {"dates": keep, "p": p, "low": low}


def trim_meta(m: dict) -> dict:
    return {
        "source": "Deckodex", "url": m["url"], "date": m["snapshotDate"], "decks": m["deckTotal"],
        "trios": [{"name": a["name"], "decks": a["deckCount"], "top8": a["top8Count"], "wins": a["firstPlaceCount"],
                   "colors": a["colors"], "url": a["url"]} for a in m["archetypes"] if a["deckCount"] >= 5],
    }


def get(url: str):
    last = None
    for wait in (0, 3, 10):
        time.sleep(wait)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception as e:  # network errors are retried, then raised
            last = e
    raise last


def read(path: str, default):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write(path: str, data) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--date", default=dt.datetime.now(dt.timezone.utc).date().isoformat())
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    # Any failed set raises, so a partial download never replaces good data.
    groups = get(f"{BASE}/groups")["results"]
    products, rows = {}, {}
    for g in groups:
        gid = g["groupId"]
        products[gid] = get(f"{BASE}/{gid}/products")["results"]
        rows.update(price_rows(get(f"{BASE}/{gid}/prices")["results"]))
        time.sleep(0.2)
    catalog = build_catalog(groups, products, a.date)
    before = read(f"{a.out}/catalog.json", {"cards": []})
    if len(catalog["cards"]) < 0.8 * len(before["cards"]) or not rows:
        print("Catalogue shrank sharply or has no prices; keeping the old data.", file=sys.stderr)
        return 1
    hist = add_day(read(f"{a.out}/prices.json", {"dates": [], "p": {}, "low": {}}), a.date, rows)
    write(f"{a.out}/catalog.json", catalog)
    write(f"{a.out}/prices.json", hist)
    try:
        write(f"{a.out}/meta.json", trim_meta(get(META_URL)))
    except Exception as e:  # optional extra: keep yesterday's
        print(f"Tournament data not updated: {e}", file=sys.stderr)
    print(f"{len(catalog['cards'])} cards, {len(hist['p'])} price series, {len(hist['dates'])} days")
    return 0


if __name__ == "__main__":
    sys.exit(main())
