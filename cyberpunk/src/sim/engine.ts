import type { Card } from "../lib/types";
import { THEMES, character, rulesText } from "../lib/synergy";
import { FX, type Act } from "./cards";

/**
 * A two-player rules engine for the Cyberpunk TCG, used by the practice table.
 *
 * The whole game is one generator. It pauses with a Request whenever a player has a decision and
 * resumes with the chosen option numbers, so people and computer players use the same path. All
 * randomness comes from the seed: same seed and answers, same game. Every option carries a
 * `score`, which is how the computer decides; people never see it.
 */
export interface Inst {
  uid: number;
  card: Card;
  owner: number;
  spent: boolean;
  /** Legends: face-up. */
  up: boolean;
  /** Arrived this turn, so it can't attack or spend itself. */
  lag: boolean;
  gear: Inst[];
  host: Inst | null;
  /** Effects and once-per-turn marks; cleared at the end of every turn. */
  t: Record<string, number>;
  /** Effects placed by player 0 / 1 that last until that player's next turn. */
  marks: [Record<string, number>, Record<string, number>];
}
export interface Gig { id: number; sides: number; value: number }
export interface Side {
  name: string;
  deck: Inst[]; hand: Inst[]; field: Inst[]; legends: Inst[]; eddies: Inst[]; trash: Inst[]; removed: Inst[];
  fixer: number[];
  gigs: Gig[];
  turns: number;
  /** Per-turn flags, cleared at the end of every turn. */
  t: Record<string, number>;
  /** Protections that last until this player's next turn. */
  guard: Record<string, number>;
  likes: { high: number; low: number; exact: number };
}
export interface Option { label: string; score: number; uid?: number; kind?: string }
export interface Request { p: number; prompt: string; opts: Option[]; min: number; max: number; kind: "main" | "react" | "pick" }
export type Gen<T = void> = Generator<Request, T, number[]>;
export interface Setup { name: string; legends: Card[]; main: Card[] }
export interface Attack { att: Inst; p: number; target: Inst | null; blocked: boolean }

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Over extends Error {}
/** Printed Blocker, as opposed to handing it to another Unit. */
export const isBlockerCard = (c: Card) => (c.type === "Unit" || c.type === "Gear" || canSolo(c)) && /(^|\n)\s*\[BLOCKER\]/.test(c.text);
const LIKES = new Map<string, boolean>();
function likes(c: Card, theme: string) {
  const k = `${c.id}|${theme}`;
  if (!LIKES.has(k)) LIKES.set(k, THEMES.find((x) => x.id === theme)!.wants(c, rulesText(c)));
  return LIKES.get(k)!;
}
export const tag = (i: Inst, t: string) => i.card.tags.includes(t);
export const cost = (i: Inst) => i.card.cost ?? 0;
export const isLegend = (i: Inst) => i.card.type === "Legend";
export const canSolo = (c: Card) => c.type === "Legend" && c.text.includes("[GO SOLO]") && c.cost != null;

export class Game {
  ps: Side[];
  active = 0;
  round = 0;
  log: { p: number; text: string }[] = [];
  over: { winner: number; why: string } | null = null;
  atk: Attack | null = null;
  rand: () => number;
  private uid = 1;
  /** Effects that have triggered and are waiting to happen. */
  private queue: { p: number; name: string; run: () => Gen }[] = [];

  constructor(decks: [Setup, Setup], seed: number, private first?: number) {
    this.rand = rng(seed);
    this.ps = decks.map((d, p) => {
      const mk = (card: Card): Inst => ({ uid: this.uid++, card, owner: p, spent: false, up: false, lag: false, gear: [], host: null, t: {}, marks: [{}, {}] });
      const all = [...d.legends, ...d.main];
      const count = (id: string) => all.filter((c) => likes(c, id)).length;
      return {
        name: d.name, deck: this.shuffle(d.main.map(mk)), legends: this.shuffle(d.legends.map(mk)), hand: [], field: [], eddies: [], trash: [], removed: [],
        fixer: [4, 6, 8, 10, 12, 20], gigs: [], turns: 0, t: {}, guard: {},
        likes: { high: count("gig-high"), low: count("gig-low"), exact: count("gig-exact") },
      };
    });
  }

  // ---------- small helpers ----------
  shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  say(p: number, text: string) {
    // The log is written as "Rival draws 1."; a side named "You" needs "You draw 1."
    if (text.startsWith("You ")) text = text.replace(/^You (\w+)/, (_, v) => `You ${/^(goe|trashe)s$/.test(v) ? v.slice(0, -2) : v === "had" ? v : v.replace(/s$/, "")}`).replace("their own", "your own");
    this.log.push({ p, text });
  }
  who(p: number) { return this.ps[p].name; }
  win(p: number, why: string): never {
    this.over = { winner: p, why };
    this.say(p, `${this.who(p)} wins. ${why}`);
    throw new Over();
  }
  cred(p: number) { return this.ps[p].gigs.reduce((n, g) => n + g.value, 0); }
  /** With no Gigs at all, Street Cred is neither even nor odd. */
  even(p: number) { return this.ps[p].gigs.length > 0 && this.cred(p) % 2 === 0; }
  behindCred(p: number) { return this.cred(p) < this.cred(1 - p); }
  aheadCred(p: number) { return this.cred(p) > this.cred(1 - p); }
  behindGigs(p: number, by = 2) { return this.ps[1 - p].gigs.length - this.ps[p].gigs.length >= by; }
  big(p: number) { return this.ps[p].gigs.filter((g) => g.value >= 8).length; }
  mins(p: number) { return this.ps[p].gigs.filter((g) => g.value === 1).length; }
  hasValue(p: number, v: number) { return this.ps[p].gigs.some((g) => g.value === v); }
  /** Pairs of friendly Gigs with the same value; three of a kind is one pair. */
  pairs(p: number) {
    const n: Record<number, number> = {};
    for (const g of this.ps[p].gigs) n[g.value] = (n[g.value] ?? 0) + 1;
    return Object.values(n).reduce((s, x) => s + Math.floor(x / 2), 0);
  }
  distinct(p: number) { return new Set(this.ps[p].gigs.map((g) => g.value)).size; }
  up(p: number, id: string) { return this.ps[p].legends.find((l) => l.up && l.card.id === id); }
  onField(p: number, id: string) { return this.ps[p].field.filter((u) => u.card.id === id); }
  legendsAll(p: number) { return [...this.ps[p].legends.filter((l) => l.up), ...this.ps[p].field.filter(isLegend)]; }
  hosts(p: number) { return [...this.ps[p].field, ...this.ps[p].legends.filter((l) => l.up)]; }
  get overtime() { return this.ps[0].turns >= 7 && this.ps[1].turns >= 7 && !(this.ps[this.active].turns === 7 && this.ps[1 - this.active].turns === 7 && this.lastOf7); }
  private lastOf7 = false;

  power(i: Inst): number {
    let n = (i.card.power ?? 0) + i.gear.reduce((s, g) => s + (g.card.power ?? 0), 0) + (i.t.pow ?? 0);
    if (this.atk?.att === i) {
      if (tag(i, "Arasaka") && this.up(i.owner, "saburo-arasaka-stubborn-patriarch")) n += 1;
      n += 2 * this.onField(i.owner, "saul-bright-stormrider").filter((s) => s !== i).length;
    }
    if (i.card.id === "royce-psycho-on-the-edge" && this.active === i.owner) n += 2 * i.gear.length;
    return Math.max(0, n);
  }
  /** Power in a fight against a particular Unit. */
  versus(i: Inst, foe: Inst) {
    return this.power(i) + (i.card.id === "meredith-stout-stone-cold-corpo" && isLegend(foe) ? 2 : 0) + (i.t.synapse ? this.legendsAll(i.owner).length * i.t.synapse : 0);
  }
  steals(i: Inst) { const n = this.power(i); return n > 0 ? Math.max(0, 1 + Math.floor(n / 10) - (i.t.fewer ?? 0)) : 0; }
  blocker(i: Inst) { return isBlockerCard(i.card) || !!i.t.blocker || i.gear.some((g) => isBlockerCard(g.card)); }
  adrenaline(i: Inst) {
    return i.card.id === "riding-nomad" || i.card.id === "modded-kusanagi" || !!i.t.adren || (i.gear.some((g) => g.card.id === "adrenaline-converter") && this.behindGigs(i.owner));
  }

  /** What this Unit may attack right now; `null` in the list is the Gig area. */
  targets(i: Inst): (Inst | null)[] {
    const p = i.owner, foe = this.ps[1 - p], id = i.card.id;
    if (i.spent || i.marks[0].noAtk || i.marks[1].noAtk) return [];
    if (id === "corpo-security" || id === "misty-olszewski-mender-of-broken-spirits" || (id === "jacked-in-voodoo-boy" && !this.ps[p].t.programs)) return [];
    if (i.t.fresh && this.onField(1 - p, "maxtac-suppression-team").length) return [];
    const free = !i.lag || this.adrenaline(i);
    const units = free || !!i.t.hitUnits || id === "sandayu-oda-hanako-s-guardian";
    const gigs = (free || (id === "nadia-fighting-through-grief" && this.behindGigs(p, 1))) && id !== "ruthless-lowlife";
    const out: (Inst | null)[] = [];
    if (units) for (const u of foe.field)
      if (u.spent || i.t.hitReady || (id === "valentino-guerrera" && this.aheadCred(p) && this.blocker(u))) out.push(u);
    if (gigs && foe.gigs.length) out.push(null);
    return out;
  }

  // ---------- how the computer values things ----------
  worth(i: Inst) { return 2 + cost(i) * 1.2 + this.power(i) * 0.5 + i.gear.length; }
  keep(p: number, c: Card) {
    const money = this.ps[p].eddies.length + this.ps[p].legends.length;
    const copies = this.ps[p].hand.filter((h) => h.card.id === c.id).length;
    return ((c.cost ?? 0) <= money + 1 ? 7 : 2) + (c.cost ?? 0) * 0.4 + (c.type === "Unit" ? 1.5 : 0) - (copies - 1);
  }
  /** How happy a player is with the dice on the table, given what their deck cares about. */
  dice(p: number) {
    const { high, low, exact } = this.ps[p].likes, all = high + low + exact || 1;
    const lead = this.cred(p) - this.cred(1 - p);
    return (3 * (high * (this.big(p) + (lead > 0 ? 1 : 0) + lead * 0.03) + low * (1.5 * this.mins(p) + (lead < 0 ? 1 : 0) - lead * 0.02)
      + exact * (this.pairs(p) + (this.cred(p) % 2 === 0 ? 0.5 : 0) + this.distinct(p) * 0.1))) / all;
  }
  private trial(p: number, g: Gig, v: number) {
    const old = g.value, before = this.dice(p);
    g.value = v;
    const gain = this.dice(p) - before;
    g.value = old;
    return gain;
  }

  // ---------- asking players ----------
  *choose<T>(p: number, prompt: string, items: T[], label: (x: T) => string, score: (x: T) => number, min = 1, max = 1, uid?: (x: T) => number | undefined): Gen<T[]> {
    if (!items.length || max < 1) return [];
    min = Math.min(min, items.length);
    max = Math.min(max, items.length);
    if (min === items.length) return items;
    const ans = yield { p, prompt, min, max, kind: "pick", opts: items.map((x) => ({ label: label(x), score: score(x), uid: uid?.(x) })) };
    return ans.map((n) => items[n]);
  }
  *card(p: number, prompt: string, items: Inst[], score: (i: Inst) => number, optional = false): Gen<Inst | undefined> {
    const label = (i: Inst) => this.faceDown(i) ? `Face-down Legend ${this.ps[i.owner].legends.indexOf(i) + 1}` : `${i.card.name}${this.ps[0].field.includes(i) || this.ps[1].field.includes(i) ? ` (${this.power(i)} power, ${this.who(i.owner)})` : ""}`;
    return (yield* this.choose(p, prompt, items, label, score, optional ? 0 : 1, 1, (i) => i.uid))[0];
  }
  faceDown(i: Inst) { return !i.up && this.ps[i.owner].legends.includes(i); }
  *yes(p: number, prompt: string, score: number): Gen<boolean> {
    const a = yield { p, prompt, min: 1, max: 1, kind: "pick", opts: [{ label: "Yes", score }, { label: "No", score: 0 }] };
    return a[0] === 0;
  }
  *mode(p: number, prompt: string, modes: { label: string; score: number }[]): Gen<number> {
    return (yield { p, prompt, min: 1, max: 1, kind: "pick", opts: modes })[0];
  }

  // ---------- effects waiting their turn ----------
  /**
   * An effect that triggers never interrupts: it waits until whatever is happening has finished.
   * `settle` then runs what is waiting. The player whose turn it is goes first, each player picks
   * the order of their own, and new effects join the pile.
   */
  later(p: number, name: string, run: () => Gen) { this.queue.push({ p, name, run }); }
  private fire<A extends unknown[]>(p: number, me: Inst, hook: ((g: Game, me: Inst, p: number, ...rest: A) => Gen) | undefined, ...rest: A) {
    if (hook) this.later(p, me.card.name, () => hook(this, me, p, ...rest));
  }
  *settle(): Gen {
    for (let p = this.active; this.queue.length; ) {
      const mine = this.queue.filter((q, i, all) => q.p === p && all.findIndex((x) => x.p === p && x.name === q.name) === i);
      if (!mine.length) { p = 1 - p; continue; }
      const [next] = yield* this.choose(p, "These happen at the same moment. Which goes first?", mine, (q) => q.name, (q) => 50 - mine.indexOf(q));
      this.queue.splice(this.queue.indexOf(next), 1);
      yield* next.run();
    }
  }

  // ---------- cards moving around ----------
  draw(p: number, n = 1) {
    for (let k = 0; k < n; k++) {
      const c = this.ps[p].deck.shift();
      if (!c) this.win(1 - p, `${this.who(p)} had no cards left to draw.`);
      this.ps[p].hand.push(c!);
    }
    if (n > 0) this.say(p, `${this.who(p)} draws ${n}.`);
  }
  private clean(i: Inst) { Object.assign(i, { spent: false, up: false, lag: false, t: {}, marks: [{}, {}], host: null }); }
  toTrash(i: Inst) { this.clean(i); this.ps[i.owner].trash.push(i); }
  toHand(i: Inst) { this.clean(i); this.ps[i.owner].hand.push(i); }
  toBottom(p: number, list: Inst[]) { for (const i of this.shuffle([...list])) (this.clean(i), this.ps[p].deck.push(i)); }
  take(from: Inst[], i: Inst) { const n = from.indexOf(i); if (n >= 0) from.splice(n, 1); return n >= 0; }
  mill(p: number, n: number): Inst[] {
    const got = this.ps[p].deck.splice(0, n);
    for (const i of got) this.toTrash(i);
    if (got.length) this.say(p, `${this.who(p)} trashes ${got.map((i) => i.card.name).join(", ")}.`);
    return got;
  }
  *discard(p: number, n = 1, opts: { optional?: boolean; ok?: (i: Inst) => boolean; prompt?: string; value?: number } = {}): Gen<Inst[]> {
    const items = this.ps[p].hand.filter(opts.ok ?? (() => true));
    if (opts.optional && items.length < n) return [];
    const score = (i: Inst) => (opts.value ?? 20) - this.keep(p, i.card);
    const got = yield* this.choose(p, opts.prompt ?? `Discard ${n}`, items, (i) => i.card.name, score, opts.optional ? 0 : n, n, (i) => i.uid);
    if (got.length < n && opts.optional) return [];
    for (const i of got) { this.take(this.ps[p].hand, i); this.toTrash(i); this.say(p, `${this.who(p)} discards ${i.card.name}.`); }
    return got;
  }
  ready(i: Inst) { if (!i.marks[0].noReady && !i.marks[1].noReady) i.spent = false; }
  readyEddies(p: number, n: number) { for (const e of this.ps[p].eddies.filter((x) => x.spent).slice(0, n)) e.spent = false; }

  /** Take a Unit off the field. Its Gear goes to the same place. A Legend is out of the game, but its Gear isn't. */
  leave(i: Inst, to: "trash" | "hand" | "bottom") {
    if (!this.take(this.ps[i.owner].field, i)) return;
    const all = i.gear.splice(0);
    if (isLegend(i)) (this.clean(i), this.ps[i.owner].removed.push(i));
    else all.unshift(i);
    if (to === "bottom") this.toBottom(i.owner, all);
    else for (const x of all) to === "hand" ? this.toHand(x) : this.toTrash(x);
  }
  bury(i: Inst) { this.say(1 - i.owner, `${i.card.name} goes to the bottom of the deck.`); this.leave(i, "bottom"); }

  *defeat(i: Inst): Gen<boolean> {
    const p = i.owner, side = this.ps[p];
    if (!side.field.includes(i)) return false;
    const spare = i.gear.find((g) => g.card.id === "deadman-transmitter");
    if (spare) { this.take(i.gear, spare); this.toTrash(spare); this.say(p, `Deadman Transmitter saves ${i.card.name}.`); return false; }
    const jackie = this.legendsAll(p).find((l) => l.card.id === "jackie-welles-mama-s-favorite" && l !== i);
    if (jackie && this.money(p, jackie) >= 1 && (yield* this.yes(p, `Pay 1 Eddie and lose Jackie Welles to save ${i.card.name}?`, this.worth(i) - (side.field.includes(jackie) ? this.worth(jackie) : 9)))) {
      yield* this.pay(p, 1, jackie);
      this.say(p, `Jackie Welles takes the hit for ${i.card.name}.`);
      if (side.field.includes(jackie)) this.leave(jackie, "trash");
      else { this.take(side.legends, jackie); for (const g of jackie.gear.splice(0)) this.toTrash(g); side.removed.push(jackie); }
      return false;
    }
    const gear = [...i.gear], arasaka = tag(i, "Arasaka");
    const watchers = arasaka && !this.ps[0].t.mourned ? [0, 1].flatMap((q) => this.onField(q, "yorinobu-arasaka-steel-dragon")) : [];
    if (arasaka) this.ps[0].t.mourned = 1;
    this.leave(i, "trash");
    this.say(1 - p, `${i.card.name} is defeated.`);
    this.fire(p, i, FX[i.card.id]?.defeated, i);
    for (const g of gear) this.fire(p, g, FX[g.card.id]?.defeated, i);
    const ward = gear.length && this.up(p, "river-ward-detective-on-the-hunt");
    if (ward) this.fire(p, ward, function* (g) {
      const x = yield* g.card(p, "River Ward: trash one of your top 2 cards", side.deck.slice(0, 2), (c) => 20 - g.keep(p, c.card));
      if (x) { g.take(side.deck, x); g.toTrash(x); }
    });
    for (const y of watchers) this.fire(y.owner, y, function* (g) { g.draw(y.owner); });
    return true;
  }
  *defeatGear(g: Inst) {
    const h = g.host;
    if (!h || !this.take(h.gear, g)) return;
    this.toTrash(g);
    this.say(1 - g.owner, `${g.card.name} is defeated.`);
  }

  // ---------- money ----------
  /** Any ready Legend can pay 1, unless it's face-up without a Sell tag. */
  private pays(l: Inst) { return !l.spent && (!l.up || l.card.sell); }
  money(p: number, except?: Inst) { return this.ps[p].eddies.filter((e) => !e.spent).length + this.ps[p].legends.filter((l) => this.pays(l) && l !== except).length; }
  /** Pays with Eddies first, then the Legends that lose least by being spent. */
  *pay(p: number, n: number, except?: Inst): Gen {
    for (const e of this.ps[p].eddies) if (n > 0 && !e.spent) (e.spent = true), n--;
    const useful = (l: Inst) => (l.up && FX[l.card.id]?.acts?.some((a) => a.spend) ? 2 : l.up ? 1 : 0);
    for (const l of [...this.ps[p].legends].sort((a, b) => useful(a) - useful(b))) if (n > 0 && this.pays(l) && l !== except) { n--; yield* this.spend(l); }
  }
  /** Spending is where "when spent" effects start waiting, whatever the card was spent for. */
  *spend(i: Inst): Gen {
    if (i.spent) return;
    i.spent = true;
    const p = i.owner;
    if (i.gear.length) for (const _ of this.onField(p, "alt-cunningham-mother-of-daemons")) this.fire(p, _, function* (g) { g.draw(p); });
    this.fire(p, i, FX[i.card.id]?.spent, i);
    for (const g of i.gear) this.fire(p, g, FX[g.card.id]?.spent, i);
  }

  price(p: number, i: Inst): number {
    const c = cost(i), id = i.card.id;
    let n = c;
    if (id === "nocturne-op55-n1" && !this.ps[p].fixer.length) n = 1;
    if (id === "we-gotta-live-together" && this.behindGigs(p)) n = 3;
    if (id === "carnage-at-the-colosseum" || id === "octant") n -= this.big(p);
    if (id === "maxtac-heavy") n -= this.ps[1 - p].field.length;
    if (id === "trauma-team-operatives") n -= this.ps[p].trash.filter((x) => x.card.type === "Unit").length;
    if (id === "zetatech-berserk") n -= this.legendsAll(p).length;
    if (i.card.type === "Gear" && tag(i, "Cyberware") && !this.ps[p].t.cyberware) n -= 3 * this.onField(p, "viktor-vektor-drop-your-illusions").length;
    if (i.card.type === "Program") n -= this.ps[p].t.nextProgram ?? 0;
    return n === c ? c : Math.max(Math.min(1, c), n);
  }
  soloPrice(p: number, l: Inst) {
    const shields = this.ps[1 - p].field.flatMap((u) => u.gear).filter((g) => g.card.id === "riot-shield").length;
    return (l.t.cheapSolo ? Math.max(1, cost(l) - 2 * l.t.cheapSolo) : cost(l)) + 2 * shields;
  }

  // ---------- Gigs ----------
  /** Majority wins at once in Overtime. */
  checkGigs() { if (this.overtime) for (const p of [this.active, 1 - this.active]) if (this.ps[p].gigs.length >= 7) this.win(p, "Seven Gigs in Overtime."); }
  *setGig(p: number, owner: number, g: Gig, v: number): Gen {
    if (v === g.value) return;
    this.say(p, `${this.who(p)} changes ${owner === p ? "their own" : "a rival"} d${g.sides} from ${g.value} to ${v}.`);
    g.value = v;
    if (owner !== p) this.meddled(owner);
  }
  meddled(p: number) {
    for (const m of this.onField(p, "meredith-stout-stone-cold-corpo")) this.fire(p, m, function* (g) {
      const x = yield* g.card(p, "Meredith Stout: take a card from your trash?", g.ps[p].trash, (c) => g.keep(p, c.card), true);
      if (x) { g.take(g.ps[p].trash, x); g.toHand(x); }
    });
  }
  /** Change one Gig by up to `down` / `up`. Returns the Gig, or undefined if nothing was changed. */
  *bump(p: number, down: number, up: number, mineOnly = false): Gen<Gig | undefined> {
    const all = [p, ...(mineOnly ? [] : [1 - p])].flatMap((o) => this.ps[o].gigs.map((g) => ({ o, g })));
    const range = (g: Gig) => { const out = []; for (let v = Math.max(1, g.value - down); v <= Math.min(g.sides, g.value + up); v++) if (v !== g.value) out.push(v); return out; };
    const able = all.filter((x) => range(x.g).length);
    const best = (g: Gig) => Math.max(...range(g).map((v) => this.trial(p, g, v)));
    const verb = down && up ? "adjust" : up ? "increase" : "decrease";
    const [x] = yield* this.choose(p, `Choose a Gig to ${verb}`, able, (a) => `${a.o === p ? "Your" : "Rival"} d${a.g.sides} at ${a.g.value}`, (a) => best(a.g), 0, 1);
    if (!x) return undefined;
    const vals = range(x.g);
    const [v] = yield* this.choose(p, `Set the d${x.g.sides} (now ${x.g.value}) to`, vals, String, (n) => this.trial(p, x.g, n) + 0.01);
    yield* this.setGig(p, x.o, x.g, v);
    return x.g;
  }
  *swap(p: number, optional: boolean): Gen {
    const a = this.ps[p].gigs, b = this.ps[1 - p].gigs;
    if (!a.length || !b.length) return;
    const val = (g: Gig) => (this.ps[p].likes.low > this.ps[p].likes.high ? -g.value : g.value);
    const worst = Math.min(...a.map(val));
    const [theirs] = yield* this.choose(p, "Swap: choose a rival Gig to take", b, (g) => `d${g.sides} at ${g.value}`, (g) => val(g) - worst, optional ? 0 : 1, 1);
    if (!theirs) return;
    const [mine] = yield* this.choose(p, "Swap: choose your Gig to give", a, (g) => `d${g.sides} at ${g.value}`, (g) => 30 - val(g));
    a[a.indexOf(mine)] = theirs;
    b[b.indexOf(theirs)] = mine;
    this.say(p, `${this.who(p)} swaps a d${mine.sides} at ${mine.value} for a d${theirs.sides} at ${theirs.value}.`);
    this.meddled(1 - p);
  }
  /**
   * All the Gigs are picked first, then the defender may save some, then the rest move together.
   * Only after that do "when it steals" effects start waiting, so they see every stolen Gig.
   */
  *steal(i: Inst, n: number, ok: (g: Gig) => boolean = () => true): Gen<number> {
    const p = i.owner, foe = 1 - p, side = this.ps[p], G = this.ps[foe], pw = this.power(i);
    const like = side.likes.low > side.likes.high ? -0.2 : 0.2;
    let take: Gig[] = [];
    for (let k = 0; k < n; k++) {
      const open = G.gigs.filter((g) => ok(g) && !take.includes(g) && !(G.guard.fang && g.value > pw) && !(G.guard.westbrook && isLegend(i) && g.value < pw));
      take.push(...(yield* this.choose(p, `${i.card.name} steals: choose a Gig`, open, (x) => `d${x.sides} at ${x.value}`, (x) => 5 + x.value * like + (this.hasValue(p, x.value) ? side.likes.exact * 0.2 : 0))));
    }
    for (const g of [...take]) for (const _ of this.onField(foe, "alt-cunningham-mother-of-daemons")) if (take.includes(g)) {
      const save = yield* this.discard(foe, 1, { optional: true, ok: (c) => c.card.cost === g.value, prompt: `Discard a card with cost ${g.value} to keep your d${g.sides}?`, value: 25 });
      if (save.length) { this.say(foe, `Alt Cunningham protects the d${g.sides}.`); take = take.filter((x) => x !== g); }
    }
    if (!take.length) return 0;
    G.gigs = G.gigs.filter((g) => !take.includes(g));
    side.gigs.push(...take);
    for (const g of take) this.say(p, `${i.card.name} steals a d${g.sides} at ${g.value}.`);
    this.checkGigs();
    for (const g of take) this.stole(i, g, pw);
    if (!i.t.stole) for (const x of i.gear) if (x.card.id === "gorilla-arms")
      this.fire(p, x, function* (g) { yield* g.steal(i, 1 - (i.t.fewer ?? 0), (d) => !g.hasValue(p, d.value)); });
    i.t.stole = 1;
    if (i.t.doomed) i.t.caught = 1;
    const evelyn = this.up(p, "evelyn-parker-beautiful-enigma");
    if (evelyn && (tag(i, "Corpo") || tag(i, "Ganger"))) this.fire(p, evelyn, function* (g) { g.readyEddies(p, 1); });
    return take.length;
  }
  /** Once for each stolen Gig. */
  private stole(i: Inst, gig: Gig, pw: number) {
    const p = i.owner, t = this.ps[p].t;
    this.fire(p, i, FX[i.card.id]?.stole, gig);
    if (gig.sides === 6) for (const r of this.onField(p, "6th-street-recruits")) this.fire(p, r, function* (g) { yield* g.bump(p, 0, 6); });
    const rogue = isLegend(i) && this.legendsAll(p).find((l) => l.card.id === "rogue-amendiares-preem-solo");
    if (rogue) this.fire(p, rogue, function* (g) { if (gig.value % 2 === 0) g.draw(p); else yield* g.discard(1 - p); });
    if (gig.value >= pw) return;
    // "The first time another friendly Unit…" counts thefts from before she arrived.
    for (const r of this.onField(p, "rogue-amendiares-queen-of-the-afterlife"))
      if (r !== i && !Object.keys(t).some((k) => k.startsWith("cut") && k !== `cut${r.uid}`)) this.fire(p, r, function* (g) { g.readyEddies(p, 2); });
    t[`cut${i.uid}`] = 1;
  }

  // ---------- playing cards ----------
  /** Only Gear needs somewhere to go. A Program can be played with nothing to aim at; it does what it can. */
  playable(p: number, i: Inst) { return i.card.type !== "Gear" || this.hosts(p).length > 0; }
  aimless(p: number, i: Inst) { return FX[i.card.id]?.can?.(this, p) === false; }
  want(p: number, i: Inst) { return this.aimless(p, i) ? -1 : FX[i.card.id]?.ai?.(this, p); }

  /** Play a card that has already been taken from its zone and paid for. */
  *resolve(p: number, i: Inst, opts: { after?: "bottom"; hosts?: Inst[]; hitUnits?: boolean } = {}): Gen<Inst> {
    const side = this.ps[p], type = i.card.type;
    this.say(p, `${this.who(p)} plays ${i.card.name}.`);
    if (type === "Unit") {
      this.clean(i);
      i.lag = true;
      i.t.fresh = 1;
      if (opts.hitUnits) i.t.hitUnits = 1;
      side.field.push(i);
      this.fire(p, i, FX[i.card.id]?.play);
    } else if (type === "Gear") {
      const h = yield* this.card(p, `Equip ${i.card.name} to`, opts.hosts ?? this.hosts(p), (x) => this.hostScore(x, i));
      if (!h) { this.toTrash(i); return i; }
      this.clean(i);
      i.host = h;
      h.gear.push(i);
      if (tag(i, "Cyberware")) side.t.cyberware = 1;
    } else {
      side.t.programs = (side.t.programs ?? 0) + 1;
      side.t.nextProgram = 0;
      const judy = tag(i, "Braindance") && this.up(p, "judy-alvarez-braindance-maestro");
      if (judy) this.fire(p, judy, function* (g) {
        const u = yield* g.card(p, "Judy Alvarez: +1 power to", side.field, (x) => g.worth(x));
        if (u) u.t.pow = (u.t.pow ?? 0) + 1;
      });
      yield* FX[i.card.id]?.play?.(this, i, p) ?? [];
      if (opts.after === "bottom") this.toBottom(p, [i]);
      else this.toTrash(i);
    }
    if (type !== "Program") this.blue(p, i);
    return i;
  }
  private blue(p: number, i: Inst) {
    if (i.card.color !== "Blue" || this.ps[p].t.blue) return;
    this.ps[p].t.blue = 1;
    const jackie = this.up(p, "jackie-welles-pour-one-out-for-me");
    if (jackie) this.fire(p, jackie, function* (g) { if ((yield* g.bump(p, 2, 0, true))?.value === 1) g.draw(p); });
  }
  private hostScore(h: Inst, g: Inst) {
    const field = this.ps[h.owner].field.includes(h);
    const named = g.card.id === "dying-night-v-s-pistol" && character(h.card) === "V" ? 6 : 0;
    const passive = ["netwatch-netdriver", "zetatech-faceplate", "tetratonic-rippler", "arasaka-emergency-radioport"].includes(g.card.id);
    if (!field) return 1 + (passive ? 9 : 0) + (["panam-palmer-nomad-cavalry", "royce-psycho-on-the-edge"].includes(h.card.id) ? 10 : 0);
    return 6 + named + this.power(h) * 0.4 + (h.lag ? 0 : 2) + (g.card.power ?? 0) * (this.power(h) > 0 ? 0.5 : 0.1) - (h.card.id === "corpo-security" ? 5 : 0);
  }
  *playFrom(p: number, i: Inst, zone: Inst[], free: boolean, opts: Parameters<Game["resolve"]>[2] = {}): Gen {
    if (!free) yield* this.pay(p, this.price(p, i));
    if (this.take(zone, i)) yield* this.resolve(p, i, opts);
  }
  /** Go Solo, or with `plain` the ordinary way: for the printed cost, with Lag, spent if it was spent. */
  *goSolo(p: number, l: Inst, plain = false): Gen {
    let n = plain ? cost(l) : this.soloPrice(p, l);
    // It arrives ready, so it may as well pay 1 towards itself.
    if (!plain && n > 0 && this.pays(l)) { n--; yield* this.spend(l); }
    yield* this.pay(p, n, l);
    this.take(this.ps[p].legends, l);
    if (!plain) l.spent = false;
    l.lag = plain;
    l.t.fresh = 1;
    this.ps[p].field.push(l);
    this.say(p, plain ? `${this.who(p)} plays ${l.card.name}.` : `${l.card.name} goes solo.`);
    this.fire(p, l, FX[l.card.id]?.play);
    this.blue(p, l);
  }
  *call(p: number, opts: { free?: boolean; which?: Inst } = {}): Gen {
    const side = this.ps[p], down = side.legends.filter((l) => !l.up);
    if (!down.length || side.t.called) return;
    if (!opts.free) yield* this.pay(p, 1);
    side.t.called = 1;
    const l = opts.which ?? down[Math.floor(this.rand() * down.length)];
    l.up = true;
    this.say(p, `${this.who(p)} Calls ${l.card.name}.`);
    this.fire(p, l, FX[l.card.id]?.call);
  }
  canCallFree(p: number) { return !this.ps[p].t.called && this.ps[p].legends.some((l) => !l.up); }

  // ---------- options shared by the main phase and reactions ----------
  private abilities(p: number, quickOnly: boolean) {
    const out: { me: Inst; host: Inst; act: Act; price: number; dud: boolean }[] = [];
    const add = (me: Inst, host: Inst) => {
      for (const act of FX[me.card.id]?.acts ?? []) {
        if (quickOnly && !act.quick) continue;
        const price = typeof act.cost === "function" ? act.cost(this, p) : act.cost;
        const field = this.ps[p].field.includes(host);
        if (act.spend && (host.spent || (field && host.lag))) continue;
        if (this.money(p, act.spend ? host : undefined) < price) continue;
        // You may use an ability that does nothing. That's only worth offering when spending the card sets off its Gear.
        const dud = !!act.ok && !act.ok(this, me, p);
        if (!dud || (act.spend && host.gear.length)) out.push({ me, host, act, price, dud });
      }
    };
    for (const h of this.hosts(p)) { add(h, h); for (const g of h.gear) add(g, h); }
    return out;
  }
  private *use(p: number, a: { me: Inst; host: Inst; act: Act; price: number }): Gen {
    yield* this.pay(p, a.price, a.act.spend ? a.host : undefined);
    this.say(p, `${this.who(p)} uses ${a.me.card.name}.`);
    if (a.act.spend) yield* this.spend(a.host);
    yield* a.act.run(this, a.me, p);
  }

  // ---------- attacking ----------
  private attackScore(i: Inst, t: Inst | null): number {
    const p = i.owner, foe = this.ps[1 - p];
    const saved = this.atk;
    this.atk = { att: i, p, target: t, blocked: false };
    let pw = this.power(i);
    this.atk = saved;
    pw += FX[i.card.id]?.expect?.(this, i, p) ?? 0;
    if (t) {
      const tp = this.versus(t, i), mine = this.worth(i), theirs = this.worth(t);
      return pw > tp ? 7 + theirs : pw === tp ? theirs - mine + 2 : -6;
    }
    const n = Math.min(foe.gigs.length, pw > 0 ? 1 + Math.floor(pw / 10) : 0);
    if (!n) return FX[i.card.id]?.attack ? 2 : -1;
    if (this.ps[p].gigs.length + n >= 7) return 70;
    const free = i.card.id === "mt0d12-flathead" && this.behindCred(p);
    const walls = free ? [] : foe.field.filter((u) => !u.spent && this.blocker(u));
    const beat = walls.some((w) => this.power(w) >= pw);
    let s = 14 * n + (foe.gigs.length >= 6 ? 25 : 0);
    if (walls.length) s = beat ? s * 0.45 - this.worth(i) * 0.5 : s * 0.75;
    if (foe.field.some((u) => this.power(u) > pw)) s -= this.worth(i) * 0.3;
    if (this.blocker(i) && this.ps[p].gigs.length > 3) s -= 5;
    return s;
  }
  *attack(p: number, i: Inst): Gen {
    const list = this.targets(i);
    const [t] = yield* this.choose(p, `${i.card.name} attacks`, list, (x) => (x ? `${x.card.name} (${this.power(x)} power)` : `Gig area (${this.ps[1 - p].gigs.length} Gigs)`), (x) => this.attackScore(i, x), 1, 1, (x) => x?.uid);
    if (t === undefined) return;
    this.atk = { att: i, p, target: t, blocked: false };
    this.say(p, `${i.card.name} attacks ${t ? t.card.name : "the Gig area"}.`);
    i.t.hitReady = 0;
    try {
      // "When spent" and Attack effects start waiting together, and all finish before the rival reacts.
      yield* this.spend(i);
      const yori = tag(i, "Arasaka") && !this.ps[p].t.yorinobu && this.up(p, "yorinobu-arasaka-embracing-destruction");
      if (tag(i, "Arasaka")) this.ps[p].t.yorinobu = 1;
      if (yori) this.fire(p, yori, function* (g) { g.draw(p); if (g.cred(p) < 20) yield* g.discard(p); });
      this.fire(p, i, FX[i.card.id]?.attack);
      for (const g of i.gear) this.fire(p, g, FX[g.card.id]?.attack);
      yield* this.settle();
      yield* this.reactions(1 - p);
      const atk = this.atk;
      if (!this.ps[p].field.includes(i)) return;
      if (atk.target) {
        if (this.ps[1 - p].field.includes(atk.target)) yield* this.fight(i, atk.target);
      } else {
        const n = this.steals(i);
        if (n) yield* this.steal(i, n);
        else this.say(p, `${i.card.name} steals nothing.`);
      }
      yield* this.settle();
    } finally {
      this.atk = null;
    }
  }
  /** What the defender stands to lose if nothing changes. */
  threat(): number {
    const a = this.atk!;
    if (a.target) return this.power(a.att) >= this.versus(a.target, a.att) ? this.worth(a.target) : 0;
    const n = Math.min(this.ps[1 - a.p].gigs.length, this.steals(a.att));
    return n * 14 + (n && this.ps[a.p].gigs.length + n >= 7 ? 80 : 0);
  }
  private *reactions(p: number): Gen {
    const side = this.ps[p];
    for (;;) {
      const a = this.atk!;
      if (!this.ps[a.p].field.includes(a.att) || (a.target && !side.field.includes(a.target))) return;
      const todo: { o: Option; run: () => Gen }[] = [];
      const free = a.att.card.id === "mt0d12-flathead" && this.behindCred(a.p);
      // A second Blocker may take over from the first.
      if (!free) for (const b of side.field) if (!b.spent && this.blocker(b) && b !== a.target) {
        const mine = this.versus(b, a.att), pw = this.versus(a.att, b);
        const s = this.threat() + (mine >= pw ? this.worth(a.att) : 0) - (mine <= pw ? this.worth(b) * 1.1 : 0);
        todo.push({ o: { label: `Block with ${b.card.name} (${this.power(b)} power)`, score: s, uid: b.uid, kind: "block" }, run: () => this.block(p, b) });
      }
      for (const c of side.hand) if (c.card.type === "Program" && c.card.text.includes("[QUICK]") && this.price(p, c) <= this.money(p) && this.playable(p, c))
        todo.push({ o: { label: this.playLabel(p, c), score: this.want(p, c) ?? -1, uid: c.uid, kind: "play" }, run: () => this.playFrom(p, c, side.hand, false) });
      for (const x of this.abilities(p, true)) todo.push({ o: { label: `${x.me.card.name}: ${x.act.text}`, score: x.dud ? -1 : x.act.ai(this, x.me, p), uid: x.host.uid, kind: "use" }, run: () => this.use(p, x) });
      if (this.canCallFree(p) && this.money(p) >= 1) todo.push({ o: { label: "Call a Legend (1)", score: 2, kind: "call" }, run: () => this.call(p) });
      if (!todo.length) return;
      const what = a.target ? a.target.card.name : "your Gigs";
      const [n] = yield { p, prompt: `${a.att.card.name} (${this.power(a.att)} power) is attacking ${what}. React?`, min: 1, max: 1, kind: "react", opts: [...todo.map((x) => x.o), { label: "Let it happen", score: 0, kind: "pass" }] };
      if (n >= todo.length) return;
      yield* todo[n].run();
      yield* this.settle();
    }
  }
  private playLabel(p: number, c: Inst) { return `Play ${c.card.name} (${this.price(p, c)})${this.aimless(p, c) ? ", no target" : ""}`; }
  private *block(p: number, b: Inst): Gen {
    const a = this.atk!;
    a.blocked = true;
    a.target = b;
    this.say(p, `${b.card.name} blocks.`);
    yield* this.spend(b);
    this.fire(p, b, FX[b.card.id]?.blocks);
    const goro = this.up(p, "goro-takemura-vengeful-bodyguard");
    if (goro) this.fire(p, goro, function* (g) {
      const d = yield* g.discard(p, 1, { optional: true, prompt: "Goro Takemura: discard 1 to draw 1?", value: 6 });
      if (d.length) g.draw(p);
    });
  }
  private *fight(a: Inst, b: Inst): Gen {
    const pa = this.versus(a, b), pb = this.versus(b, a);
    const auto = (x: Inst, y: Inst) => x.card.id === "johnny-silverhand-never-stop-fighting" && tag(y, "Corpo");
    const aWins = auto(a, b) || (pa > pb && !auto(b, a)), bWins = !aWins && (auto(b, a) || pb > pa);
    this.say(a.owner, `${a.card.name} (${pa}) fights ${b.card.name} (${pb}).`);
    for (const x of [a, b]) if (x.t.doomed) x.t.caught = 1;
    const lose = [...(bWins || !aWins ? [[a, b]] : []), ...(aWins || !bWins ? [[b, a]] : [])] as [Inst, Inst][];
    for (const [l, w] of lose) {
      // These don't replace the loss. Both Units can end up defeated.
      const why = l.card.id === "maelstrom-zealots" ? l.card.name : l.t.revenge ? "Safety Override" : "";
      if (why) this.later(l.owner, why, () => this.doom(w));
      l.t.revenge = 0;
    }
    const w = aWins ? a : bWins ? b : null;
    if (w) {
      this.fire(w.owner, w, FX[w.card.id]?.won);
      for (const g of w.gear) this.fire(w.owner, g, FX[g.card.id]?.won);
      if (w.t.appetite && Math.abs(pa - pb) >= 3) { w.t.appetite--; this.later(w.owner, "Appetite for Destruction", () => this.feast(w)); }
    }
    // A Unit with 0 power can win or tie a fight, but it can't defeat anything.
    const kills = lose.filter(([l, x]) => (x === a ? pa : pb) > 0 && !l.t.safe && !this.ps[l.owner].t.shield).map(([l]) => l);
    for (const s of this.ps) s.t.shield = 0; // "the next time" is used up by this fight, whoever won
    for (const l of kills) yield* this.defeat(l);
  }
  private *feast(w: Inst): Gen { yield* this.steal(w, 1 - (w.t.fewer ?? 0)); }

  // ---------- turns ----------
  private *rollIn(p: number): Gen {
    const side = this.ps[p];
    if (!side.fixer.length) return;
    const can = side.fixer.length > 1 ? side.fixer.filter((s) => s !== 20) : side.fixer;
    const [s] = yield* this.choose(p, "Take a Gig die to roll", can, (x) => `d${x}`, (x) => (side.likes.low > side.likes.high ? 20 - x : x) + 1);
    side.fixer.splice(side.fixer.indexOf(s), 1);
    const kerry = this.up(p, "kerry-eurodyne-axe-attitude-audience");
    const roll = () => { const v = 1 + Math.floor(this.rand() * s); this.say(p, `${this.who(p)} rolls ${v} on a d${s}.`); return v; };
    let v = roll();
    if (kerry && (yield* this.yes(p, `You rolled ${v} on the d${s}. Reroll once?`, v > 1 && v < s && v < s * 0.7 ? 1 : -1))) v = roll();
    if (kerry && (v === 1 || v === s)) this.fire(p, kerry, function* (g) { g.draw(p, s === 20 ? 3 : 1); }); // an ignored roll doesn't count
    side.gigs.push({ id: this.uid++, sides: s, value: v });
    this.checkGigs();
  }

  private *main(p: number): Gen {
    const side = this.ps[p];
    for (let guard = 0; guard < 400; guard++) {
      const todo: { o: Option; run: () => Gen }[] = [];
      const add = (label: string, score: number, kind: string, uid: number | undefined, run: () => Gen) => todo.push({ o: { label, score, uid, kind }, run });
      const money = this.money(p);
      const seen = new Set<string>();
      for (const c of side.hand) {
        if (seen.has(c.card.id)) continue; // copies are interchangeable
        seen.add(c.card.id);
        if (c.card.sell && !side.t.sold) add(`Sell ${c.card.name}`, side.eddies.length >= 9 || (side.hand.length <= 1 && side.eddies.length >= 5) ? -1 : 45 - this.keep(p, c.card), "sell", c.uid, () => this.sell(p, c));
        const price = this.price(p, c);
        if (c.card.cost != null && price <= money && this.playable(p, c)) {
          const s = this.want(p, c) ?? (c.card.type === "Unit" ? 16 + price * 2 : c.card.type === "Gear" ? (side.field.some((u) => this.power(u) > 0) ? 12 + price : 3) : 8 + price);
          add(this.playLabel(p, c), s, "play", c.uid, () => this.playFrom(p, c, side.hand, false));
        }
      }
      if (this.canCallFree(p)) {
        const panam = this.onField(p, "panam-palmer-strength-through-family").length > 0;
        if (panam) add("Call a Legend (free)", 40, "call", undefined, () => this.call(p, { free: true }));
        else if (money >= 1) add("Call a Legend (1)", 11, "call", undefined, () => this.call(p));
      }
      for (const l of side.legends) if (l.up && l.card.cost != null && (!canSolo(l.card) || this.soloPrice(p, l) > cost(l)) && cost(l) <= this.money(p, l))
        add(`Play ${l.card.name} with Lag (${cost(l)})`, 6 + this.power(l), "play", l.uid, () => this.goSolo(p, l, true));
      for (const l of side.legends) if (l.up && canSolo(l.card) && this.soloPrice(p, l) <= this.money(p))
        add(`${l.card.name}: Go Solo (${this.soloPrice(p, l)})`, 15 + this.power(l) + (l.card.id.startsWith("adam") && this.ps[1 - p].field.length ? 8 : 0), "solo", l.uid, () => this.goSolo(p, l));
      for (const x of this.abilities(p, false)) add(`${x.me.card.name}: ${x.act.text}`, x.dud ? -1 : x.act.ai(this, x.me, p), "use", x.host.uid, () => this.use(p, x));
      let forced = false;
      for (const u of side.field) {
        const t = this.targets(u);
        if (!t.length) continue;
        const must = !!(u.marks[0].must || u.marks[1].must);
        forced ||= must;
        add(`Attack ${t.length > 1 ? "" : t[0] ? `${t[0].card.name} ` : "the Gig area "}with ${u.card.name} (${this.power(u)} power)`, Math.max(...t.map((x) => this.attackScore(u, x))) + (must ? 100 : 0), "attack", u.uid, () => this.attack(p, u));
      }
      if (!forced) add("End turn", 0, "end", undefined, function* () {});
      const [n] = yield { p, prompt: forced ? "Your turn. A Unit must attack before you can end it." : "Your turn", min: 1, max: 1, kind: "main", opts: todo.map((x) => x.o) };
      if (todo[n].o.kind === "end") return;
      yield* todo[n].run();
      yield* this.settle();
    }
  }
  private *sell(p: number, c: Inst): Gen {
    this.take(this.ps[p].hand, c);
    this.ps[p].t.sold = 1;
    this.ps[p].eddies.push(c);
    this.say(p, `${this.who(p)} sells ${c.card.name}.`);
    if (c.card.type === "Gear") for (const g of this.onField(p, "gloria-martinez-on-the-clock")) { const u = yield* this.card(p, "Gloria: +2 power to", this.ps[p].field.filter((x) => x !== g), (x) => this.worth(x)); if (u) u.t.pow = (u.t.pow ?? 0) + 2; }
  }

  private *cash(p: number, n: number): Gen { this.readyEddies(p, n); }
  private *doom(u: Inst): Gen { yield* this.defeat(u); }
  private everyone() { return this.ps.flatMap((s) => [...s.field, ...s.legends, ...s.eddies]); }

  private *turn(p: number, opening: boolean): Gen {
    const side = this.ps[p];
    this.active = p;
    side.turns++;
    this.lastOf7 = side.turns === 7 && this.ps[1 - p].turns === 7;
    this.say(p, `${this.who(p)}, turn ${side.turns}`);
    side.guard = {};
    // Winning is checked before anything else happens.
    if (side.gigs.length >= 7) this.win(p, "Started the turn with seven Gigs.");
    for (const i of this.everyone()) i.marks[p] = {};
    const hanako = this.up(p, "hanako-arasaka-daughter-of-the-emperor");
    if (hanako) this.fire(p, hanako, function* (g) { if (g.pairs(p)) g.draw(p, g.pairs(p)); });
    yield* this.settle();
    for (const i of [...side.field, ...side.legends, ...side.eddies]) if (!(opening && isLegend(i))) this.ready(i);
    this.draw(p);
    yield* this.rollIn(p);
    yield* this.settle();
    yield* this.main(p);

    for (const i of [...side.field, ...side.legends.filter((l) => l.up)]) {
      this.fire(p, i, FX[i.card.id]?.end);
      for (const g of i.gear) this.fire(p, g, FX[g.card.id]?.end);
    }
    for (let k = side.t.dying ?? 0; k > 0; k--) this.later(p, "Dying Night", () => this.cash(p, 2));
    for (const u of this.ps.flatMap((s) => s.field)) if (u.t.caught) this.later(u.t.doomed - 1, `Cyberpsychosis on ${u.card.name}`, () => this.doom(u));
    yield* this.settle();
    for (const i of this.everyone()) { i.t = {}; for (const g of i.gear) g.t = {}; i.lag = false; for (const q of [0, 1]) if (q !== p && i.owner === p) delete i.marks[q].must; }
    for (const s of this.ps) s.t = {};
    this.lastOf7 = false;
    this.checkGigs(); // Overtime may start with somebody already on seven
  }

  *run(): Gen {
    try {
      const first = this.first ?? (this.rand() < 0.5 ? 0 : 1);
      this.say(first, `${this.who(first)} goes first.`);
      for (const l of this.ps[first].legends.slice(0, 2)) l.spent = true;
      for (const p of [first, 1 - first]) {
        this.draw(p, 6);
        const h = this.ps[p].hand;
        const cheap = h.filter((c) => c.card.type === "Unit" && cost(c) <= 3).length;
        if (yield* this.yes(p, "Shuffle these six back and draw six new cards? You can do this once.", cheap && h.some((c) => c.card.sell) ? -1 : 1)) {
          this.ps[p].deck.push(...h.splice(0));
          this.shuffle(this.ps[p].deck);
          this.draw(p, 6);
        }
      }
      for (let n = 0; ; n++) { this.round = n; yield* this.turn(n % 2 ? 1 - first : first, n === 0); }
    } catch (e) {
      if (!(e instanceof Over)) throw e;
    }
  }
}
