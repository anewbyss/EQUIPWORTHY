import type { Card, Color, Deck, Prices } from "./types";
import { COLORS } from "./types";
import { cheapest } from "./market";
import { THEMES, character, rulesText, score, synergy, type Match, type SynergyIndex } from "./synergy";

export const MIN = 40;
export const MAX = 50;
export const COPIES = 3;

export type CardMap = Map<string, Card>;
export type Limits = Record<Color, number>;

export function ramLimits(legends: Card[]): Limits {
  const l: Limits = { Red: 0, Blue: 0, Green: 0, Yellow: 0 };
  for (const c of legends) if (c.color) l[c.color] += c.ram ?? 0;
  return l;
}

/** null = RAM not known yet, so it can't be checked. */
export function fits(card: Card, limits: Limits): boolean | null {
  if (card.ram == null || !card.color) return null;
  return card.ram <= limits[card.color];
}

export interface Resolved { legends: Card[]; main: { card: Card; qty: number }[]; count: number }

/** Cards that are no longer in the catalogue are skipped rather than breaking the page. */
export function resolve(deck: Deck, cards: CardMap): Resolved {
  const legends = deck.legends.flatMap((id) => cards.get(id) ?? []);
  const main = Object.entries(deck.cards).flatMap(([id, qty]) => {
    const card = cards.get(id);
    return card && qty > 0 ? [{ card, qty }] : [];
  });
  main.sort((a, b) => (a.card.cost ?? 99) - (b.card.cost ?? 99) || a.card.name.localeCompare(b.card.name));
  return { legends, main, count: main.reduce((n, x) => n + x.qty, 0) };
}

/** Breaks of the official deck rules. An empty list means the deck is legal. */
export function ruleErrors(r: Resolved): string[] {
  const out: string[] = [];
  if (r.legends.length !== 3) out.push(`Pick exactly 3 Legends (you have ${r.legends.length}).`);
  const names = r.legends.map(character);
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) out.push(`Legends need unique names, and ${dup} is in there twice.`);
  if (r.count < MIN) out.push(`Add ${MIN - r.count} more: the minimum is ${MIN} cards besides Legends.`);
  if (r.count > MAX) out.push(`Cut ${r.count - MAX}: the maximum is ${MAX} cards besides Legends.`);
  const lim = ramLimits(r.legends);
  for (const { card, qty } of r.main) {
    if (card.type === "Legend") out.push(`${card.name} is a Legend, so it can't go in the main deck.`);
    if (qty > COPIES) out.push(`${card.name}: ${qty} copies, and the limit is ${COPIES}.`);
    if (fits(card, lim) === false)
      out.push(`${card.name} needs ${card.ram} ${card.color} RAM; your Legends give ${lim[card.color!]}.`);
    if (card.upcoming) out.push(`${card.name} isn't released yet.`);
  }
  return out;
}

/** Chance of at least one of `good` cards in a `draw`-card hand from `deck` cards. */
export function oddsAtLeastOne(deck: number, good: number, draw: number): number {
  if (good <= 0 || deck <= 0) return 0;
  let miss = 1;
  for (let i = 0; i < Math.min(draw, deck); i++) miss *= Math.max(0, deck - good - i) / (deck - i);
  return 1 - miss;
}

export type Role = "attacker" | "blocker" | "removal" | "draw";
export function roles(c: Card): Role[] {
  const t = rulesText(c);
  const out: Role[] = [];
  if (c.type === "Unit" && (c.power ?? 0) > 0 && !/This Unit can't attack\./.test(t)) out.push("attacker");
  if (c.type !== "Program" && THEMES.find((x) => x.id === "blocker")!.gives(c, t)) out.push("blocker");
  if (/\b(defeat|bottom-deck) (all |a |the )?(other |opposing |ready |spent |rival |Rival's |lowest-power )*Units?\b/i.test(t) || /defeats one of their Units/.test(t))
    out.push("removal");
  if (/\bdraw \d|(add|and add) (it|1|them|a [^.]*|any [^.]*)? ?(from among them )?to your hand/i.test(t)) out.push("draw");
  return out;
}

export interface Tip { level: "warn" | "good"; title: string; text: string }

export function stats(r: Resolved) {
  const sum = (f: (c: Card) => boolean) => r.main.reduce((n, x) => n + (f(x.card) ? x.qty : 0), 0);
  const role = (k: Role) => sum((c) => roles(c).includes(k));
  const curve = Array.from({ length: 8 }, (_, i) => sum((c) => c.cost != null && (i === 7 ? c.cost >= 7 : c.cost === i)));
  return {
    sell: sum((c) => c.sell), early: sum((c) => c.type === "Unit" && c.cost != null && c.cost <= 3), top: sum((c) => (c.cost ?? 0) >= 6),
    attackers: role("attacker"), blockers: role("blocker"), removal: role("removal"), draw: role("draw"), curve,
    types: { Unit: sum((c) => c.type === "Unit"), Program: sum((c) => c.type === "Program"), Gear: sum((c) => c.type === "Gear") },
  };
}

const pc = (n: number) => (n > 0.99 && n < 1 ? "over 99%" : n > 0 && n < 0.01 ? "under 1%" : `${Math.round(n * 100)}%`);

/** Rules of thumb. These are our own judgement, not official rules, so they never block a deck. */
export function deckTips(r: Resolved, ix: SynergyIndex): Tip[] {
  const tips: Tip[] = [];
  const warn = (title: string, text: string) => tips.push({ level: "warn", title, text });
  const good = (title: string, text: string) => tips.push({ level: "good", title, text });
  const lim = ramLimits(r.legends);

  if (r.legends.length === 3) {
    for (const color of COLORS)
      if (lim[color] && r.count >= 20 && !r.main.some((x) => x.card.color === color))
        warn(`No ${color} cards`, `A Legend is giving you ${lim[color]} ${color} RAM you aren't using. Add ${color} cards or swap that Legend.`);
  }

  // Payoffs whose enablers are missing: the most common way a "synergy" deck falls flat.
  const everyone = [...r.legends.map((card) => ({ card, qty: 1 })), ...r.main];
  if (r.count >= 15)
    for (const th of THEMES) {
      const payoffs = everyone.filter((x) => ix.wants.get(x.card.id)?.has(th.id));
      const weight = payoffs.reduce((n, x) => n + (x.card.type === "Legend" ? 3 : x.qty), 0);
      if (weight < 3) continue;
      // A card can't be the only support for itself.
      const support = everyone.filter((x) => ix.gives.get(x.card.id)?.has(th.id));
      const n = support.reduce((s, x) => s + (x.card.type === "Legend" ? 3 : x.qty), 0);
      const names = payoffs.slice(0, 2).map((x) => x.card.name).join(" and ");
      if (n < 4) warn(`${th.title} needs support`, `${names} ${payoffs.length > 1 ? "want" : "wants"} help here, but only ${n ? "a little" : "nothing"} in the deck provides it. Look for a card that ${th.why.replace(/^is a/, "is a")}.`);
      else if (n >= 8 && th.weight >= 2) good(th.title, `${names} ${payoffs.length > 1 ? "have" : "has"} plenty of support.`);
    }

  if (r.count < 20) return tips;
  const s = stats(r);
  const share = (n: number) => n / r.count;
  if (r.count > 44) warn("Trim toward 40", `At ${r.count} cards you see each 3-of less often. Cut your weakest cards unless you have a reason to go bigger.`);
  const sellOdds = oddsAtLeastOne(r.count, s.sell, 6);
  if (share(s.sell) < 0.5) warn("Few cards to sell", `Only ${s.sell} of ${r.count} cards have a Sell tag. Selling one each turn is how your economy grows, so aim for at least half.`);
  else good("Steady economy", `${s.sell} cards can be sold, and ${pc(sellOdds)} of opening hands have at least one.`);
  if (share(s.early) < 0.22) warn("Slow start", `${s.early} Units cost 3 or less, so ${pc(1 - oddsAtLeastOne(r.count, s.early, 6))} of opening hands have none. Try 9 to 12.`);
  if (share(s.top) > 0.2) warn("Top-heavy", `${s.top} cards cost 6 or more. They get stuck in hand early; 4 to 8 is usually plenty.`);
  if (share(s.attackers) < 0.35) warn("Not enough attackers", `${s.attackers} Units can steal Gigs. Stealing is the main way to pull ahead, so aim for 14 or more.`);
  if (s.blockers < 4) warn("Open Gig area", `${s.blockers} Gear or Units can block. Without blockers your rival's attacks on your Gigs go straight through.`);
  if (s.removal < 5) warn("Few answers", `${s.removal} cards remove rival Units. Five or more helps against one big threat.`);
  if (s.draw < 6) warn("Running dry", `${s.draw} cards draw or find more cards. Selling a card every turn empties your hand quickly.`);
  return tips;
}

export interface Suggestion { card: Card; score: number; reasons: Match[]; fills: Role[] }

/** Legal cards with room for another copy, ranked by how well they fit what is already there. */
export function suggest(r: Resolved, pool: Card[], ix: SynergyIndex, limit = 12): Suggestion[] {
  if (!r.legends.length) return [];
  const lim = ramLimits(r.legends);
  const s = stats(r);
  const need: Role[] = r.count < 12 ? [] : (["attacker", "blocker", "removal", "draw"] as Role[]).filter((k) => ({ attacker: s.attackers < 14, blocker: s.blockers < 4, removal: s.removal < 5, draw: s.draw < 6 })[k]);
  const have = new Map(r.main.map((x) => [x.card.id, x.qty]));
  const out: Suggestion[] = [];
  for (const card of pool) {
    if (card.type === "Legend" || card.upcoming || !fits(card, lim) || (have.get(card.id) ?? 0) >= COPIES) continue;
    const reasons: Match[] = [];
    let total = 0;
    for (const l of r.legends) {
      const m = synergy(ix, card, l);
      total += score(m) * 2;
      reasons.push(...m);
    }
    let fromMain = 0;
    for (const x of r.main) {
      const m = synergy(ix, card, x.card);
      fromMain += score(m) * x.qty;
      reasons.push(...m);
    }
    total += fromMain / Math.max(6, r.count / 3);
    const fills = roles(card).filter((k) => need.includes(k));
    total += 3 * fills.length;
    if (!total) continue;
    const seen = new Set<string>();
    out.push({ card, score: total, fills, reasons: reasons.filter((m) => !seen.has(m.theme) && seen.add(m.theme)).slice(0, 2) });
  }
  return out.sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name)).slice(0, limit);
}

/** Cheapest way to buy what the collection is missing. */
export function costToFinish(r: Resolved, ownedCount: (id: string) => number, prices: Prices) {
  let total = 0, missing = 0, unpriced = 0;
  for (const { card, qty } of [...r.legends.map((card) => ({ card, qty: 1 })), ...r.main]) {
    const n = Math.max(0, qty - ownedCount(card.id));
    if (!n) continue;
    missing += n;
    const c = cheapest(card, prices);
    if (c) total += c.price * n;
    else unpriced += n;
  }
  return { total, missing, unpriced };
}

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Turn "alt cunningham / jackie welles: pour one out for me / …" into Legend ids. */
export function trioLegends(name: string, cards: Card[]): string[] {
  const legends = cards.filter((c) => c.type === "Legend" && !c.upcoming && c.ram != null);
  return name.split(" / ").flatMap((part) => legends.find((c) => plain(c.name).startsWith(plain(part)))?.id ?? []);
}

export function deckText(name: string, r: Resolved): string {
  return [name, "", "Legends", ...r.legends.map((c) => `1 ${c.name}`), "", "Main deck", ...r.main.map((x) => `${x.qty} ${x.card.name}`)].join("\n");
}
