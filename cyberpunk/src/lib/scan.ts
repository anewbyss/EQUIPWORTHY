/**
 * Card scanner. A picture is boiled down to a small fingerprint (coarse light and color, with
 * overall brightness taken out) and compared with one for every printing. It all runs on the
 * device: no picture is sent anywhere. scripts/cyberpunk/build_scan.py makes the fingerprints.
 */
export const RATIO = 63 / 88;
const W = 14, H = 20, CW = 7, CH = 10, EDGE = 0.04;
const LUM = W * H, SIZE = LUM + 2 * CW * CH;

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
/** Where the card sits in a picture: center, width and height in pixels, and tilt in radians. */
export interface Pose { x: number; y: number; w: number; h: number; tilt: number }
export interface Hit { pid: number; score: number }
export interface Prints { pids: number[]; vecs: Float32Array }

function center(v: Float32Array, from: number, to: number) {
  let m = 0;
  for (let i = from; i < to; i++) m += v[i];
  m /= to - from;
  for (let i = from; i < to; i++) v[i] -= m;
}
function scale(v: Float32Array, from: number, to: number) {
  let n = 0;
  for (let i = from; i < to; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = from; i < to; i++) v[i] /= n;
}

const rgb = new Float32Array(LUM * 3), lum = new Float32Array(LUM);
/** Fingerprint of the card at `pose`. Null when it hangs too far out of the picture. */
export function describe(im: Pixels, pose: Pose): Float32Array | null {
  const { data, width, height } = im, cos = Math.cos(pose.tilt), sin = Math.sin(pose.tilt);
  const span = 1 - 2 * EDGE;
  let out = 0;
  // Average a small grid of points per cell. More points when the picture is large.
  const n = Math.max(2, Math.min(5, Math.round((pose.w / W) * 0.8)));
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (EDGE + (span * (cx + (i + 0.5) / n)) / W - 0.5) * pose.w, v = (EDGE + (span * (cy + (j + 0.5) / n)) / H - 0.5) * pose.h;
      let px = Math.floor(pose.x + u * cos - v * sin), py = Math.floor(pose.y + u * sin + v * cos);
      if (px < 0 || py < 0 || px >= width || py >= height) { out++; px = Math.max(0, Math.min(width - 1, px)); py = Math.max(0, Math.min(height - 1, py)); }
      const k = (py * width + px) * 4;
      r += data[k]; g += data[k + 1]; b += data[k + 2];
    }
    const k = cy * W + cx, nn = n * n;
    rgb[k * 3] = r / nn; rgb[k * 3 + 1] = g / nn; rgb[k * 3 + 2] = b / nn;
    lum[k] = (r + 2 * g + b) / (4 * nn);
  }
  if (out > LUM * n * n * 0.06) return null;
  const f = new Float32Array(SIZE);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, y - 3); j < Math.min(H, y + 4); j++) for (let i = Math.max(0, x - 3); i < Math.min(W, x + 4); i++) { s += lum[j * W + i]; c++; }
    f[y * W + x] = lum[y * W + x] - (0.7 * s) / c;
  }
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    let r = 0, b = 0;
    for (const k of [2 * y * W + 2 * x, 2 * y * W + 2 * x + 1, (2 * y + 1) * W + 2 * x, (2 * y + 1) * W + 2 * x + 1]) { r += rgb[k * 3] - lum[k]; b += rgb[k * 3 + 2] - lum[k]; }
    f[LUM + y * CW + x] = r / 4; f[LUM + CW * CH + y * CW + x] = b / 4;
  }
  center(f, 0, LUM); scale(f, 0, LUM);
  center(f, LUM, LUM + CW * CH); center(f, LUM + CW * CH, SIZE); scale(f, LUM, SIZE);
  return f;
}

/** Light counts for more than color, because lamps change color. */
const PART = [0.65, 0.35];
export function pack(list: [number, Float32Array][]): Prints {
  const vecs = new Float32Array(list.length * SIZE);
  list.forEach(([, v], n) => {
    const c = v.slice();
    scale(c, 0, LUM); scale(c, LUM, SIZE);
    for (let i = 0; i < SIZE; i++) c[i] *= PART[i < LUM ? 0 : 1];
    vecs.set(c, n * SIZE);
  });
  return { pids: list.map(([p]) => p), vecs };
}
export const unpack = (raw: Record<string, string>): [number, Float32Array][] =>
  Object.entries(raw).map(([pid, b]) => [+pid, Float32Array.from(atob(b), (c) => (c.charCodeAt(0) << 24) >> 24)]);

function dot(f: Float32Array, p: Prints, n: number) {
  let s = 0;
  for (let i = 0, k = n * SIZE; i < SIZE; i++, k++) s += f[i] * p.vecs[k];
  return s;
}

/**
 * Find the card in a picture. `guess` is where it should be; `loose` searches a wider range of
 * sizes and places, for photos taken without the on-screen frame. Best match first, 1 is perfect.
 */
export function match(im: Pixels, prints: Prints, guess: Pose, loose = false): Hit[] {
  const total = prints.pids.length;
  if (!total) return [];
  const best = new Float32Array(total).fill(-1);
  const tries: { pose: Pose; score: number }[] = [];
  const sizes = loose ? [0.4, 0.48, 0.57, 0.68, 0.8, 0.92, 1.04, 1.2] : [0.82, 0.91, 1, 1.1];
  for (const s of sizes) {
    const w = guess.w * s, h = guess.h * s;
    const step = w * 0.075, nx = loose ? Math.ceil(Math.max(0, im.width - w) / 2 / step) : 2, ny = loose ? Math.ceil(Math.max(0, im.height - h) / 2 / step) : 2;
    for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) {
      const pose = { x: guess.x + i * step, y: guess.y + j * step, w, h, tilt: guess.tilt };
      const f = describe(im, pose);
      if (!f) continue;
      let top = -1;
      for (let n = 0; n < total; n++) { const d = dot(f, prints, n); if (d > best[n]) best[n] = d; if (d > top) top = d; }
      tries.push({ pose, score: top });
    }
  }
  // Then nudge the most promising places and sizes, against the most promising cards only.
  const cards = [...best.keys()].sort((a, b) => best[b] - best[a]).slice(0, 24);
  const rate = (pose: Pose) => {
    const f = describe(im, pose);
    let top = -1;
    if (f) for (const n of cards) { const d = dot(f, prints, n); if (d > best[n]) best[n] = d; if (d > top) top = d; }
    return top;
  };
  for (const t of tries.sort((a, b) => b.score - a.score).slice(0, 4)) {
    let { pose, score } = t;
    for (let step = 1; step > 0.2; step *= 0.6) for (let round = 0; round < 2; round++) {
      const d = pose.w * 0.04 * step, a = 0.07 * step, z = 1 + 0.05 * step;
      let moved = false;
      for (const p of [{ x: pose.x + d }, { x: pose.x - d }, { y: pose.y + d }, { y: pose.y - d }, { tilt: pose.tilt + a }, { tilt: pose.tilt - a }, { w: pose.w * z }, { w: pose.w / z }, { h: pose.h * z }, { h: pose.h / z }]) {
        const next = { ...pose, ...p }, r = rate(next);
        if (r > score) (score = r), (pose = next), (moved = true);
      }
      if (!moved) break;
    }
  }
  return cards.map((n) => ({ pid: prints.pids[n], score: best[n] })).sort((a, b) => b.score - a.score);
}

/** How good a match must be to name the card, tuned on simulated photos with blur, tilt and glare. */
export const SURE = { score: 0.6, gap: 0.06 };
export function sure(hits: Hit[], cardOf: (pid: number) => string | undefined): boolean {
  const top = hits[0], next = top && hits.find((h) => cardOf(h.pid) !== cardOf(top.pid));
  return !!top && top.score > SURE.score && top.score - (next?.score ?? 0) > SURE.gap;
}
