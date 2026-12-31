import { readFileSync } from "node:fs";
import { describe as group, expect, it } from "vitest";
import type { Card } from "./types";
import { RATIO, SURE, describe, match, pack, sure, unpack, type Pixels } from "./scan";

const load = (f: string) => JSON.parse(readFileSync(new URL(`../../public/data/${f}.json`, import.meta.url), "utf8"));
const cards: Card[] = load("catalog").cards;

/** A made-up card face: a patchwork of random colors that differs by seed. */
const face = (seed: number) => (u: number, v: number) => [0, 1, 2].map((c) => {
  const n = Math.sin(Math.floor(u * 6) * 12.99 + Math.floor(v * 8) * 78.23 + c * 37.7 + seed * 4.13) * 43758.5;
  return 30 + 200 * (n - Math.floor(n));
});
/** Put it in a 300 x 400 picture with a plain background. */
function photo(f: ReturnType<typeof face> | null, { x = 150, y = 200, h = 328, tilt = 0, dim = 1 } = {}): Pixels {
  const data = new Uint8ClampedArray(300 * 400 * 4), w = h * RATIO, c = Math.cos(tilt), s = Math.sin(tilt);
  for (let j = 0; j < 400; j++) for (let i = 0; i < 300; i++) {
    const dx = i - x, dy = j - y, u = (dx * c + dy * s) / w + 0.5, v = (dy * c - dx * s) / h + 0.5;
    const rgb = f && u >= 0 && u < 1 && v >= 0 && v < 1 ? f(u, v) : [90, 80, 70];
    data.set([...rgb.map((n) => n * dim), 255], (j * 300 + i) * 4);
  }
  return { data, width: 300, height: 400 };
}
const guess = { x: 150, y: 200, w: 328 * RATIO, h: 328, tilt: 0 };
const prints = pack(Array.from({ length: 30 }, (_, n) => [n + 1, describe(photo(face(n + 1)), guess)!]));
const owner = (pid: number) => `${pid}`;

group("card scanner", () => {
  it("has a fingerprint for nearly every printing, all the same size", () => {
    const got = unpack(load("scan"));
    const have = new Set(got.map(([p]) => p));
    const missing = cards.filter((c) => !c.upcoming).flatMap((c) => c.prints).filter((p) => !have.has(p.pid));
    expect(missing.length).toBeLessThanOrEqual(2); // pictures TCGplayer doesn't have
    expect(new Set(got.map(([, v]) => v.length))).toEqual(new Set([420]));
  });
  it("finds a card that is off center, tilted and dim", () => {
    for (const n of [3, 11, 24]) {
      const hits = match(photo(face(n), { x: 159, y: 192, h: 310, tilt: 0.06, dim: 0.45 }), prints, guess);
      expect(hits[0].pid).toBe(n);
      expect(sure(hits, owner)).toBe(true);
    }
  });
  it("finds a small card anywhere in a photo", () => {
    expect(match(photo(face(7), { x: 95, y: 260, h: 190 }), prints, guess, true)[0].pid).toBe(7);
  });
  it("isn't sure about an empty table", () => expect(sure(match(photo(null), prints, guess), owner)).toBe(false));
  it("compares with the next different card, not another printing of the same one", () => {
    const hits = [{ pid: 1, score: 0.9 }, { pid: 2, score: 0.89 }, { pid: 3, score: SURE.score - 0.2 }];
    expect(sure(hits, (p) => (p < 3 ? "same" : "other"))).toBe(true);
    expect(sure(hits, owner)).toBe(false);
  });
});
