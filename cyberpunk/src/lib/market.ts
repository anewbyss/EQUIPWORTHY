import type { Card, Catalog, Prices, PriceKey } from "./types";

const DAY = 86_400_000;

export interface Item {
  key: PriceKey;
  pid: number;
  name: string;
  /** Set, number, rarity, variant and finish in one line. */
  detail: string;
  card?: Card;
  foil: boolean;
}

/** Every priced thing (printing + finish, and sealed products), by price key. */
export function buildItems(cat: Catalog, prices: Prices): Map<PriceKey, Item> {
  const sets = new Map(cat.sets.map((s) => [s.id, s.name]));
  const items = new Map<PriceKey, Item>();
  const add = (pid: number, name: string, detail: string, card?: Card) => {
    const keys = [`${pid}N`, `${pid}F`].filter((k) => prices.p[k]);
    // Not priced yet: still listed once so it can be owned or watched.
    for (const key of keys.length ? keys : [`${pid}N`]) {
      const foil = key.endsWith("F");
      items.set(key, { key, pid, name, card, foil, detail: foil ? `${detail} · Foil` : detail });
    }
  };
  for (const c of cat.cards)
    for (const p of c.prints)
      add(p.pid, c.name, [sets.get(p.set), p.num && `#${p.num}`, p.rarity, p.variant].filter(Boolean).join(" · "), c);
  for (const s of cat.sealed) add(s.pid, s.name, sets.get(s.set) ?? "Sealed");
  return items;
}

export function cardKeys(card: Card, prices: Prices): PriceKey[] {
  return card.prints.flatMap((p) => [`${p.pid}N`, `${p.pid}F`].filter((k) => prices.p[k]));
}

/** Latest known market price, however old. */
export function priceOf(prices: Prices, key: PriceKey): number | null {
  const s = prices.p[key];
  if (!s) return null;
  for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i];
  return null;
}

export function cheapest(card: Card, prices: Prices): { key: PriceKey; price: number } | null {
  let best: { key: PriceKey; price: number } | null = null;
  for (const key of cardKeys(card, prices)) {
    const price = priceOf(prices, key);
    if (price != null && (!best || price < best.price)) best = { key, price };
  }
  return best;
}

/** The printing whose art to show: the cheapest or the most expensive, out of `prints` when given. */
export function artPrint(card: Card, prices: Prices, dear: boolean, prints = card.prints): { key: PriceKey; pid: number; price: number } | null {
  let best: { key: PriceKey; pid: number; price: number } | null = null;
  for (const { pid } of prints) for (const key of [`${pid}N`, `${pid}F`]) {
    const price = priceOf(prices, key);
    if (price != null && (!best || (dear ? price > best.price : price < best.price))) best = { key, pid, price };
  }
  return best;
}

export interface Move { from: number; to: number; pct: number }

/**
 * Change over `days`, ending on the latest day in the feed. Needs a price today and one
 * close to the target day (within 1 day for daily moves, 3 for longer), otherwise null.
 */
export function move(prices: Prices, key: PriceKey, days: number): Move | null {
  const s = prices.p[key];
  const last = prices.dates.length - 1;
  const to = s?.[last];
  if (!s || to == null) return null;
  const target = Date.parse(prices.dates[last]) - days * DAY;
  const slack = days <= 1 ? 1 : 3;
  for (let i = last - 1; i >= 0; i--) {
    const t = Date.parse(prices.dates[i]);
    if (t > target) continue;
    if (target - t > slack * DAY) return null;
    const from = s[i];
    if (from) return { from, to, pct: ((to - from) / from) * 100 };
  }
  return null;
}

export interface Mover extends Move { item: Item }

/** Biggest risers and fallers. Small dollar moves are dropped so $0.10 → $0.20 is not news. */
export function movers(items: Map<PriceKey, Item>, prices: Prices, days: number, minPrice = 1): { up: Mover[]; down: Mover[] } {
  const all: Mover[] = [];
  for (const item of items.values()) {
    const m = move(prices, item.key, days);
    if (m && Math.max(m.from, m.to) >= minPrice && Math.abs(m.to - m.from) >= 0.25) all.push({ ...m, item });
  }
  all.sort((a, b) => b.pct - a.pct);
  return { up: all.filter((m) => m.pct > 0), down: all.filter((m) => m.pct < 0).reverse() };
}

export function series(prices: Prices, key: PriceKey): [string, number][] {
  return (prices.p[key] ?? []).flatMap((v, i): [string, number][] => (v == null ? [] : [[prices.dates[i], v]]));
}

export const daysOld = (date: string, now = Date.now()) => Math.floor((now - Date.parse(date)) / DAY);

export const usd = (n: number | null | undefined) =>
  n == null ? "–" : n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;

export interface Watch { below?: number; above?: number }
export function watchHit(w: Watch, price: number | null): "below" | "above" | null {
  if (price == null) return null;
  if (w.below != null && price <= w.below) return "below";
  if (w.above != null && price >= w.above) return "above";
  return null;
}
