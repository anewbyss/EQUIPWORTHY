import type { Game, Gen, Gig, Inst } from "./engine";
import { cost, tag } from "./engine";

/** What each card does. Keys are card ids; a released card with rules text but no entry fails a test. */
export interface Act {
  text: string;
  cost: number | ((g: Game, p: number) => number);
  spend: boolean;
  quick?: boolean;
  ok?: (g: Game, me: Inst, p: number) => boolean;
  run: (g: Game, me: Inst, p: number) => Gen;
  ai: (g: Game, me: Inst, p: number) => number;
}
type Hook = (g: Game, me: Inst, p: number) => Gen;
export interface Fx {
  play?: Hook; attack?: Hook; call?: Hook; end?: Hook; blocks?: Hook; won?: Hook;
  defeated?: (g: Game, me: Inst, p: number, host?: Inst) => Gen;
  spent?: (g: Game, me: Inst, p: number, host: Inst) => Gen;
  stole?: (g: Game, me: Inst, p: number, gig: Gig) => Gen;
  acts?: Act[];
  /** Whether it can be played now (it has a target, for example). */
  can?: (g: Game, p: number) => boolean;
  /** How much the computer wants to play it. */
  ai?: (g: Game, p: number) => number;
  /** Extra power the computer should expect when attacking. */
  expect?: (g: Game, me: Inst, p: number) => number;
}

// ---------- shared pieces ----------
const foes = (g: Game, p: number) => g.ps[1 - p].field;
const own = (g: Game, p: number) => g.ps[p].field;
const pow = (i: Inst, n: number) => { i.t.pow = (i.t.pow ?? 0) + n; };
const best = (g: Game, list: Inst[]) => Math.max(0, ...list.map((i) => g.worth(i)));
const gearOf = (g: Game, p: number) => g.hosts(p).flatMap((h) => h.gear);

function* killOne(g: Game, p: number, list: Inst[], optional = false): Gen<boolean> {
  const t = yield* g.card(p, "Choose a Unit to defeat", list, (i) => (i.owner === p ? -1 : 1) * g.worth(i), optional);
  return t ? yield* g.defeat(t) : false;
}
function* buryOne(g: Game, p: number, list: Inst[]): Gen {
  const t = yield* g.card(p, "Choose a Unit to put on the bottom of the deck", list, (i) => g.worth(i));
  if (t) g.bury(t);
}
function* spendOne(g: Game, p: number, list: Inst[]): Gen<Inst | undefined> {
  const t = yield* g.card(p, "Choose a rival Unit to spend", list, (i) => g.worth(i) * (i.spent ? 0.2 : 1));
  if (t) yield* g.spend(t);
  return t;
}
function* boost(g: Game, p: number, n: number, list = own(g, p)): Gen<Inst | undefined> {
  const t = yield* g.card(p, `Give +${n} power to`, list, (i) => g.power(i) + (i.spent && g.atk?.att !== i ? 0 : 5) + (g.atk?.target === i ? 20 : 0));
  if (t) pow(t, n);
  return t;
}
function* weaken(g: Game, p: number, n: number): Gen {
  const t = yield* g.card(p, `Give -${n} power to`, foes(g, p), (i) => g.worth(i) + (g.atk?.att === i ? 50 : 0));
  if (t) pow(t, -n);
}
/** Look at the top cards, keep some, put the rest on the bottom. */
function* dig(g: Game, p: number, n: number, max: number, ok: (i: Inst) => boolean, min = 0): Gen {
  const top = g.ps[p].deck.splice(0, n);
  const got = yield* g.choose(p, `Top ${n} cards: take up to ${max}`, top.filter(ok), (i) => i.card.name, (i) => g.keep(p, i.card) + 5, min, max, (i) => i.uid);
  for (const i of got) g.toHand(i);
  g.toBottom(p, top.filter((i) => !got.includes(i)));
  if (got.length) g.say(p, `${g.who(p)} takes ${got.length} from the top of the deck.`);
}
function* fromTrash(g: Game, p: number, pool: Inst[], what: string, optional = false): Gen<Inst | undefined> {
  const x = yield* g.card(p, `Take ${what} from your trash`, pool.filter((i) => g.ps[p].trash.includes(i)), (i) => g.keep(p, i.card), optional);
  if (x) { g.take(g.ps[p].trash, x); g.toHand(x); g.say(p, `${g.who(p)} takes back ${x.card.name}.`); }
  return x;
}
function* drawOrBust(g: Game, p: number, first: { label: string; score: number; run: () => Gen }): Gen {
  const m = yield* g.mode(p, "Choose one", [first, { label: "Draw 1", score: 5 }]);
  if (m === 0) yield* first.run();
  else g.draw(p);
}
/** Worth of a Quick card that saves the defender from the current attack. */
const rescue = (g: Game, p: number, works: boolean) => (g.atk && g.atk.p !== p && works ? g.threat() - 4 : -1);
const margin = (g: Game) => (g.atk?.target ? g.versus(g.atk.att, g.atk.target) - g.versus(g.atk.target, g.atk.att) : 99);
const noTurnAttack = (i: Inst, p: number) => { i.marks[p].noAtk = 1; };
const isUnitCard = (i: Inst) => i.card.type === "Unit";
const change = (down: number, up: number, text: string, mine = false): Act => ({
  text, cost: 0, spend: true, ok: (g, _m, p) => g.ps[p].gigs.length + (mine ? 0 : g.ps[1 - p].gigs.length) > 0,
  run: function* (g, _m, p) { yield* g.bump(p, down, up, mine); },
  // Paying for cards comes first, so this waits until little else is affordable.
  ai: (g, _m, p) => (g.ps[p].likes.high + g.ps[p].likes.low + g.ps[p].likes.exact > 0 ? 9 : 1),
});

export const FX: Record<string, Fx> = {
  // ---------- Units ----------
  "chrome-fang": { *play(g, _m, p) { g.ps[p].guard.fang = 1; } },
  "minotaur": { *play(g, _m, p) { if (g.aheadCred(p)) yield* killOne(g, p, foes(g, p).filter((u) => g.power(u) <= 5)); } },
  "ruthless-lowlife": {},
  "swordwise-huscle": { *attack(g, me, p) { if (g.power(me) >= 5) g.draw(p); } },
  "corpo-security": {},
  "field-operator": { *play(g, _m, p) { if (g.even(p)) g.draw(p); } },
  "goro-takemura-losing-his-way": {
    *attack(g, me, p) { if (g.ps[p].legends.every((l) => l.up)) pow(me, 5); },
    expect: (g, _m, p) => (g.ps[p].legends.every((l) => l.up) ? 5 : 0),
  },
  "maxtac-av": { *play(g, _m, p) { yield* g.swap(p, true); } },
  "misty-olszewski-mender-of-broken-spirits": {
    *end(g, _m, p) {
      const deck = g.ps[p].deck;
      if (!deck.length) return;
      const types = ["Unit", "Program", "Gear"];
      const n = (t: string) => deck.filter((c) => c.card.type === t).length;
      const [t] = yield* g.choose(p, "Misty: name the type of your top card", types, String, (x) => n(x));
      const top = deck.shift()!;
      g.say(p, `Misty reveals ${top.card.name}.`);
      if (top.card.type === t) { g.toHand(top); g.readyEddies(p, 1); } else g.toTrash(top);
    },
  },
  "adam-smasher-metal-over-meat": {
    *play(g, me) { for (const u of g.ps.flatMap((s) => [...s.field])) if (u !== me) yield* g.defeat(u); },
    ai: (g, p) => 20 + foes(g, p).reduce((n, u) => n + g.worth(u), 0) - own(g, p).reduce((n, u) => n + g.worth(u), 0),
  },
  "dexter-deshawn-one-last-chance": {
    *play(g, _m, p) { yield* g.bump(p, 1, 1); }, *attack(g, _m, p) { yield* g.bump(p, 1, 1); },
    *defeated(g, _m, p) { if (Math.abs(g.cred(0) - g.cred(1)) >= 10) g.draw(p, 2); },
  },
  "heywood-ripperdoc": {
    *play(g, _m, p) {
      const x = yield* g.card(p, "Defeat a Gear?", [...gearOf(g, 1 - p), ...gearOf(g, p)], (i) => (i.owner === p ? -5 : 3 + cost(i)), true);
      if (x) { yield* g.defeatGear(x); if (g.hasValue(p, cost(x))) g.draw(p); }
    },
  },
  "offduty-malfini": { *play(g, me, p) { yield* g.spend(me); yield* spendOne(g, p, foes(g, p)); } },
  "secondhand-bombus": {},
  "t-bug-amateur-philosopher": {
    *defeated(g, _m, p) {
      if (!g.canCallFree(p)) return;
      const l = yield* g.card(p, "T-Bug: Call one of your face-down Legends for free?", g.ps[p].legends.filter((x) => !x.up), () => 5, true);
      if (l) yield* g.call(p, { free: true, which: l });
    },
  },
  "delamain-cab": { *end(g, me, p) { if (me.t.stole) g.readyEddies(p, 1); } },
  "evelyn-parker-scheming-siren": { *attack(g, _m, p) { g.draw(p); if (g.aheadCred(p)) yield* g.discard(p); } },
  "mt0d12-flathead": {},
  "6th-street-recruits": {},
  "alt-cunningham-mother-of-daemons": {},
  "animals-wrecker": {},
  "augmented-negotiators": { *blocks(g, _m, p) { yield* g.discard(1 - p); } },
  "caliber-totentanz-s-top-dog": {
    *play(g, _m, p) { yield* killOne(g, p, foes(g, p).filter((u) => cost(u) <= 2)); },
    *defeated(g, _m, p) { const [d] = yield* g.discard(1 - p); if (d && g.hasValue(p, cost(d))) yield* g.discard(1 - p); },
  },
  "delamain-rideshare-ai": { *play(g, _m, p) { g.draw(p, 2); } },
  "el-sombreron-la-venganza-lenta": {
    *attack(g, me, p) {
      const top = g.ps[p].gigs.filter((x) => x.value === x.sides);
      if (g.money(p) < 2 || !top.length) return;
      const [x] = yield* g.choose(p, "Pay 2 Eddies to gain power equal to a max Gig?", top, (d) => `d${d.sides}: +${d.value}`, (d) => d.value, 0);
      if (x) { yield* g.pay(p, 2); pow(me, x.value); }
    },
  },
  "gilded-maton": {
    *play(g, _m, p) {
      const prey = foes(g, p).filter((u) => cost(u) <= 3), mine = gearOf(g, p);
      if (!mine.length) return;
      const x = yield* g.card(p, "Defeat one of your Gear to defeat a rival Unit?", mine, (i) => best(g, prey) - cost(i) - 3, true);
      if (x) { yield* g.defeatGear(x); yield* killOne(g, p, prey); }
    },
  },
  "hacked-corpo": { *play(g, _m, p) { yield* fromTrash(g, p, g.mill(p, 3).filter((i) => i.card.type === "Program"), "a Program"); } },
  "hanako-arasaka-in-a-gilded-cage": { *play(g, _m, p) { yield* dig(g, p, 4, 4, (i) => g.hasValue(p, cost(i))); } },
  "jacked-in-voodoo-boy": {},
  "jackie-welles-ride-or-die-choom": {
    *attack(g, me, p) { pow(me, 2 * g.ps[p].gigs.filter((x) => x.value % 2 === 0).length); },
    *defeated(g, _m, p) { g.draw(p, g.ps[p].gigs.filter((x) => x.value % 2 === 1).length); },
    expect: (g, _m, p) => 2 * g.ps[p].gigs.filter((x) => x.value % 2 === 0).length,
  },
  "japantown-jonin": { *play(g, _m, p) { yield* boost(g, p, 2); } },
  "johnny-silverhand-never-stop-fighting": { *won(g, me) { if (!me.t.encore) { me.t.encore = 1; g.ready(me); } } },
  "judy-alvarez-nothing-to-doubt": {
    acts: [{
      text: "reveal your top card; play it free or take it", cost: 1, spend: true, ok: (g, _m, p) => g.ps[p].deck.length > 0, ai: () => 14,
      *run(g, _m, p) {
        const top = g.ps[p].deck.shift();
        if (!top) return;
        g.say(p, `Judy reveals ${top.card.name}.`);
        if (g.playable(p, top) && (yield* g.yes(p, `Play ${top.card.name} for free?`, g.aimless(p, top) ? -1 : 5))) yield* g.resolve(p, top);
        else g.toHand(top);
      },
    }],
  },
  "kerry-eurodyne-the-last-rockerboy": { acts: [{ text: "draw 2", cost: 0, spend: true, ok: (g, _m, p) => g.big(p) > 0, ai: () => 16, *run(g, _m, p) { if (g.big(p)) g.draw(p, 2); } }] },
  "la-llorona-ghost-of-the-past": { *blocks(g, _m, p) { yield* g.bump(p, 0, 3); } },
  "lizzy-wizzy-delicate-weapon": {
    *play(g, _m, p) {
      const { hand, trash } = g.ps[p];
      const x = yield* g.card(p, "Play a Program with cost 3 or less for free?", [...hand, ...trash].filter((i) => i.card.type === "Program" && cost(i) <= 3 && g.playable(p, i)), (i) => g.want(p, i) ?? 5, true);
      if (x) yield* g.playFrom(p, x, hand.includes(x) ? hand : trash, true, { after: "bottom" });
    },
  },
  "maelstrom-goons": { *stole(g, me, p) { if (me.gear.length) yield* g.discard(1 - p); } },
  "maelstrom-zealots": {},
  "maman-brigitte-spirit-of-death": {
    *play(g, _m, p) {
      const prey = foes(g, p).filter((u) => !u.gear.length);
      if (!prey.length) return;
      const d = yield* g.discard(p, 2, { optional: true, ok: (i) => i.card.type === "Program", prompt: "Discard 2 Programs to bottom-deck a rival Unit?", value: best(g, prey) + 3 });
      if (d.length) yield* buryOne(g, p, prey);
    },
  },
  "maxtac-heavy": {},
  "maxtac-squadron": { *end(g, me, p) { if (me.spent) { const l = yield* g.card(p, "Ready a Legend", g.legendsAll(p).filter((x) => x.spent), (x) => (own(g, p).includes(x) ? 5 : 3)); if (l) g.ready(l); } } },
  "maxtac-suppression-team": {},
  "meredith-stout-stone-cold-corpo": {},
  "modded-kusanagi": { *end(g, me) { g.leave(me, "hand"); }, ai: (g, p) => (g.ps[1 - p].gigs.length ? 20 : 1) },
  "modded-muramasa": { *end(g, me, p) { if (g.behindCred(p)) g.ready(me); } },
  "mox-inciters": { *play(g, _m, p) { const t = yield* g.card(p, "Choose a rival Unit that must attack next turn", foes(g, p), (i) => 20 - g.power(i)); if (t) t.marks[p].must = 1; } },
  "nadia-fighting-through-grief": {},
  "octant": {},
  "pacifica-netrunner": { *play(g, _m, p) { if (g.even(p)) { const t = yield* g.card(p, "Choose a rival Unit that can't ready", foes(g, p), (i) => g.worth(i) * (i.spent ? 1 : 0.1)); if (t) t.marks[p].noReady = 1; } } },
  "panam-palmer-strength-through-family": {
    *attack(g, _m, p) {
      const n = g.legendsAll(p).length;
      if ((yield* g.discard(p)).length) g.draw(p, n);
    },
  },
  "pepe-najarro-working-doubles": { *attack(g, _m, p) { if (g.pairs(p)) for (const l of g.ps[p].legends.filter((x) => x.spent && x.up && tag(x, "Merc")).slice(0, 2)) g.ready(l); } },
  "placide-voodoo-sentinel": { play: placide, attack: placide },
  "riding-nomad": {},
  "rita-wheeler-no-stupid-questions": { *spent(g, me, p) { if (!me.t.asked) { me.t.asked = 1; g.draw(p); yield* g.discard(p); } } },
  "rogue-amendiares-queen-of-the-afterlife": {
    acts: [{
      text: "a rival Unit loses power equal to hers", cost: 2, spend: true, quick: true, ok: (g, _m, p) => foes(g, p).length > 0,
      *run(g, me, p) { yield* weaken(g, p, g.power(me)); },
      ai: (g, me, p) => rescue(g, p, g.atk?.target ? margin(g) >= 0 && margin(g) < g.power(me) : g.power(g.atk?.att ?? me) <= g.power(me)),
    }],
  },
  "royce-don-t-call-me-simon": { *play(g, _m, p) { const n = g.aheadCred(p) ? 3 : 2; yield* killOne(g, p, foes(g, p).filter((u) => g.power(u) <= n)); } },
  "sandayu-oda-hanako-s-guardian": { *play(g, _m, p) { for (let k = g.pairs(p); k > 0; k--) yield* spendOne(g, p, foes(g, p).filter((u) => !u.spent)); } },
  "saul-bright-stormrider": { *end(g, _m, p) { for (const u of yield* g.choose(p, "Ready up to 3 Units", own(g, p).filter((x) => x.spent), (i) => i.card.name, (i) => g.worth(i), 0, 3, (i) => i.uid)) g.ready(u); } },
  "screw-lovelorn-fool": { *defeated(g, me, p) { yield* fromTrash(g, p, g.ps[p].trash.filter((i) => isUnitCard(i) && i !== me), "a Unit"); } },
  "sketchy-ripper": { *attack(g, _m, p) { yield* dig(g, p, 3, 1, (i) => i.card.type === "Gear"); } },
  "trauma-team-operatives": {},
  "tyger-s-whisper": { *play(g, _m, p) { if (g.canCallFree(p) && (yield* g.yes(p, "Call a Legend for free?", 5))) yield* g.call(p, { free: true }); } },
  "v-roamer-of-the-badlands": {
    *stole(g, _m, p, gig) {
      const vals = Array.from({ length: Math.min(5, gig.sides - gig.value) + 1 }, (_, k) => gig.value + k);
      const [v] = yield* g.choose(p, `Raise the stolen d${gig.sides} (now ${gig.value}) to`, vals, String, (x) => x);
      yield* g.setGig(p, p, gig, v);
    },
    *end(g, _m, p) { if (g.big(p) >= 2) g.draw(p); },
  },
  "valentino-guerrera": {},
  "valentino-street-racer": { *play(g, me, p) { const t = yield* g.card(p, "Give Adrenaline to", own(g, p).filter((u) => u !== me && cost(u) <= 5), (u) => (u.lag && !u.spent ? g.power(u) + 5 : 0)); if (t) t.t.adren = 1; } },
  "viktor-vektor-drop-your-illusions": {},
  "viktor-vektor-you-might-feel-a-little-pinch": {
    *play(g, me, p) {
      const hosts = own(g, p).filter((u) => u !== me);
      if (!hosts.length) return;
      const x = yield* g.card(p, "Play a Cyberware Gear from your trash", g.ps[p].trash.filter((i) => i.card.type === "Gear" && tag(i, "Cyberware") && cost(i) <= 2), (i) => 5 + (i.card.power ?? 0));
      if (x) yield* g.playFrom(p, x, g.ps[p].trash, true, { hosts });
    },
  },
  "westbrook-netrunner": { *play(g, _m, p) { g.ps[p].guard.westbrook = 1; } },
  "wraith-marauders": { *stole(g, me, p, gig) { const t = yield* g.card(p, "Ready a Unit", own(g, p).filter((u) => u !== me && u.spent && g.power(u) === gig.value), (u) => g.worth(u)); if (t) g.ready(t); } },
  "yorinobu-arasaka-steel-dragon": {
    *play(g, _m, p) {
      const { hand, trash } = g.ps[p];
      const x = yield* g.card(p, "Play a Unit with cost 4 or less for free?", [...hand, ...trash].filter((i) => isUnitCard(i) && cost(i) <= 4), (i) => cost(i) + 5, true);
      if (x) yield* g.playFrom(p, x, hand.includes(x) ? hand : trash, true, { hitUnits: true });
    },
  },

  // ---------- Programs ----------
  "industrial-assembly": { *play(g, _m, p) { yield* g.bump(p, 0, 4); if (g.big(p)) g.draw(p); }, ai: (g, p) => (g.ps[p].gigs.length ? 14 : -1) },
  "over-the-edge": {
    can: (g, p) => g.ps[p].gigs.some((x) => x.sides === 20) && foes(g, p).length > 0,
    *play(g, _m, p) { const v = Math.max(0, ...g.ps[p].gigs.filter((x) => x.sides === 20).map((x) => x.value)); yield* killOne(g, p, g.ps.flatMap((s) => s.field).filter((u) => g.power(u) <= v)); },
    ai: (g, p) => { const v = Math.max(0, ...g.ps[p].gigs.filter((x) => x.sides === 20).map((x) => x.value)); return best(g, foes(g, p).filter((u) => g.power(u) <= v)) + 8 || -1; },
  },
  "shattered-memories": {
    *play(g, _m, p) {
      let n = 0;
      for (const q of [p, 1 - p]) { const h = g.ps[q].hand.splice(0); n += h.length; h.forEach((i) => g.toTrash(i)); g.say(q, `${g.who(q)} discards ${h.length}.`); }
      for (const q of [p, 1 - p]) if (yield* g.yes(q, "Draw 5?", g.ps[q].deck.length > 8 ? 5 : -1)) g.draw(q, 5);
      if (g.hasValue(p, n)) g.draw(p, 2);
    },
    ai: (g, p) => (g.ps[p].hand.length <= 2 && g.ps[p].deck.length > 10 ? 18 : -1),
  },
  "corporate-surveillance": { can: (g, p) => foes(g, p).some((u) => cost(u) <= 4), *play(g, _m, p) { yield* spendOne(g, p, foes(g, p).filter((u) => cost(u) <= 4)); }, ai: (g, p) => tapValue(g, p, (u) => cost(u) <= 4) },
  "afterparty-at-lizzie-s": { *play(g, _m, p) { yield* g.bump(p, 1, 1); if (g.distinct(p) >= 2) g.draw(p); }, ai: (g, p) => (g.distinct(p) >= 2 ? 14 : 2) },
  "floor-it": { can: (g, p) => foes(g, p).length > 0, *play(g, _m, p) { yield* weaken(g, p, 1); g.draw(p); }, ai: (g, p) => (g.atk && g.atk.p !== p ? 6 + (g.atk.target && margin(g) === 0 ? g.threat() : 0) : 7) },
  "reboot-optics": { *play(g, _m, p) { g.ps[p].t.shield = 1; }, ai: (g, p) => rescue(g, p, !!g.atk?.target && !g.ps[p].t.shield && margin(g) >= 0) },
  "don-t-fear-the-reaper": {
    *play(g, _m, p) { for (const u of [...foes(g, p)]) yield* g.spend(u); yield* killOne(g, p, g.ps.flatMap((s) => s.field).filter((u) => u.spent)); },
    can: (g, p) => foes(g, p).length > 0, ai: (g, p) => 10 + best(g, foes(g, p)) + foes(g, p).length * 3,
  },
  "all-is-lost": { *play(g, _m, p) { yield* fromTrash(g, p, g.mill(p, 3).filter(isUnitCard), "a Unit"); }, ai: (g, p) => (g.ps[p].deck.length > 8 ? 13 : -1) },
  "appetite-for-destruction": { can: (g, p) => own(g, p).length > 0, *play(g, _m, p) { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => g.power(u) + (u.spent || u.lag ? 0 : 20)); if (t) t.t.appetite = (t.t.appetite ?? 0) + 1; }, ai: (g, p) => (own(g, p).some((u) => !u.spent && !u.lag && foes(g, p).some((f) => f.spent && g.power(u) - g.power(f) >= 3)) ? 40 : -1) },
  "bonnie-and-clyde": {
    can: (g, p) => foes(g, p).some((u) => g.power(u) <= 4),
    *play(g, _m, p) { const small = () => foes(g, p).filter((u) => g.power(u) <= 4); const two = g.behindGigs(p); yield* killOne(g, p, small()); if (two) yield* killOne(g, p, small(), true); },
    ai: (g, p) => 8 + best(g, foes(g, p).filter((u) => g.power(u) <= 4)),
  },
  "bootleg-black-sapphire-show": {
    *play(g, _m, p) {
      const top = g.ps[p].deck.shift();
      if (top) { g.ps[p].eddies.push(top); g.say(p, `${g.who(p)} sells the top card of the deck.`); }
      const v = g.ps[p].gigs.map((x) => x.value % 2);
      if (v.includes(0) && v.includes(1)) g.draw(p, 2);
    },
    ai: () => 15,
  },
  "carnage-at-the-colosseum": {
    can: (g, p) => preyBelow(g, p).length > 0, *play(g, _m, p) { yield* killOne(g, p, preyBelow(g, p)); }, ai: (g, p) => 8 + best(g, preyBelow(g, p)),
  },
  "chrome-reverie": {
    can: (g, p) => foes(g, p).length > 0,
    *play(g, _m, p) { const t = yield* g.card(p, "Choose a rival Unit that can't attack", foes(g, p), (i) => g.worth(i)); if (t) noTurnAttack(t, p); if (g.mins(p) && g.canCallFree(p) && (yield* g.yes(p, "Call a Legend for free?", 5))) yield* g.call(p, { free: true }); },
    ai: (g, p) => 4 + best(g, foes(g, p)),
  },
  "cyberpsychosis": {
    can: (g) => g.ps.some((s) => s.field.some((u) => u.gear.length)),
    *play(g, _m, p) { const t = yield* g.card(p, "Choose an equipped Unit", g.ps.flatMap((s) => s.field).filter((u) => u.gear.length), (u) => (u.owner === p ? 20 + u.gear.length * 3 + (u.spent || u.lag ? 0 : 10) + (g.atk?.target === u ? 30 : 0) : 1)); if (t) { pow(t, 3 * t.gear.length); t.t.doomed = p + 1; } },
    ai: (g, p) => (g.atk ? rescue(g, p, !!g.atk.target?.gear.length && margin(g) < 3 * g.atk.target.gear.length) : g.ps[p].gigs.length === 6 && own(g, p).some((u) => u.gear.length && !u.spent && !u.lag) ? 30 : -1),
  },
  "detonate": { can: (g, p) => gearOf(g, 1 - p).some((x) => (x.card.power ?? 0) <= 2), *play(g, _m, p) { const t = yield* g.card(p, "Defeat a rival Gear", gearOf(g, 1 - p).filter((x) => (x.card.power ?? 0) <= 2), (x) => cost(x) + (g.atk?.att === x.host ? 5 : 0)); if (t) yield* g.defeatGear(t); }, ai: () => 9 },
  "fool-on-the-hill": {
    *play(g, _m, p) {
      const top = g.ps[p].deck.splice(0, 2);
      const names = top.map((i) => i.card.name).join(" and ");
      g.say(p, `${g.who(p)} reveals ${names}.`);
      const gain = top.reduce((n, i) => n + g.keep(p, i.card), 0);
      const m = yield* g.mode(1 - p, `Fool on the Hill: ${g.who(p)} revealed ${names}. Which happens?`, [{ label: "They keep both", score: 16 - gain }, { label: "Trash both; they draw 2", score: 1 }]);
      if (m === 0) top.forEach((i) => g.toHand(i));
      else { top.forEach((i) => g.toTrash(i)); g.draw(p, 2); }
    },
    ai: (g, p) => (g.ps[p].deck.length > 8 ? 15 : -1),
  },
  "gunpoint-diplomacy": {
    can: (g, p) => own(g, p).length > 0,
    *play(g, _m, p) {
      const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => g.power(u) + (u.spent || u.lag ? 0 : 10));
      if (!t) return;
      const m = g.behindCred(p) ? yield* g.mode(1 - p, `Choose what ${t.card.name} gets`, [{ label: "It may attack ready Units", score: 1 }, { label: "+3 power", score: 2 }]) : 2;
      if (m !== 1) t.t.hitReady = 1;
      if (m !== 0) pow(t, 3);
    },
    ai: (g, p) => (own(g, p).some((u) => !u.spent && !u.lag) && foes(g, p).some((u) => !u.spent) ? 17 : -1),
  },
  "les-elemens": { can: (g, p) => foes(g, p).length > 0, *play(g, _m, p) { const low = Math.min(...foes(g, p).map((u) => g.power(u))); yield* buryOne(g, p, foes(g, p).filter((u) => g.power(u) === low)); }, ai: (g, p) => (foes(g, p).length === 1 ? 12 + best(g, foes(g, p)) : 10) },
  "live-with-the-aftermath": {
    can: (g, p) => foes(g, p).length > 0,
    *play(g, _m, p) { for (const q of [p, 1 - p]) { const t = yield* g.card(q, "Defeat one of your Units", own(g, q), (u) => 40 - g.worth(u)); if (t) yield* g.defeat(t); } },
    ai: (g, p) => (Math.min(...foes(g, p).map((u) => g.worth(u))) > Math.min(0, ...own(g, p).map((u) => g.worth(u))) + (own(g, p).length ? 3 : 0) ? 16 : -1),
  },
  "memory-relapse": { can: (g, p) => foes(g, p).length > 0, *play(g, _m, p) { const t = yield* spendOne(g, p, foes(g, p)); if (t) t.marks[p].noReady = 1; if (g.even(p)) g.draw(p); }, ai: (g, p) => tapValue(g, p, () => true) + 5 },
  "nocturne-op55-n1": {
    *play(g, _m, p) {
      const solo = g.ps[p].legends.filter((l) => l.up && l.card.text.includes("[GO SOLO]"));
      const m = yield* g.mode(p, "Choose one", [{ label: "Draw 2", score: 5 }, { label: "A Unit can't attack until your next turn", score: foes(g, p).length ? 4 : -9 }, { label: "A Legend can Go Solo for 2 less", score: solo.length ? 4 : -9 }]);
      if (m === 0) g.draw(p, 2);
      else if (m === 1) { const t = yield* g.card(p, "Choose a Unit", g.ps.flatMap((s) => s.field), (u) => (u.owner === p ? -1 : 1) * g.worth(u)); if (t) noTurnAttack(t, p); }
      else { const l = yield* g.card(p, "Choose a Legend", solo, (x) => cost(x)); if (l) l.t.cheapSolo = 1; }
    },
    ai: (g, p) => (g.ps[p].fixer.length ? 9 : 16),
  },
  "peace-offering": {
    *play(g, _m, p) {
      const all = [p, 1 - p].flatMap((o) => g.ps[o].gigs.map((x) => ({ o, x })));
      const vals = [...new Set(all.map((a) => a.x.value))];
      const fits = all.filter((a) => a.o === p && vals.some((v) => v !== a.x.value && v <= a.x.sides));
      const rival = all.filter((a) => a.o !== p && vals.some((v) => v !== a.x.value && v <= a.x.sides));
      const [a] = yield* g.choose(p, "Set a Gig to match another?", [...fits, ...rival], (y) => `${y.o === p ? "Your" : "Rival"} d${y.x.sides} at ${y.x.value}`, (y) => (y.o !== p || g.pairs(p) ? -1 : g.ps[p].gigs.some((z) => z !== y.x && z.value <= y.x.sides) ? 5 + y.x.sides * 0.1 : -1), 0);
      if (a) {
        const [v] = yield* g.choose(p, `Set the d${a.x.sides} to`, vals.filter((n) => n !== a.x.value && n <= a.x.sides), String, (n) => (g.ps[p].gigs.some((z) => z !== a.x && z.value === n) ? 5 : 1) + n * 0.05);
        yield* g.setGig(p, a.o, a.x, v);
      }
      if (g.pairs(p)) g.draw(p);
    },
    ai: (g, p) => (g.ps[p].gigs.length >= 2 ? 15 : -1),
  },
  "pyramid-song": {
    can: (g, p) => foes(g, p).length > 0,
    *play(g, _m, p) {
      const both = g.ps[p].gigs.some((x) => x.sides === 4 && x.value === 1);
      const zero = () => foes(g, p).filter((u) => g.power(u) === 0);
      const m = both ? 2 : yield* g.mode(p, "Choose one", [{ label: "A rival Unit gets -5 power this turn", score: 2 }, { label: "Bottom-deck a rival Unit with 0 power", score: zero().length ? 9 : -9 }]);
      if (m !== 1) yield* weaken(g, p, 5);
      if (m !== 0) yield* buryOne(g, p, zero());
    },
    ai: (g, p) => (g.ps[p].gigs.some((x) => x.sides === 4 && x.value === 1) || foes(g, p).some((u) => g.power(u) === 0) ? 14 + best(g, foes(g, p).filter((u) => g.power(u) <= 5)) : 2),
  },
  "safety-override": { can: (g, p) => own(g, p).length > 0, *play(g, _m, p) { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => (g.atk?.target === u ? 50 : g.worth(u))); if (t) t.t.revenge = 1; }, ai: (g, p) => (g.atk && g.atk.p !== p && g.atk.target && !g.atk.target.t.revenge && margin(g) > 0 ? g.worth(g.atk.att) : -1) },
  "synapse-burnout": { can: (g, p) => own(g, p).length > 0, *play(g, _m, p) { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => (g.atk?.target === u ? 50 : g.power(u) + (u.spent ? 0 : 5))); if (t) t.t.synapse = (t.t.synapse ?? 0) + 1; }, ai: (g, p) => rescue(g, p, !!g.atk?.target && margin(g) < g.legendsAll(p).length) },
  "take-control": {
    can: (g, p) => foes(g, p).length > 0,
    *play(g, _m, p) { const t = yield* g.card(p, "Choose a rival Unit", foes(g, p), (u) => (g.atk?.att === u ? 50 : g.worth(u))); if (!t) return; t.t.fewer = (t.t.fewer ?? 0) + 1; if (["AI", "Drone", "Vehicle"].some((x) => tag(t, x))) g.draw(p); },
    ai: (g, p) => rescue(g, p, !!g.atk && !g.atk.target),
  },
  "the-heist": {
    *play(g, _m, p) {
      const pool = g.mill(p, 4).filter((i) => i.card.type === "Gear");
      const x = yield* fromTrash(g, p, pool, "a Gear");
      if (x && g.hasValue(p, cost(x)) && g.hosts(p).length && (yield* g.yes(p, `Play ${x.card.name} for free?`, 5))) yield* g.playFrom(p, x, g.ps[p].hand, true);
    },
    ai: (g, p) => (g.ps[p].deck.length > 10 ? 12 : -1),
  },
  "three-mouths-one-desire": { *play(g, _m, p) { const n = 1 + g.mins(p); yield* dig(g, p, 3, n, () => true, 1); }, ai: (g, p) => 13 + g.mins(p) * 2 },
  "towerfall": {
    can: (g, p) => foes(g, p).length > 0,
    *play(g, _m, p) {
      const zeros = foes(g, p).filter((u) => g.power(u) === 0).length;
      const m = g.behindCred(p) ? 2 : yield* g.mode(p, "Choose one", [{ label: "All rival Units get -5 power this turn", score: 2 }, { label: "Bottom-deck all rival Units with 0 power", score: zeros * 5 }]);
      if (m !== 1) foes(g, p).forEach((u) => pow(u, -5));
      if (m !== 0) foes(g, p).filter((u) => g.power(u) === 0).forEach((u) => g.bury(u));
    },
    ai: (g, p) => (g.behindCred(p) ? foes(g, p).filter((u) => g.power(u) <= 5).reduce((n, u) => n + g.worth(u), 0) + 6 : 2),
  },
  "trust-no-one": { *play(g, _m, p) { yield* g.bump(p, 3, 0); if (g.mins(p)) g.draw(p); }, ai: (g, p) => (g.ps[p].gigs.some((x) => x.value <= 4) ? 15 : 3) },
  "unlikely-bond": {
    can: (g, p) => own(g, p).some((u) => !u.spent) && foes(g, p).some((u) => u.spent),
    *play(g, _m, p) { const t = yield* g.card(p, "Bottom-deck one of your ready Units", own(g, p).filter((u) => !u.spent), (u) => 40 - g.worth(u)); if (t) { g.bury(t); yield* buryOne(g, p, foes(g, p).filter((u) => u.spent)); } },
    ai: (g, p) => (best(g, foes(g, p).filter((u) => u.spent)) - Math.min(99, ...own(g, p).filter((u) => !u.spent).map((u) => g.worth(u))) > 3 ? 14 : -1),
  },
  "we-gotta-live-together": {
    can: (g, p) => g.ps[p].trash.some((i) => isUnitCard(i) && cost(i) <= 3),
    *play(g, _m, p) {
      const picks = yield* g.choose(p, "Play up to 2 Units from your trash", g.ps[p].trash.filter((i) => isUnitCard(i) && cost(i) <= 3), (i) => i.card.name, (i) => 3 + cost(i), 0, 2, (i) => i.uid);
      for (const i of picks) yield* g.playFrom(p, i, g.ps[p].trash, true);
    },
    ai: (g, p) => 12 + Math.min(2, g.ps[p].trash.filter((i) => isUnitCard(i) && cost(i) <= 3).length) * 5,
  },
  "wild-in-the-streets": { can: (g, p) => foes(g, p).some((u) => u.spent), *play(g, _m, p) { yield* killOne(g, p, g.ps.flatMap((s) => s.field).filter((u) => u.spent)); }, ai: (g, p) => 8 + best(g, foes(g, p).filter((u) => u.spent)) },

  // ---------- Gear ----------
  "arasaka-emergency-radioport": {
    *spent(g, _m, p) {
      if (!g.canCallFree(p)) return;
      const l = yield* g.card(p, "Look at a face-down Legend?", g.ps[p].legends.filter((x) => !x.up), () => 5, true);
      if (l && (tag(l, "Arasaka") || l.card.text.includes("[GO SOLO]")) && (yield* g.yes(p, `Call ${l.card.name} for free?`, 5))) yield* g.call(p, { free: true, which: l });
    },
  },
  "mantis-blades": {},
  "satori-sword-of-saburo": { *won(g, _m, p) { g.draw(p); } },
  "sandevistan": { *end(g, me) { if (me.host) g.ready(me.host); } },
  "kiroshi-optics": { *attack(g, _m, p) { const l = yield* g.card(p, "Kiroshi Optics: look at a face-down Legend", g.ps[p].legends.filter((x) => !x.up), () => 1); if (l) yield* g.mode(p, `It's ${l.card.name}.`, [{ label: "OK", score: 1 }]); } },
  "mandibular-upgrade": {},
  "zetatech-faceplate": { *spent(g, _m, p) { yield* g.bump(p, 1, 1); if (g.distinct(p) >= 3) g.draw(p); } },
  "dying-night-v-s-pistol": { // One effect with a promise in it: once a V has attacked, the Eddies ready even if that V is defeated.
    *attack(g, me, p) { if (me.host?.card.name.startsWith("V - ")) g.ps[p].t.dying = (g.ps[p].t.dying ?? 0) + 1; yield* g.bump(p, 2, 0); },
  },
  "tetratonic-rippler": { *spent(g, _m, p) { const top = g.ps[p].deck[0]; if (top && (yield* g.yes(p, `Your top card is ${top.card.name}. Trash it?`, 7 - g.keep(p, top.card)))) g.mill(p, 1); } },
  "adrenaline-converter": {},
  "deadman-transmitter": {},
  "gorilla-arms": {},
  "netwatch-netdriver": { *spent(g, _m, p) { g.draw(p); } },
  "overwatch-panam-s-gift": {
    acts: [{
      text: "discard 1 to defeat a spent rival Unit of that cost or less", cost: 1, spend: true, quick: true,
      ok: (g, _m, p) => g.ps[p].hand.length > 0 && foes(g, p).some((u) => u.spent && cost(u) <= Math.max(...g.ps[p].hand.map(cost))),
      *run(g, _m, p) { const need = Math.max(0, ...foes(g, p).filter((u) => u.spent).map(cost)); const [d] = yield* g.discard(p, 1, { value: 20 + need }); if (d) yield* killOne(g, p, foes(g, p).filter((u) => u.spent && cost(u) <= cost(d))); },
      ai: (g, _m, p) => best(g, foes(g, p).filter((u) => u.spent)) - (g.atk ? 2 : 6),
    }],
  },
  "riot-shield": {},
  "the-relic-experimental-biochip": {
    *defeated(g, _m, p, host) {
      const x = yield* g.card(p, "The Relic: play a Unit from your trash", g.ps[p].trash.filter((i) => isUnitCard(i) && cost(i) <= 9 && i !== host), (i) => cost(i));
      if (x) yield* g.playFrom(p, x, g.ps[p].trash, true);
      if (host && g.take(g.ps[p].trash, host)) g.toBottom(p, [host]);
    },
  },
  "zetatech-berserk": {},

  // ---------- Legends ----------
  "v-corporate-exile": {},
  "jackie-welles-pour-one-out-for-me": {},
  "saburo-arasaka-stubborn-patriarch": {},
  "goro-takemura-hands-unclean": {},
  "viktor-vektor-sit-down-and-relax": { *call(g, _m, p) { yield* dig(g, p, 5, 2, (i) => i.card.type === "Gear" && cost(i) <= 2); } },
  // Handled in Game.attack, because it watches every Arasaka Unit.
  "yorinobu-arasaka-embracing-destruction": {},
  "adam-smasher-ender-of-legends": { *play(g, _m, p) { yield* killOne(g, p, foes(g, p)); } },
  "alt-cunningham-soulkiller-architect": {
    acts: [
      { text: "your next Program costs less for each min Gig", cost: 0, spend: true, ok: (g, _m, p) => g.mins(p) > 0, *run(g, _m, p) { g.ps[p].t.nextProgram = (g.ps[p].t.nextProgram ?? 0) + g.mins(p); }, ai: (g, _m, p) => (g.mins(p) >= 2 && g.ps[p].hand.some((i) => i.card.type === "Program" && cost(i) >= 3 && g.playable(p, i)) ? 35 : -1) },
      {
        text: "play a Program from your trash", cost: 1, spend: true,
        ok: (g, me, p) => g.ps[p].trash.some((i) => i.card.type === "Program" && g.playable(p, i) && g.price(p, i) + 1 <= g.money(p, me)),
        *run(g, _m, p) { const x = yield* g.card(p, "Play a Program from your trash", g.ps[p].trash.filter((i) => i.card.type === "Program" && g.playable(p, i) && g.price(p, i) <= g.money(p)), (i) => g.want(p, i) ?? 5); if (x) yield* g.playFrom(p, x, g.ps[p].trash, false, { after: "bottom" }); },
        ai: () => 13,
      },
    ],
  },
  "dexter-deshawn-off-the-grid": { *call(g, _m, p) { yield* drawOrBust(g, p, { label: "A Unit gets +2 power this turn", score: own(g, p).length ? 2 : -9, run: function* () { yield* boost(g, p, 2); } }); }, acts: [change(0, 2, "increase a Gig by up to 2")] },
  "dum-dum-maelstrom-triggerman": {
    *call(g, _m, p) { const x = yield* g.card(p, "Defeat one of your Gear to draw 2 instead of 1?", gearOf(g, p), (i) => 1 - cost(i), true); if (x) yield* g.defeatGear(x); g.draw(p, x ? 2 : 1); },
    acts: [{ text: "+1 power for each Gear on a Unit", cost: 1, spend: true, quick: true, ok: (g, _m, p) => own(g, p).some((u) => u.gear.length), *run(g, _m, p) { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => u.gear.length * 3 + (g.atk?.target === u ? 30 : 0)); if (t) pow(t, t.gear.length); }, ai: (g, _m, p) => rescue(g, p, !!g.atk?.target && margin(g) < g.atk.target.gear.length) }],
  },
  "evelyn-parker-beautiful-enigma": { acts: [{ text: "a rival Unit must attack next turn", cost: 1, spend: true, ok: (g, _m, p) => foes(g, p).length > 0, *run(g, _m, p) { const t = yield* g.card(p, "Choose a rival Unit", foes(g, p), (u) => 20 - g.power(u)); if (t) t.marks[p].must = 1; }, ai: (g, _m, p) => (own(g, p).some((u) => g.blocker(u) && !u.spent) ? 6 : -1) }] },
  "goro-takemura-vengeful-bodyguard": {
    acts: [{
      text: "a Unit with cost 4 or less gets Blocker", cost: 1, spend: true, quick: true, ok: (g, _m, p) => own(g, p).some((u) => cost(u) <= 4),
      *run(g, _m, p) { const t = yield* g.card(p, "Give Blocker to", own(g, p).filter((u) => cost(u) <= 4), (u) => (u.spent ? 0 : 20 + g.power(u) * (g.atk && g.power(u) >= g.power(g.atk.att) ? 2 : -0.5))); if (t) { t.t.blocker = 1; if (g.pairs(p)) pow(t, 1); } },
      ai: (g, _m, p) => rescue(g, p, !!g.atk && !g.atk.blocked && !g.atk.target && own(g, p).some((u) => cost(u) <= 4 && !u.spent && !g.blocker(u))) - 5,
    }],
  },
  "hanako-arasaka-daughter-of-the-emperor": { acts: [{ text: "swap one of your Gigs with a rival's", cost: 0, spend: true, ok: (g) => g.ps.every((s) => s.gigs.length > 0), *run(g, _m, p) { yield* g.swap(p, false); }, ai: (g, _m, p) => { const lo = g.ps[p].likes.low > g.ps[p].likes.high ? -1 : 1; return Math.max(...g.ps[1 - p].gigs.map((x) => x.value * lo)) - Math.min(...g.ps[p].gigs.map((x) => x.value * lo)) > 3 ? 9 : -1; } }] },
  "jackie-welles-mama-s-favorite": {},
  "johnny-silverhand-rocking-renegade": {
    acts: [{ text: "a Unit can attack spent Units the turn it's played", cost: (g, p) => Math.max(0, 2 - g.big(p)), spend: true, ok: (g, _m, p) => own(g, p).length > 0, *run(g, _m, p) { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => (u.lag && !u.spent ? 10 : 0) + g.power(u) + (tag(u, "Rocker") ? 2 : 0)); if (t) { t.t.hitUnits = 1; if (tag(t, "Rocker")) pow(t, 2); } }, ai: (g, _m, p) => (own(g, p).some((u) => u.lag && !u.spent && !u.t.hitUnits && foes(g, p).some((f) => f.spent && g.power(f) < g.power(u))) ? 15 : -1) }],
  },
  "judy-alvarez-braindance-maestro": { acts: [{ text: "trash your top card; keep it if it's a Program", cost: 0, spend: true, ok: (g, _m, p) => g.ps[p].deck.length > 0, *run(g, _m, p) { const [x] = g.mill(p, 1); if (x?.card.type === "Program") yield* fromTrash(g, p, [x], "that Program", true); }, ai: (g, _m, p) => (g.ps[p].deck.length > 8 ? 8 : -1) }] },
  "kerry-eurodyne-axe-attitude-audience": {},
  "lucyna-kushinada-fresh-beginnings": { *call(g, _m, p) { g.draw(p, g.mins(p) >= 2 ? 2 : 1); } },
  "muamar-reyes-el-capitan": { *call(g, _m, p) { yield* drawOrBust(g, p, { label: "A Unit can't be defeated in a fight this turn", score: g.atk?.target && g.atk.p !== p && margin(g) >= 0 ? g.threat() : own(g, p).length ? 1 : -9, run: function* () { const t = yield* g.card(p, "Choose your Unit", own(g, p), (u) => (g.atk?.target === u ? 50 : g.worth(u))); if (t) t.t.safe = 1; } }); }, acts: [change(1, 1, "adjust a Gig by 1")] },
  "padre-man-of-the-cross": {
    *call(g, _m, p) { yield* drawOrBust(g, p, { label: "Spend a rival Unit", score: foes(g, p).some((u) => !u.spent) ? 6 : -9, run: function* () { yield* spendOne(g, p, foes(g, p)); } }); },
    acts: [{
      text: "set a Gig to match the other player's", cost: 0, spend: true, ok: (g) => g.ps.every((s) => s.gigs.length > 0),
      *run(g, _m, p) {
        const all = [p, 1 - p].flatMap((o) => g.ps[o].gigs.map((x) => ({ o, x })));
        const able = all.filter((a) => all.some((b) => b.o !== a.o && b.x.value <= a.x.sides && b.x.value !== a.x.value));
        const [a] = yield* g.choose(p, "Choose a Gig to change", able, (y) => `${y.o === p ? "Your" : "Rival"} d${y.x.sides} at ${y.x.value}`, (y) => (y.o === p ? 20 - y.x.value : y.x.value - 5));
        if (!a) return;
        const [v] = yield* g.choose(p, `Set the d${a.x.sides} to`, [...new Set(g.ps[1 - a.o].gigs.map((x) => x.value))].filter((n) => n <= a.x.sides && n !== a.x.value), String, (n) => (a.o === p ? n : 20 - n));
        if (v) yield* g.setGig(p, a.o, a.x, v);
      },
      ai: (g, _m, p) => (g.ps[1 - p].gigs.some((x) => g.ps[p].gigs.some((y) => x.value > y.value + 2 && x.value <= y.sides)) ? 9 : -1),
    }],
  },
  "panam-palmer-nomad-cavalry": {
    acts: [{ text: "move her Gear to a Unit and ready it", cost: 2, spend: true, ok: (g, me, p) => me.gear.length > 0 && own(g, p).some((u) => !u.gear.length), *run(g, me, p) { const x = yield* g.card(p, "Move which Gear?", me.gear, (i) => i.card.power ?? 0); const t = yield* g.card(p, "Move it to", own(g, p).filter((u) => !u.gear.length), (u) => g.power(u) + (u.spent ? 8 : 0)); if (x && t) { g.take(me.gear, x); x.host = t; t.gear.push(x); g.ready(t); } }, ai: (g, _m, p) => (own(g, p).some((u) => u.spent && !u.gear.length && g.power(u) > 0) ? 18 : 2) }],
    *end(g, _m, p) { const e = [...own(g, p), ...g.ps[p].legends].filter((i) => i.gear.length); if (e.length >= 5) e.forEach((i) => g.ready(i)); },
  },
  "river-ward-detective-on-the-hunt": {
    acts: [{ text: "play a Gear with cost 2 or less for free", cost: 0, spend: true, quick: true, ok: (g, _m, p) => g.ps[p].hand.some((i) => i.card.type === "Gear" && cost(i) <= 2) && g.hosts(p).length > 0, *run(g, _m, p) { const x = yield* g.card(p, "Play which Gear?", g.ps[p].hand.filter((i) => i.card.type === "Gear" && cost(i) <= 2), (i) => cost(i) * 3 + (i.card.power ?? 0)); if (x) yield* g.playFrom(p, x, g.ps[p].hand, true); }, ai: (g, _m, p) => (own(g, p).length ? (g.atk ? 3 : 17) : -1) }],
  },
  "rogue-amendiares-preem-solo": {},
  "royce-psycho-on-the-edge": {},
  "sasha-yakovleva-won-t-let-you-down": { *attack(g, me, p) { const top = g.ps[p].deck.shift(); if (top) { g.toHand(top); pow(me, cost(top)); g.say(p, `Sasha reveals ${top.card.name}.`); } }, *defeated(g, _m, p) { yield* g.discard(1 - p); }, expect: () => 3 },
  "v-streetkid": { *call(g, _m, p) { g.mill(p, 3); yield* fromTrash(g, p, g.ps[p].trash.filter((i) => i.card.type === "Program" && tag(i, "Braindance")), "a Braindance Program"); } },
  "wakako-okada-peace-and-harmony": { *call(g, _m, p) { yield* drawOrBust(g, p, { label: "A rival Unit gets -2 power this turn", score: g.atk && g.atk.p !== p && margin(g) < 2 ? g.threat() : foes(g, p).length ? 1 : -9, run: function* () { yield* weaken(g, p, 2); } }); }, acts: [change(2, 0, "decrease a Gig by up to 2")] },
};

function* placide(g: Game, _m: Inst, p: number): Gen {
  const prey = foes(g, p);
  if (prey.length && (yield* g.discard(p, 1, { optional: true, ok: (i) => i.card.type === "Program", prompt: "Discard a Program to bottom-deck a rival Unit?", value: best(g, prey) + 4 })).length) yield* buryOne(g, p, foes(g, p));
}
function preyBelow(g: Game, p: number) { const top = Math.max(0, ...own(g, p).map((u) => g.power(u))); return foes(g, p).filter((u) => g.power(u) < top); }
/** Spending a rival Unit is worth it when one of ours can then beat it, or when it's a blocker in the way. */
function tapValue(g: Game, p: number, ok: (u: Inst) => boolean) {
  const mine = own(g, p).filter((u) => !u.spent && !u.lag);
  return Math.max(-1, ...foes(g, p).filter((u) => ok(u) && !u.spent).map((u) => (g.blocker(u) && mine.length ? 19 : mine.some((m) => g.power(m) > g.power(u)) ? 12 + g.worth(u) * 0.5 : -1)));
}
