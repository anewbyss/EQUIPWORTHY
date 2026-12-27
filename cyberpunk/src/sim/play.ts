import { character, type SynergyIndex } from "../lib/synergy";
import { COPIES, MIN, fits, ramLimits, roles, ruleErrors, suggest, trioLegends, type CardMap, type Resolved } from "../lib/deck";
import type { Card, Meta } from "../lib/types";
import { Game, rng, type Request, type Setup } from "./engine";
import { FX } from "./cards";

export type Level = "rookie" | "veteran";
export const LEVELS: [Level, string][] = [["rookie", "Rookie"], ["veteran", "Veteran"]];

/**
 * The computer's answer. It takes the best-scoring options and skips optional ones that aren't worth
 * it. A Rookie misjudges options and sometimes ends the turn early.
 */
export function pick(q: Request, level: Level, rand: () => number): number[] {
  const blur = level === "rookie" ? 26 : 0.01;
  const s = q.opts.map((o, i) => ({ i, v: o.score + (rand() - 0.5) * blur }));
  s.sort((a, b) => b.v - a.v);
  return s.filter((x, n) => n < q.min || (n < q.max && x.v > 0)).map((x) => x.i);
}

export const setup = (name: string, r: Resolved): Setup => ({ name, legends: r.legends, main: r.main.flatMap((x) => Array.from({ length: x.qty }, () => x.card)) });

/** Released cards with rules text the simulator doesn't know, such as a set added after this version. */
export function unknownCards(r: Resolved): Card[] {
  return [...r.legends, ...r.main.map((x) => x.card)].filter((c) => c.text.trim() && !FX[c.id]);
}

/** A game driven by recorded answers, so it can be replayed, undone and picked up after a reload. */
export interface Start { decks: [Setup, Setup]; seed: number; level: Level; first?: number }
export interface Table { game: Game; ask: Request | null; /** Log length when the person last acted. */ mark: number; used: number }
export function replay(s: Start, answers: number[][], me = 0): Table {
  const game = new Game(s.decks, s.seed, s.first);
  const rand = rng(s.seed ^ 0x5bd1e995);
  const run = game.run();
  let step = run.next(), used = 0, mark = 0;
  while (!step.done) {
    const q = step.value;
    if (q.p !== me) { step = run.next(pick(q, s.level, rand)); continue; }
    const a = answers[used];
    const ok = a && a.length >= q.min && a.length <= q.max && a.every((n) => n >= 0 && n < q.opts.length) && new Set(a).size === a.length;
    if (!ok) return { game, ask: q, mark, used };
    used++;
    mark = game.log.length;
    step = run.next(a);
  }
  return { game, ask: null, mark, used };
}

export interface Result { winner: number; first: number; turns: number; why: string }
/** Computer against computer, start to finish. */
export function autoGame(decks: [Setup, Setup], seed: number, levels: [Level, Level] = ["veteran", "veteran"], first = seed % 2): Result {
  const game = new Game(decks, seed, first);
  const rand = rng(seed ^ 0x5bd1e995);
  const run = game.run();
  let step = run.next();
  for (let n = 0; !step.done; n++) {
    if (n > 20000) throw new Error("Game did not finish");
    step = run.next(pick(step.value, levels[step.value.p], rand));
  }
  return { winner: game.over!.winner, first, turns: Math.max(...game.ps.map((p) => p.turns)), why: game.over!.why };
}

export interface Tally { games: number; wins: number; firstGames: number; firstWins: number; turns: number }
export const emptyTally = (): Tally => ({ games: 0, wins: 0, firstGames: 0, firstWins: 0, turns: 0 });
export function add(t: Tally, r: Result): Tally {
  const won = r.winner === 0 ? 1 : 0, f = r.first === 0 ? 1 : 0;
  return { games: t.games + 1, wins: t.wins + won, firstGames: t.firstGames + f, firstWins: t.firstWins + (f && won), turns: t.turns + r.turns };
}
/** 95% Wilson interval: how far off a win rate from this many games could easily be. */
export function interval(wins: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96, p = wins / n, d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d, half = (z / d) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** A legal 40-card deck around three Legends: synergy first, then a sensible cost curve and jobs. */
export function autoBuild(legends: Card[], pool: Card[], ix: SynergyIndex): Resolved {
  const lim = ramLimits(legends);
  const usable = pool.filter((c) => c.type !== "Legend" && !c.upcoming && c.cost != null && c.ram != null && fits(c, lim));
  const main: Resolved["main"] = [];
  const now = (): Resolved => ({ legends, main, count: main.reduce((n, x) => n + x.qty, 0) });
  const sum = (f: (c: Card) => boolean) => main.reduce((n, x) => n + (f(x.card) ? x.qty : 0), 0);
  while (now().count < MIN) {
    const r = now(), left = usable.filter((c) => !main.some((x) => x.card === c));
    if (!left.length) break;
    const syn = new Map(suggest(r, left, ix, left.length).map((x) => [x.card.id, x.score]));
    const rate = (c: Card) => {
      const cost = c.cost!, is = roles(c);
      let s = Math.min(14, syn.get(c.id) ?? 0) + (c.sell ? 3 : 0);
      if (c.type === "Unit") s += sum((x) => x.type === "Unit") < 20 ? 7 : -3;
      if (c.type === "Gear") s += sum((x) => x.type === "Gear") < 6 ? 1 : -7;
      if (cost <= 3 && c.type === "Unit" && sum((x) => x.type === "Unit" && (x.cost ?? 0) <= 3) < 12) s += 5;
      if (cost >= 6) s -= sum((x) => (x.cost ?? 0) >= 6) >= 6 ? 30 : 2;
      if (is.includes("attacker") && sum((x) => roles(x).includes("attacker")) < 15) s += 3 + (c.power ?? 0) / Math.max(1, cost);
      if (is.includes("removal") && sum((x) => roles(x).includes("removal")) < 6) s += 5;
      if (is.includes("blocker") && sum((x) => roles(x).includes("blocker")) < 5) s += 4;
      if (is.includes("draw") && sum((x) => roles(x).includes("draw")) < 8) s += 3;
      return s;
    };
    const best = left.map((c) => ({ c, s: rate(c) })).sort((a, b) => b.s - a.s || a.c.id.localeCompare(b.c.id))[0].c;
    main.push({ card: best, qty: Math.min(COPIES, MIN - r.count) });
  }
  return now();
}

export interface Rival { id: string; name: string; r: Resolved; note: string }
// Used when the tournament data can't be loaded.
const FALLBACK = ["alt cunningham / hanako arasaka / jackie welles: pour one out for me", "jackie welles: mama's favorite / padre / v: streetkid", "adam smasher / river ward / viktor vektor"];
export function rivals(meta: Meta | null, cards: CardMap, ix: SynergyIndex): Rival[] {
  const pool = [...cards.values()];
  const trios = meta?.trios.length ? meta.trios.map((t) => ({ name: t.name, note: `Legends from ${t.decks} tournament ${t.decks === 1 ? "deck" : "decks"}` })) : FALLBACK.map((name) => ({ name, note: "Tournament Legends" }));
  return trios.flatMap(({ name, note }) => {
    const legends = trioLegends(name, pool).flatMap((id) => cards.get(id) ?? []);
    if (legends.length !== 3) return [];
    const r = autoBuild(legends, pool, ix);
    return ruleErrors(r).length ? [] : [{ id: `trio:${legends.map((l) => l.id).join("+")}`, name: legends.map(character).join(", "), r, note }];
  });
}
