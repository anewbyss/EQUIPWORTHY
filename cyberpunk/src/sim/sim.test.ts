import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card } from "../lib/types";
import { ruleErrors } from "../lib/deck";
import { buildIndex, rulesText } from "../lib/synergy";
import { Game, rng, type Inst, type Request } from "./engine";
import { FX } from "./cards";
import { add, autoGame, emptyTally, interval, pick, replay, rivals, setup, unknownCards } from "./play";

const load = (f: string) => JSON.parse(readFileSync(new URL(`../../public/data/${f}.json`, import.meta.url), "utf8"));
const list: Card[] = load("catalog").cards;
const cards = new Map(list.map((c) => [c.id, c]));
const field = rivals(load("meta"), cards, buildIndex(list));
const decks = field.map((x) => setup(x.name, x.r));
const card = (id: string) => { const c = cards.get(id); if (!c) throw new Error(id); return c; };

let current: Game;
/** A bare table: chosen Legends, twenty filler cards each, first player 0. */
function table(l0: string[] = [], l1: string[] = []) {
  const main = Array.from({ length: 20 }, () => card("ruthless-lowlife"));
  const g = new Game([{ name: "You", legends: l0.map(card), main }, { name: "Rival", legends: l1.map(card), main }], 1, 0);
  current = g;
  let uid = 1000;
  const mk = (id: string, owner: number): Inst => ({ uid: uid++, card: card(id), owner, spent: false, up: true, lag: false, gear: [], host: null, t: {}, marks: [{}, {}] });
  const unit = (p: number, id: string, over: Partial<Inst> = {}) => { const i = { ...mk(id, p), ...over }; g.ps[p].field.push(i); return i; };
  const gear = (h: Inst, id: string) => { const i = mk(id, h.owner); i.host = h; h.gear.push(i); return i; };
  const hand = (p: number, id: string) => { const i = mk(id, p); g.ps[p].hand.push(i); return i; };
  const money = (p: number, n: number) => { for (let k = 0; k < n; k++) g.ps[p].eddies.push(mk("ruthless-lowlife", p)); };
  const gigs = (p: number, ...v: [number, number][]) => { g.ps[p].gigs = v.map(([sides, value]) => ({ id: uid++, sides, value })); };
  return { g, mk, unit, gear, hand, money, gigs };
}
/** Run a piece of the game, answering by label (first match), otherwise as the computer would. */
function drive(gen: Generator<Request, unknown, number[]>, ...want: string[]) {
  const asked: Request[] = [];
  const all = (function* () { yield* gen; yield* current.settle(); })(); // then whatever that set off
  let s = all.next();
  while (!s.done) {
    const q: Request = s.value;
    asked.push(q);
    const n = want.length ? q.opts.findIndex((o) => o.label.includes(want[0])) : -1;
    if (n >= 0) want.shift();
    s = all.next(n >= 0 ? [n] : pick(q, "veteran", () => 0.5));
  }
  expect(want).toEqual([]);
  return asked;
}

describe("coverage", () => {
  it("knows every released card with rules text", () => {
    const missing = list.filter((c) => !c.upcoming && rulesText(c).trim() && !FX[c.id]).map((c) => c.id);
    expect(missing).toEqual([]);
  });
  it("has no effects for cards that don't exist", () => {
    expect(Object.keys(FX).filter((id) => !cards.has(id))).toEqual([]);
  });
  it("reports cards from a newer set", () => {
    const novel = { ...card("minotaur"), id: "brand-new" };
    expect(unknownCards({ legends: [], main: [{ card: novel, qty: 1 }], count: 1 }).map((c) => c.id)).toEqual(["brand-new"]);
  });
});

describe("opponents", () => {
  it("are legal decks", () => {
    expect(field.length).toBeGreaterThanOrEqual(6);
    for (const x of field) { expect(ruleErrors(x.r)).toEqual([]); expect(x.r.count).toBe(40); }
  });
  it("still exist without tournament data", () => expect(rivals(null, cards, buildIndex(list)).length).toBe(3));
});

describe("whole games", () => {
  it("finish, keep every card and die, and never exceed the dice", () => {
    for (let seed = 1; seed <= 160; seed++) {
      const a = decks[seed % decks.length], b = decks[(seed * 3 + 1) % decks.length];
      const g = new Game([a, b], seed), rand = rng(seed), run = g.run();
      // Half the games are played almost at random, to reach odd corners.
      let s = run.next(), n = 0;
      while (!s.done) {
        const q = s.value;
        expect(q.opts.length).toBeGreaterThan(0);
        expect(g.ps[0].gigs.length + g.ps[1].gigs.length + g.ps[0].fixer.length + g.ps[1].fixer.length).toBe(12);
        s = run.next(pick(q, seed % 2 ? "veteran" : "rookie", rand));
        if (++n > 20000) throw new Error(`seed ${seed} runs on`);
      }
      expect(g.over).toBeTruthy();
      for (const p of g.ps) for (const d of p.gigs) { expect(d.value).toBeGreaterThanOrEqual(1); expect(d.value).toBeLessThanOrEqual(d.sides); }
      const all = g.ps.flatMap((p) => [...p.deck, ...p.hand, ...p.eddies, ...p.trash, ...p.removed, ...[...p.field, ...p.legends].flatMap((i) => [i, ...i.gear])]);
      // A Program can be mid-resolution when somebody decks out, hence one missing at most.
      expect(new Set(all.map((i) => i.uid)).size).toBe(all.length);
      expect(all.length).toBeGreaterThanOrEqual(84);
    }
  }, 60_000);
  it("play out the same for the same seed", () => {
    expect(autoGame([decks[0], decks[1]], 7)).toEqual(autoGame([decks[0], decks[1]], 7));
  });
  it("reward better play", () => {
    let wins = 0;
    for (let s = 1; s <= 120; s++) wins += autoGame([decks[s % 4], decks[s % 4]], s, ["veteran", "rookie"]).winner === 0 ? 1 : 0;
    expect(wins).toBeGreaterThan(80);
  }, 60_000);
  it("can be replayed, undone and resumed", () => {
    const start = { decks: [decks[0], decks[1]] as [typeof decks[0], typeof decks[0]], seed: 5, level: "veteran" as const, first: 0 };
    const answers: number[][] = [];
    const seen: string[] = [];
    for (let k = 0; k < 25; k++) {
      const t = replay(start, answers);
      if (!t.ask) break;
      seen.push(JSON.stringify([t.ask, t.game.log]));
      answers.push(pick(t.ask, "veteran", () => 0.5));
    }
    const back = replay(start, answers.slice(0, 10));
    expect(JSON.stringify([back.ask, back.game.log])).toBe(seen[10]);
    expect(replay(start, [[999]]).used).toBe(0); // a broken save stops at the last good answer
  });
});

describe("rules", () => {
  it("the first player starts with two spent Legends, and the d20 comes last", () => {
    const { g } = table(["v-corporate-exile", "jackie-welles-pour-one-out-for-me", "padre-man-of-the-cross"], ["v-corporate-exile", "jackie-welles-pour-one-out-for-me", "padre-man-of-the-cross"]);
    const run = g.run();
    let s = run.next(), die: Request | null = null;
    while (!s.done && s.value.kind !== "main") { const q = s.value; if (q.prompt.includes("Gig die")) die = q; s = run.next(pick(q, "veteran", () => 0.5)); }
    expect(g.ps[0].legends.filter((l) => l.spent).length).toBe(2);
    expect(g.ps[0].hand.length).toBe(7);
    expect(die!.opts.map((o) => o.label)).toEqual(["d4", "d6", "d8", "d10", "d12"]);
  });
  it("the stronger Unit wins, and a tie defeats both", () => {
    const { g, unit } = table();
    const a = unit(0, "minotaur"), b = unit(1, "ruthless-lowlife", { spent: true });
    drive(g.attack(0, a));
    expect(g.ps[1].trash).toContain(b);
    expect(g.ps[0].field).toContain(a);
    expect(a.spent).toBe(true);
    const c = unit(0, "ruthless-lowlife"), d = unit(1, "ruthless-lowlife", { spent: true });
    drive(g.attack(0, c));
    expect(g.ps[0].trash).toContain(c);
    expect(g.ps[1].trash).toContain(d);
  });
  it("Units steal one Gig, plus one per 10 power, and none at 0 power", () => {
    const { g, unit, gigs } = table();
    const u = unit(0, "minotaur");
    gigs(1, [4, 1], [6, 2], [8, 3]);
    u.t.pow = 10 - g.power(u);
    drive(g.attack(0, u));
    expect(g.ps[0].gigs.length).toBe(2);
    u.spent = false; u.t.pow = -50;
    drive(g.attack(0, u));
    expect(g.ps[0].gigs.length).toBe(2);
  });
  it("a Blocker takes the hit and no Gig is stolen", () => {
    const { g, unit, gigs } = table();
    const u = unit(0, "minotaur"), b = unit(1, "secondhand-bombus");
    gigs(1, [6, 3]);
    drive(g.attack(0, u), "Block with");
    expect(g.ps[1].gigs.length).toBe(1);
    expect(g.ps[1].trash).toContain(b);
  });
  it("Lag stops attacks unless something grants Adrenaline", () => {
    const { g, unit, gigs, gear } = table();
    gigs(1, [6, 3], [8, 2]);
    const u = unit(0, "minotaur", { lag: true });
    expect(g.targets(u)).toEqual([]);
    gear(u, "adrenaline-converter"); // two Gigs behind
    expect(g.targets(u)).toEqual([null]);
  });
  it("Gear goes where its Unit goes", () => {
    const { g, unit, gear } = table();
    const u = unit(0, "modded-kusanagi"), x = gear(u, "mantis-blades");
    g.leave(u, "hand");
    expect(g.ps[0].hand).toEqual(expect.arrayContaining([u, x]));
  });
  it("a Go Solo Legend that leaves the field is removed from the game", () => {
    const { g, unit } = table();
    const l = unit(0, "goro-takemura-hands-unclean");
    drive(g.defeat(l));
    expect(g.ps[0].removed).toContain(l);
    expect(g.ps[0].trash).not.toContain(l);
  });
  it("Overtime starts after the last player's seventh turn", () => {
    const { g } = table();
    g.ps[0].turns = 7; g.ps[1].turns = 6;
    expect(g.overtime).toBe(false);
    g.ps[0].turns = 8; g.ps[1].turns = 7; g.active = 0;
    expect(g.overtime).toBe(true);
  });
  it("only one Legend can be Called per turn", () => {
    const { g, money } = table(["v-corporate-exile", "padre-man-of-the-cross", "adam-smasher-ender-of-legends"]);
    money(0, 5);
    drive(g.call(0));
    drive(g.call(0));
    expect(g.ps[0].legends.filter((l) => l.up).length).toBe(1);
  });
  it("never names a face-down Legend when you choose one blind", () => {
    const { g, unit } = table(["v-corporate-exile", "padre-man-of-the-cross", "adam-smasher-ender-of-legends"]);
    const asked = drive(g.defeat(unit(0, "t-bug-amateur-philosopher")));
    expect(asked[0].opts.map((o) => o.label)).toEqual(["Face-down Legend 1", "Face-down Legend 2", "Face-down Legend 3"]);
  });
});

describe("card effects", () => {
  const play = (t: ReturnType<typeof table>, id: string, ...want: string[]) => { const i = t.hand(0, id); return drive(t.g.playFrom(0, i, t.g.ps[0].hand, true), ...want); };
  it("Floor It weakens and draws", () => {
    const t = table(), u = t.unit(1, "minotaur"), before = t.g.power(u);
    play(t, "floor-it");
    expect(t.g.power(u)).toBe(before - 1);
    expect(t.g.ps[0].hand.length).toBe(1);
  });
  it("Towerfall does both halves only when behind on Street Cred", () => {
    const t = table();
    t.unit(1, "ruthless-lowlife");
    t.gigs(1, [6, 5]);
    play(t, "towerfall");
    expect(t.g.ps[1].field.length).toBe(0);
    const s = table(), u = s.unit(1, "ruthless-lowlife");
    s.gigs(0, [6, 5]);
    play(s, "towerfall", "-5 power");
    expect(s.g.ps[1].field).toContain(u);
    expect(s.g.power(u)).toBe(0);
  });
  it("Alt's discount stops at 1 and lasts for one Program", () => {
    const t = table();
    t.gigs(0, [4, 1], [6, 1], [8, 1], [10, 1]);
    const alt = t.mk("alt-cunningham-soulkiller-architect", 0);
    drive(FX[alt.card.id].acts![0].run(t.g, alt, 0));
    const p = t.hand(0, "memory-relapse");
    expect(t.g.price(0, p)).toBe(1);
    play(t, "industrial-assembly");
    expect(t.g.price(0, p)).toBe(card("memory-relapse").cost);
  });
  it("Hanako draws once per pair, and three of a kind is one pair", () => {
    const t = table();
    t.gigs(0, [4, 2], [6, 2], [8, 2], [10, 7], [12, 7]);
    expect(t.g.pairs(0)).toBe(2);
  });
  it("V Roamer can't raise a Gig past its sides", () => {
    const t = table(), v = t.unit(0, "v-roamer-of-the-badlands");
    t.gigs(1, [6, 4]);
    const asked = drive(t.g.steal(v, 1));
    expect(asked[asked.length - 1].opts.map((o) => o.label)).toEqual(["4", "5", "6"]);
  });
  it("Deadman Transmitter saves its Unit once", () => {
    const t = table(), u = t.unit(0, "minotaur");
    t.gear(u, "deadman-transmitter");
    drive(t.g.defeat(u));
    expect(t.g.ps[0].field).toContain(u);
    drive(t.g.defeat(u));
    expect(t.g.ps[0].field).not.toContain(u);
  });
  it("Sandevistan readies its Unit at the end of the turn", () => {
    const t = table(), u = t.unit(0, "minotaur", { spent: true }), x = t.gear(u, "sandevistan");
    drive(FX.sandevistan.end!(t.g, x, 0));
    expect(u.spent).toBe(false);
  });
  it("Memory Relapse keeps a Unit from readying", () => {
    const t = table(), u = t.unit(1, "minotaur");
    play(t, "memory-relapse");
    t.g.ready(u);
    expect(u.spent).toBe(true);
  });
  it("Yorinobu plays a cheap Unit that can attack Units but not Gigs", () => {
    const t = table();
    t.hand(0, "ruthless-lowlife");
    const foe = t.unit(1, "ruthless-lowlife", { spent: true });
    t.gigs(1, [6, 3]);
    play(t, "yorinobu-arasaka-steel-dragon", "Ruthless Lowlife");
    const u = t.g.ps[0].field.find((x) => x.card.id === "ruthless-lowlife")!;
    expect(t.g.targets(u)).toEqual([foe]);
  });
  it("Reboot Optics cancels the attacker's kill", () => {
    const t = table(), a = t.unit(0, "minotaur"), d = t.unit(1, "ruthless-lowlife", { spent: true });
    t.money(1, 6);
    t.hand(1, "reboot-optics");
    drive(t.g.attack(0, a), "Reboot Optics");
    expect(t.g.ps[1].field).toContain(d);
  });
});

describe("cards that were easy to get wrong", () => {
  const play = (t: ReturnType<typeof table>, id: string) => drive(t.g.playFrom(0, t.hand(0, id), t.g.ps[0].hand, true));
  it("Appetite for Destruction waits for the chosen Unit to win by 3 or more", () => {
    const t = table(), u = t.unit(0, "minotaur"), other = t.unit(0, "secondhand-bombus", { lag: true });
    t.gigs(1, [6, 3], [8, 5]);
    play(t, "appetite-for-destruction");
    t.unit(1, "octant", { spent: true });
    drive(t.g.attack(0, u)); // 9 against 8: too close
    expect(t.g.ps[0].gigs.length).toBe(0);
    t.unit(1, "ruthless-lowlife", { spent: true });
    u.spent = false;
    drive(t.g.attack(0, u), "Ruthless Lowlife");
    expect(t.g.ps[0].gigs.length).toBe(1);
    expect(other.t.appetite).toBeUndefined();
  });
  it("Safety Override trades with the next Unit that beats yours", () => {
    const t = table(), mine = t.unit(0, "ruthless-lowlife"), foe = t.unit(1, "minotaur", { spent: true });
    play(t, "safety-override");
    drive(t.g.attack(0, mine));
    expect(t.g.ps[0].trash).toContain(mine);
    expect(t.g.ps[1].trash).toContain(foe);
  });
  it("Take Control lowers what a Unit steals all turn", () => {
    const t = table(), u = t.unit(1, "octant");
    play(t, "take-control");
    expect(t.g.steals(u)).toBe(0);
    expect(t.g.ps[0].hand.length).toBe(1); // a Drone, so draw 1
  });
  it("Panam must discard when she attacks, even to draw nothing", () => {
    const t = table(), u = t.unit(0, "panam-palmer-strength-through-family");
    t.gigs(1, [6, 3]); t.hand(0, "minotaur");
    drive(t.g.attack(0, u));
    expect(t.g.ps[0].hand.length).toBe(0);
  });
  it("Yorinobu draws when a rival Arasaka Unit is defeated, once a turn", () => {
    const t = table();
    t.unit(0, "yorinobu-arasaka-steel-dragon");
    drive(t.g.defeat(t.unit(1, "minotaur")));
    drive(t.g.defeat(t.unit(1, "minotaur")));
    expect(t.g.ps[0].hand.length).toBe(1);
  });
});

describe("Zetatech Faceplate with Gorilla Arms", () => {
  const start = () => {
    const t = table(), u = t.unit(0, "swordwise-huscle");
    t.gear(u, "zetatech-faceplate"); t.gear(u, "gorilla-arms");
    t.gigs(0, [8, 5]); t.gigs(1, [6, 3], [10, 5]);
    return { t, u };
  };
  const text = (t: ReturnType<typeof table>) => t.g.log.map((l) => l.text);
  it("adjusting first opens up a second steal", () => {
    const { t, u } = start();
    drive(t.g.attack(0, u), "Your d8 at 5", "4", "d6 at 3");
    const log = text(t);
    const at = (s: string) => log.findIndex((l) => l.includes(s));
    expect(at("from 5 to 4")).toBeGreaterThanOrEqual(0);
    expect(at("from 5 to 4")).toBeLessThan(at("steals a d6"));
    expect(at("steals a d6")).toBeLessThan(at("steals a d10"));
    expect(t.g.ps[0].gigs.length).toBe(3);
  });
  it("without the adjustment, the last Gig shares a value and stays put", () => {
    const { t, u } = start();
    u.gear.shift();
    drive(t.g.attack(0, u), "d6 at 3");
    expect(t.g.ps[1].gigs.map((d) => d.value)).toEqual([5]);
  });
  it("a block still allows the adjustment but stops Gorilla Arms", () => {
    const { t, u } = start();
    t.unit(1, "secondhand-bombus");
    drive(t.g.attack(0, u), "Your d8 at 5", "4", "Block with");
    expect(t.g.ps[0].gigs.map((d) => d.value)).toEqual([4]);
    expect(t.g.ps[1].gigs.length).toBe(2);
  });
});

describe("official timing rules", () => {
  const log = (t: ReturnType<typeof table>) => t.g.log.map((l) => l.text).join("\n");
  it("you order \"when spent\" and Attack effects, and all finish before the rival reacts", () => {
    for (const first of ["Dying Night", "Zetatech Faceplate"]) {
      const t = table(), u = t.unit(0, "minotaur");
      t.gear(u, "zetatech-faceplate"); t.gear(u, "dying-night-v-s-pistol");
      t.gigs(0, [8, 5]); t.gigs(1, [6, 3]); t.unit(1, "secondhand-bombus");
      const asked = drive(t.g.attack(0, u), first);
      const order = asked.findIndex((q) => q.prompt.includes("Which goes first"));
      expect(asked[order].opts.map((o) => o.label.split(":")[0])).toEqual(["Zetatech Faceplate", expect.stringContaining("Dying Night")]);
      expect(order).toBeLessThan(asked.findIndex((q) => q.kind === "react"));
      expect(asked[order + 1].prompt).toBe(first === "Dying Night" ? "Choose a Gig to decrease" : "Choose a Gig to adjust");
    }
  });
  it("what a payment sets off waits for the ability", () => {
    const t = table(["hanako-arasaka-daughter-of-the-emperor"]), h = t.g.ps[0].legends[0];
    h.up = true; t.gear(h, "netwatch-netdriver");
    t.gigs(0, [4, 2]); t.gigs(1, [6, 6]);
    const use = (t.g as unknown as { abilities: (p: number, q: boolean) => unknown[]; use: (p: number, a: unknown) => ReturnType<Game["settle"]> });
    t.g.log = [];
    drive(use.use(0, use.abilities(0, false)[0]));
    expect(log(t)).toMatch(/swap[^]*draw 1/);
  });
  it("two stolen Gigs move together, and each one counts", () => {
    const t = table(), v = t.unit(0, "v-roamer-of-the-badlands");
    t.gear(v, "gorilla-arms"); v.t.pow = 1; // 10 power
    t.gigs(1, [6, 1], [8, 2], [10, 7]);
    const asked = drive(t.g.attack(0, v), "d6 at 1", "d8 at 2", "Gorilla Arms");
    expect(log(t)).toMatch(/steals a d6[^\n]*\n[^\n]*steals a d8/);
    expect(asked.filter((q) => q.prompt.startsWith("Raise the stolen")).length).toBe(3);
    expect(t.g.ps[1].gigs.length).toBe(0);
  });
  it("a second Blocker can take over", () => {
    const t = table(), u = t.unit(0, "minotaur"), a = t.unit(1, "secondhand-bombus"), b = t.unit(1, "augmented-negotiators");
    t.gigs(1, [6, 3]);
    drive(t.g.attack(0, u), "Block with Secondhand Bombus", "Block with Augmented Negotiators");
    expect([a.spent, t.g.ps[1].field.includes(a), t.g.ps[1].field.includes(b)]).toEqual([true, true, false]);
  });
  it("a Unit with 0 power defeats nothing, even on a tie", () => {
    const t = table(), a = t.unit(0, "minotaur"), b = t.unit(1, "minotaur", { spent: true });
    a.t.pow = b.t.pow = -50;
    drive(t.g.attack(0, a));
    expect([t.g.ps[0].field.length, t.g.ps[1].field.length]).toEqual([1, 1]);
  });
  it("having no Gigs is not an even Street Cred", () => {
    const { g, gigs } = table();
    expect(g.even(0)).toBe(false);
    gigs(0, [4, 2]);
    expect(g.even(0)).toBe(true);
  });
  it("a Legend can pay 1 towards its own Go Solo, and arrives ready", () => {
    const t = table(["v-corporate-exile"]), l = t.g.ps[0].legends[0];
    l.up = true; t.money(0, 4);
    drive(t.g.goSolo(0, l));
    expect([l.spent, l.lag, t.g.ps[0].eddies.every((e) => e.spent), t.g.ps[0].field.includes(l)]).toEqual([false, false, true, true]);
  });
  it("a defeated Legend leaves the game, but its Gear goes to the trash", () => {
    const t = table(), l = t.unit(0, "goro-takemura-hands-unclean"), x = t.gear(l, "mantis-blades");
    drive(t.g.defeat(l));
    expect([t.g.ps[0].removed, t.g.ps[0].trash]).toEqual([[l], [x]]);
  });
  it("Yorinobu mourns himself", () => {
    const t = table();
    drive(t.g.defeat(t.unit(0, "yorinobu-arasaka-steel-dragon")));
    expect(t.g.ps[0].hand.length).toBe(1);
  });
  it("Take Control also lowers what effects steal", () => {
    const t = table(), u = t.unit(0, "minotaur");
    t.gear(u, "gorilla-arms"); u.t.fewer = 1; u.t.pow = 10 - t.g.power(u);
    t.gigs(1, [6, 1], [8, 2]);
    drive(t.g.attack(0, u));
    expect(t.g.ps[0].gigs.length).toBe(1);
  });
  it("Cyberpsychosis only counts fights and steals after it's played", () => {
    const t = table(), u = t.unit(0, "minotaur");
    t.gear(u, "mantis-blades"); t.gigs(1, [6, 3], [8, 4], [10, 2]);
    drive(t.g.attack(0, u));
    u.t.doomed = 1;
    expect(u.t.caught).toBeUndefined();
    u.spent = false;
    drive(t.g.attack(0, u));
    expect(u.t.caught).toBe(1);
  });
  it("Programs can be played with nothing to aim at, but the computer won't", () => {
    const t = table(), c = t.hand(0, "detonate");
    expect([t.g.playable(0, c), t.g.want(0, c)]).toEqual([true, -1]);
  });
});

describe("win rates", () => {
  it("tally and give a sensible range", () => {
    const t = [{ winner: 0, first: 0, turns: 6, why: "" }, { winner: 1, first: 1, turns: 8, why: "" }].reduce(add, emptyTally());
    expect(t).toEqual({ games: 2, wins: 1, firstGames: 1, firstWins: 1, turns: 14 });
    const [lo, hi] = interval(50, 100);
    expect(lo).toBeCloseTo(0.404, 2); expect(hi).toBeCloseTo(0.596, 2);
    expect(interval(0, 0)).toEqual([0, 1]);
  });
});
