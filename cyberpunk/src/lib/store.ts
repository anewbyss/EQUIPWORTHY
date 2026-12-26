import { useSyncExternalStore } from "react";
import type { Deck, PriceKey } from "./types";
import type { Watch } from "./market";

/** Everything the player saves. One JSON value in localStorage; the prefix keeps it apart from EquipWorthy. */
export interface Saved {
  owned: Record<PriceKey, { qty: number; paid?: number }>;
  watch: Record<PriceKey, Watch>;
  decks: Deck[];
  lessons: Record<string, true>;
  /** Flashcard id → box 0–3; higher boxes come up less often. */
  flash: Record<string, number>;
}

const KEY = "nightledger.v1";
export const EMPTY: Saved = { owned: {}, watch: {}, decks: [], lessons: {}, flash: {} };

const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});
const num = (v: unknown, min = 0) => (typeof v === "number" && Number.isFinite(v) && v >= min ? v : undefined);
const isKey = (k: string) => /^\d+[NF]$/.test(k);

/** Keep what is valid and drop the rest, so a damaged or hand-edited backup can't break the app. */
export function sanitize(raw: unknown): Saved {
  const r = obj(raw);
  const out: Saved = { owned: {}, watch: {}, decks: [], lessons: {}, flash: {} };
  for (const [k, v] of Object.entries(obj(r.owned))) {
    const qty = num(obj(v).qty, 1);
    if (isKey(k) && qty) out.owned[k] = { qty: Math.floor(qty), paid: num(obj(v).paid) };
  }
  for (const [k, v] of Object.entries(obj(r.watch)))
    if (isKey(k)) out.watch[k] = { below: num(obj(v).below), above: num(obj(v).above) };
  for (const d of Array.isArray(r.decks) ? r.decks : []) {
    const x = obj(d);
    if (typeof x.id !== "string") continue;
    const cards: Record<string, number> = {};
    for (const [id, q] of Object.entries(obj(x.cards))) if (num(q, 1)) cards[id] = Math.floor(q);
    out.decks.push({
      id: x.id, name: typeof x.name === "string" ? x.name : "Untitled deck", cards,
      legends: (Array.isArray(x.legends) ? x.legends : []).filter((l): l is string => typeof l === "string").slice(0, 3),
    });
  }
  for (const [k, v] of Object.entries(obj(r.lessons))) if (v === true) out.lessons[k] = true;
  for (const [k, v] of Object.entries(obj(r.flash))) if (num(v) != null) out.flash[k] = Math.min(3, Math.floor(v));
  return out;
}

export function parseBackup(text: string): Saved {
  const j = JSON.parse(text);
  if (obj(j).app !== "night-ledger") throw new Error("not a Night Ledger backup");
  return sanitize(obj(j).data);
}
export const makeBackup = (s: Saved) => JSON.stringify({ app: "night-ledger", version: 1, data: s }, null, 1);

function load(): Saved {
  try {
    const text = localStorage.getItem(KEY);
    if (!text) return EMPTY;
    try {
      return sanitize(JSON.parse(text));
    } catch {
      localStorage.setItem(`${KEY}.damaged`, text); // keep it so it can still be recovered by hand
      return EMPTY;
    }
  } catch {
    return EMPTY; // storage blocked, e.g. by private browsing
  }
}

let state: Saved = typeof localStorage === "undefined" ? EMPTY : load();
let failed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export function update(fn: (s: Saved) => Saved) {
  state = fn(state);
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    failed = false;
  } catch {
    failed = true;
  }
  emit();
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) (state = load()), emit(); // another tab saved
  });

export const useSaved = () => useSyncExternalStore(subscribe, () => state);
export const useSaveFailed = () => useSyncExternalStore(subscribe, () => failed);

const without = <T,>(o: Record<string, T>, k: string) => {
  const { [k]: _drop, ...rest } = o;
  return rest;
};

export const setOwned = (key: PriceKey, qty: number, paid?: number) =>
  update((s) => ({ ...s, owned: qty > 0 ? { ...s.owned, [key]: { qty, paid } } : without(s.owned, key) }));
export const setWatch = (key: PriceKey, w: Watch | null) =>
  update((s) => ({ ...s, watch: w ? { ...s.watch, [key]: w } : without(s.watch, key) }));
export const finishLesson = (id: string) => update((s) => ({ ...s, lessons: { ...s.lessons, [id]: true } }));
export const setBox = (id: string, box: number) => update((s) => ({ ...s, flash: { ...s.flash, [id]: Math.max(0, Math.min(3, box)) } }));
export const saveDeck = (d: Deck) =>
  update((s) => ({ ...s, decks: s.decks.some((x) => x.id === d.id) ? s.decks.map((x) => (x.id === d.id ? d : x)) : [...s.decks, d] }));
export const removeDeck = (id: string) => update((s) => ({ ...s, decks: s.decks.filter((d) => d.id !== id) }));
export const newDeck = (name: string, legends: string[] = []): Deck => ({ id: Math.random().toString(36).slice(2, 10), name, legends, cards: {} });
