export type CardType = "Legend" | "Unit" | "Program" | "Gear";
export type Color = "Red" | "Blue" | "Green" | "Yellow";
export const COLORS: Color[] = ["Red", "Blue", "Green", "Yellow"];
export const TYPES: CardType[] = ["Legend", "Unit", "Program", "Gear"];

export interface Print {
  pid: number;
  set: number;
  num: string;
  rarity: string;
  variant: string;
}

export interface Card {
  id: string;
  /** "Character - Subtitle" for named characters, otherwise just the name. */
  name: string;
  type: CardType;
  color: Color | null;
  /** null when not printed (most Legends) or not known yet. */
  cost: number | null;
  power: number | null;
  ram: number | null;
  sell: boolean;
  tags: string[];
  text: string;
  upcoming: boolean;
  prints: Print[];
}

export interface CardSet { id: number; name: string; date: string }
export interface Sealed { pid: number; set: number; name: string }
export interface Catalog { updated: string; sets: CardSet[]; cards: Card[]; sealed: Sealed[] }

/** Price key: product id + "N" (normal) or "F" (foil). */
export type PriceKey = string;
export interface Prices {
  dates: string[];
  p: Record<PriceKey, (number | null)[]>;
  low: Record<PriceKey, number>;
}

export interface Trio { name: string; decks: number; top8: number; wins: number; colors: string[]; url: string }
export interface Meta { source: string; url: string; date: string; decks: number; trios: Trio[] }

export interface Deck {
  id: string;
  name: string;
  legends: string[];
  cards: Record<string, number>;
}
