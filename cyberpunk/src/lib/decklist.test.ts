import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, Catalog } from "./types";
import { deckText, resolve } from "./deck";
import { matchCard, parseLists, toDeck } from "./decklist";

const cat: Catalog = JSON.parse(readFileSync(new URL("../../public/data/catalog.json", import.meta.url), "utf8"));
const cards = new Map(cat.cards.map((c) => [c.id, c]));
const one = (s: string) => {
  const l = parseLists(s, cat.cards)[0]?.lines[0];
  return [l?.qty, l?.card?.id];
};

describe("deck list lines", () => {
  it.each([
    ["3 Floor It", 3, "floor-it"], ["3x Floor It", 3, "floor-it"], ["Floor It x3", 3, "floor-it"], ["2,Floor It", 2, "floor-it"],
    ["Floor It,2", 2, "floor-it"], ["- 2 × floor it", 2, "floor-it"], ["2 Floor It (MS01) 132", 2, "floor-it"], ["3 MS01-080", 3, "maxtac-av"],
    ["3 MaxTac AV [MS01-080]", 3, "maxtac-av"], ["1 V: Streetkid", 1, "v-streetkid"], ["1 V - StreetKid", 1, "v-streetkid"],
    ["2 (Don't Fear) The Reaper", 2, "don-t-fear-the-reaper"], ["2 Don’t Fear The Reaper", 2, "don-t-fear-the-reaper"],
    ["3 6th Street Recruits", 3, "6th-street-recruits"], ["1 Judy Álvarez: Nothing to Doubt", 1, "judy-alvarez-nothing-to-doubt"],
    ["3 Metal Over Meat", 3, "adam-smasher-metal-over-meat"], ["Peace Offering (2)", 2, "peace-offering"],
  ])("reads %s", (s, qty, id) => expect(one(s)).toEqual([qty, id]));

  it("reads a card name that starts with a number and has no quantity", () => expect(one("Legends\n1 Padre\nMain\n6th Street Recruits")).toEqual([1, "padre-man-of-the-cross"]));
  it("corrects small typos and says so", () => expect(matchCard("Memry Relapse", cat.cards)).toMatchObject({ card: { id: "memory-relapse" }, guessed: true }));
  it("asks when a name is ambiguous or unknown", () => {
    const m = matchCard("Judy Alvarez", cat.cards);
    expect(m.card).toBeUndefined();
    expect(m.options).toHaveLength(2);
    expect(matchCard("Lightning Bolt", cat.cards)).toEqual({ options: [] });
  });
  it("uses the section to settle shared names", () => {
    const [d] = parseLists("Legends\n1 Adam Smasher\nMain Deck (40)\n3 Adam Smasher", cat.cards);
    expect(d.lines.map((l) => l.card?.id)).toEqual(["adam-smasher-ender-of-legends", "adam-smasher-metal-over-meat"]);
  });
});

describe("whole lists", () => {
  const make = (name: string, legends: string[], main: Record<string, number>) => deckText(name, resolve({ id: "x", name, legends, cards: main }, cards));
  const A = make("Blue control", ["wakako-okada-peace-and-harmony", "v-corporate-exile", "evelyn-parker-beautiful-enigma"], { towerfall: 3, "floor-it": 2 });
  const B = make("Red rush", ["v-streetkid"], { minotaur: 3 });

  it("round-trips the app's own copy, several decks at once", () => {
    const ds = parseLists(`${A}\n\n${B}`, cat.cards);
    expect(ds.map((d) => d.name)).toEqual(["Blue control", "Red rush"]);
    expect(toDeck(ds[0], {})).toEqual({ legends: ["wakako-okada-peace-and-harmony", "v-corporate-exile", "evelyn-parker-beautiful-enigma"], cards: { "floor-it": 2, towerfall: 3 }, extraLegends: [], unmatched: 0 });
    expect(toDeck(ds[1], {}).cards).toEqual({ minotaur: 3 });
  });
  it("round-trips every released card", () => {
    for (const c of cat.cards.filter((c) => !c.upcoming)) expect(matchCard(c.name, cat.cards.filter((x) => !x.upcoming)).card?.id, c.name).toBe(c.id);
  });
  it("splits on '# name', 'Deck: name' and repeated Legends headings", () => {
    expect(parseLists("# One\n3 Minotaur\nDeck: Two\n3 Floor It", cat.cards).map((d) => d.name)).toEqual(["One", "Two"]);
    expect(parseLists("Legends\n1 V: Streetkid\nMain\n3 Minotaur\nLegends\n1 V: Corporate Exile", cat.cards)).toHaveLength(2);
  });
  it("adds repeated lines together, keeps 3 Legends and reports the rest", () => {
    const [d] = parseLists("1 V: Streetkid\n1 Padre\n1 Saburo Arasaka\n1 River Ward\n2 Minotaur\n1 Minotaur\n2 Lightning Bolt", cat.cards);
    const r = toDeck(d, {});
    expect(r.legends).toHaveLength(3);
    expect(r.extraLegends.map((c: Card) => c.name)).toEqual(["River Ward - Detective on the Hunt"]);
    expect(r.cards).toEqual({ minotaur: 3 });
    expect(r.unmatched).toBe(1);
  });
  it("honors fixes and skips", () => {
    const [d] = parseLists("3 Minotaur\n2 Lightning Bolt\n1 Blah Blah", cat.cards);
    expect(toDeck(d, { 1: cards.get("floor-it")!, 2: null })).toMatchObject({ cards: { minotaur: 3, "floor-it": 2 }, unmatched: 0 });
  });
  it("returns nothing for empty text", () => expect(parseLists(" \n\n", cat.cards)).toEqual([]));
});
