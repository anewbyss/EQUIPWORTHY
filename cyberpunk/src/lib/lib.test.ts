import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, Catalog, Meta, Prices } from "./types";
import { buildItems, move, movers, priceOf, watchHit } from "./market";
import { buildIndex, partners, synergy, THEMES } from "./synergy";
import { costToFinish, deckTips, fits, oddsAtLeastOne, ramLimits, resolve, roles, ruleErrors, suggest, trioLegends } from "./deck";
import { LESSONS, gigChecks, nextCards } from "./learn";
import { EMPTY, makeBackup, parseBackup, sanitize } from "./store";

const read = <T,>(f: string): T => JSON.parse(readFileSync(new URL(`../../public/data/${f}`, import.meta.url), "utf8"));
const cat = read<Catalog>("catalog.json");
const prices = read<Prices>("prices.json");
const meta = read<Meta>("meta.json");
const cards = new Map(cat.cards.map((c) => [c.id, c]));
const ix = buildIndex(cat.cards);
const get = (id: string): Card => {
  const c = cards.get(id);
  if (!c) throw new Error(`no card ${id}`);
  return c;
};
const themes = (a: string, b: string) => synergy(ix, get(a), get(b)).map((m) => m.theme);

describe("market", () => {
  const p: Prices = {
    dates: ["2026-12-01", "2026-12-17", "2026-12-24", "2026-12-25"],
    p: { "1N": [1, 10, 8, 12], "2N": [5, null, 4, null], "3N": [2, null, null, 4], "4N": [0.1, 0.1, 0.1, 0.2] },
    low: {},
  };
  it("measures moves against the right day", () => {
    expect(move(p, "1N", 1)!.pct).toBeCloseTo(50);
    expect(move(p, "1N", 7)!.pct).toBeCloseTo(20);
  });
  it("gives no move when today or the comparison day has no price", () => {
    expect(move(p, "2N", 1)).toBeNull();
    expect(move(p, "3N", 7)).toBeNull();
    expect(move(p, "nope", 1)).toBeNull();
  });
  it("falls back to the last known price", () => expect(priceOf(p, "2N")).toBe(4));
  it("ignores pennies in movers", () => {
    const items = new Map(["1N", "4N"].map((k) => [k, { key: k, pid: 1, name: k, detail: "", foil: false }]));
    expect(movers(items, p, 1).up.map((m) => m.item.key)).toEqual(["1N"]);
  });
  it("lists every printing, priced or not", () => {
    const pids = new Set([...buildItems(cat, prices).values()].map((i) => i.pid));
    for (const c of cat.cards) for (const pr of c.prints) expect(pids.has(pr.pid)).toBe(true);
  });
  it("checks watch targets at the boundary", () => {
    expect(watchHit({ below: 5 }, 5)).toBe("below");
    expect(watchHit({ above: 5 }, 4.99)).toBeNull();
    expect(watchHit({ below: 5 }, null)).toBeNull();
  });
});

describe("synergy", () => {
  it("finds pairs a player would expect", () => {
    expect(themes("saburo-arasaka-stubborn-patriarch", "minotaur")).toContain("tag:Arasaka");
    expect(themes("viktor-vektor-drop-your-illusions", "mantis-blades")).toContain("tag:Cyberware");
    expect(themes("judy-alvarez-braindance-maestro", "towerfall")).toContain("tag:Braindance");
    expect(themes("trust-no-one", "wakako-okada-peace-and-harmony")).toContain("gig-low");
    expect(themes("kerry-eurodyne-the-last-rockerboy", "dexter-deshawn-off-the-grid")).toContain("gig-high");
    expect(themes("wild-in-the-streets", "corporate-surveillance")).toContain("spent");
    expect(themes("dying-night-v-s-pistol", "v-corporate-exile")).toContain("name");
    expect(themes("panam-palmer-strength-through-family", "synapse-burnout")).toContain("legends-up");
    expect(themes("goro-takemura-vengeful-bodyguard", "corpo-security")).toContain("blocker");
    expect(themes("royce-psycho-on-the-edge", "mantis-blades")).toContain("gear");
  });
  it("skips tags a card only fights against, and penalties", () => {
    expect(themes("johnny-silverhand-never-stop-fighting", "corpo-security")).not.toContain("tag:Corpo");
    expect(themes("take-control", "delamain-cab")).not.toContain("tag:Vehicle");
    expect(ix.wants.get("evelyn-parker-scheming-siren")!.has("gig-high")).toBe(false);
    expect(ix.wants.get("gunpoint-diplomacy")!.has("gig-low")).toBe(false);
    expect(ix.gives.get("valentino-guerrera")!.has("blocker")).toBe(false);
  });
  it("respects the card type a tag asks for", () => {
    expect(themes("saburo-arasaka-stubborn-patriarch", "industrial-assembly")).not.toContain("tag:Arasaka");
  });
  it("reads 'CORPO or GANGER Unit' as Units of either kind", () => {
    expect(ix.tags.get("evelyn-parker-beautiful-enigma")).toEqual(expect.arrayContaining([{ tag: "Corpo", type: "Unit" }, { tag: "Ganger", type: "Unit" }]));
  });
  it("counts 'from your hand or trash' as a trash payoff", () => {
    expect(ix.wants.get("yorinobu-arasaka-steel-dragon")!.has("trash")).toBe(true);
    expect(ix.wants.get("lizzy-wizzy-delicate-weapon")!.has("trash")).toBe(true);
  });
  it("is symmetric and never pairs a card with itself", () => {
    const m = get("minotaur");
    expect(synergy(ix, m, m)).toEqual([]);
    for (const x of partners(ix, m, cat.cards)) expect(synergy(ix, x.card, m).length).toBe(x.matches.length);
  });
  it("has payoffs and enablers for every theme", () => {
    for (const t of THEMES) {
      expect([...ix.wants.values()].filter((s) => s.has(t.id)).length, `${t.id} payoffs`).toBeGreaterThan(0);
      expect([...ix.gives.values()].filter((s) => s.has(t.id)).length, `${t.id} enablers`).toBeGreaterThan(0);
    }
  });
});

describe("decks", () => {
  const legends = ["adam-smasher-ender-of-legends", "saburo-arasaka-stubborn-patriarch", "yorinobu-arasaka-embracing-destruction"];
  const lim = ramLimits(legends.map(get));
  const legal = (n: number) => {
    const out: Record<string, number> = {};
    let left = n;
    for (const c of cat.cards)
      if (left > 0 && c.type !== "Legend" && !c.upcoming && fits(c, lim)) (out[c.id] = Math.min(3, left)), (left -= out[c.id]);
    return out;
  };
  const deck = (c: Record<string, number>, l = legends) => resolve({ id: "x", name: "x", legends: l, cards: c }, cards);

  it("adds RAM per color", () => expect(lim).toEqual({ Red: 4, Green: 2, Blue: 0, Yellow: 0 }));
  it("accepts 40 and 50, rejects 39 and 51", () => {
    expect(ruleErrors(deck(legal(40)))).toEqual([]);
    expect(ruleErrors(deck(legal(50)))).toEqual([]);
    expect(ruleErrors(deck(legal(39)))).toHaveLength(1);
    expect(ruleErrors(deck(legal(51)))).toHaveLength(1);
  });
  it("rejects off-color cards, a 4th copy, unreleased cards and repeated characters", () => {
    expect(ruleErrors(deck({ ...legal(40), towerfall: 1 })).join()).toMatch(/Towerfall needs 4 Blue RAM; your Legends give 0/);
    expect(ruleErrors(deck({ minotaur: 4 })).join()).toMatch(/4 copies/);
    expect(ruleErrors(deck({ "wired-reaver": 1 })).join()).toMatch(/isn't released/);
    expect(ruleErrors(deck({}, ["v-streetkid", "v-corporate-exile", legends[0]])).join()).toMatch(/V is in there twice/);
  });
  it("treats unknown RAM as unknown", () => expect(fits(get("guts-rebecca-s-carnage"), lim)).toBeNull());
  it("skips cards that left the catalogue", () => expect(deck({ gone: 3, minotaur: 1 }, ["gone"]).count).toBe(1));
  it("computes opening-hand odds", () => {
    expect(oddsAtLeastOne(40, 3, 6)).toBeCloseTo(0.3943, 3);
    expect(oddsAtLeastOne(40, 0, 6)).toBe(0);
    expect(oddsAtLeastOne(40, 40, 6)).toBe(1);
  });
  it("suggests only legal, released cards that aren't maxed, with a reason", () => {
    const r = deck({ minotaur: 3 });
    const s = suggest(r, cat.cards, ix, 50);
    expect(s.length).toBeGreaterThan(10);
    for (const x of s) {
      expect(fits(x.card, lim)).toBe(true);
      expect(x.card.id).not.toBe("minotaur");
      expect(x.card.upcoming).toBe(false);
      expect(x.reasons.length + x.fills.length).toBeTruthy();
    }
  });
  it("warns when a payoff has no support", () => {
    const l = ["alt-cunningham-soulkiller-architect", "wakako-okada-peace-and-harmony", "evelyn-parker-beautiful-enigma"];
    const r = deck({ "psycho-squad": 3, "delamain-cab": 3, "modded-kusanagi": 3, "westbrook-netrunner": 3, "mt0d12-flathead": 3 }, l);
    expect(deckTips(r, ix).some((t) => t.title === "Program chain needs support")).toBe(true);
  });
  it("sorts cards into roles", () => {
    expect(roles(get("secondhand-bombus"))).toEqual(["blocker"]);
    expect(roles(get("corpo-security"))).not.toContain("attacker");
    expect(roles(get("wild-in-the-streets"))).toContain("removal");
    expect(roles(get("floor-it"))).toContain("draw");
  });
  it("prices only what is missing", () => {
    const r = deck({ minotaur: 3 }, []);
    expect(costToFinish(r, () => 3, prices)).toEqual({ total: 0, missing: 0, unpriced: 0 });
    expect(costToFinish(r, () => 1, prices).missing).toBe(2);
  });
  it("resolves every tournament trio to 3 legal Legends", () => {
    for (const t of meta.trios) {
      const ids = trioLegends(t.name, cat.cards);
      expect(new Set(ids).size, t.name).toBe(3);
      expect(ruleErrors(deck({}, ids)).join()).not.toMatch(/unique/);
    }
  });
});

describe("saved data", () => {
  it("survives junk", () => {
    for (const j of [null, 3, [], "x", { owned: [], decks: {}, watch: null }]) expect(sanitize(j)).toEqual(EMPTY);
    const s = sanitize({ owned: { "1N": { qty: -2 }, "2F": { qty: 2, paid: "x" }, bad: { qty: 1 } }, decks: [{ id: "a", cards: { q: "3", z: 2 } }, 7] });
    expect(s.owned).toEqual({ "2F": { qty: 2, paid: undefined } });
    expect(s.decks).toEqual([{ id: "a", name: "Untitled deck", legends: [], cards: { z: 2 } }]);
  });
  it("round-trips a backup and refuses other files", () => {
    const s = { ...EMPTY, owned: { "1N": { qty: 2, paid: 3 } }, lessons: { win: true as const } };
    expect(parseBackup(makeBackup(s))).toEqual(s);
    expect(() => parseBackup("{}")).toThrow();
  });
});

describe("learn", () => {
  it("has a valid answer for every question", () => {
    for (const l of LESSONS) for (const q of l.quiz) expect(q.options[q.answer], q.q).toBeTruthy();
  });
  it("quotes the right odds in the tips", () => {
    expect(Math.round(oddsAtLeastOne(40, 3, 6) * 100)).toBe(39);
    expect(Math.round(oddsAtLeastOne(50, 3, 6) * 100)).toBe(32);
  });
  it("reads Gig dice", () => {
    const { cred, checks } = gigChecks([{ sides: 4, value: 1 }, { sides: 6, value: 3 }, { sides: 8, value: 8 }]);
    expect(cred).toBe(12);
    expect(checks.map((c) => c.on)).toEqual([true, true, false, true]);
  });
  it("puts unknown flashcards before known ones", () => {
    const all = ["a", "b", "c"].map((id) => ({ id }));
    expect(nextCards(all, { a: 3, b: 1 }, 2).map((c) => c.id)).toEqual(["c", "b"]);
  });
});
