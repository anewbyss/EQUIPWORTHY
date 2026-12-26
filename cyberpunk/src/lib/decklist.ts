import type { Card } from "./types";

/**
 * Reads pasted deck lists. Accepts "3 Floor It", "3x Floor It", "Floor It x3", "3,Floor It",
 * "Character: Subtitle" or "Character - Subtitle", card codes such as MS01-100, section
 * headings, and several decks in one paste.
 */
export interface Line {
  /** Position in the paste, used to remember the player's fixes. */
  n: number;
  raw: string;
  qty: number;
  /** Matched card, or undefined when the player has to choose. */
  card?: Card;
  /** True when the match is a spelling correction rather than an exact name. */
  guessed?: boolean;
  options: Card[];
}
export interface ParsedDeck { name: string; lines: Line[] }

const SETS: Record<string, number[]> = {
  MS01: [24855, 24845], SD01: [24859, 24847], SD02: [24858, 24846], EOR01: [24883], NCB01: [24884], PRM01: [24860],
};
const SECTION = /^(?:\W*)(legends?|main ?deck|main|deck|units?|programs?|gears?|sideboard|side ?deck|cards?)\s*(?:[:(\[]?\s*\d*\s*(?:cards?)?\s*[)\]]?\s*:?)\W*$/i;

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function splitQty(s: string): { qty: number; explicit: boolean; name: string } {
  const lead = /^(\d{1,2})\s*(?:[x×]\s*|[,;\t]\s*|\s+)(.+)$/i.exec(s);
  if (lead) return { qty: +lead[1], explicit: true, name: lead[2] };
  const tail = /^(.+?)(?:\s+[x×]\s*|\s*[,;\t]\s*)(\d{1,2})$/i.exec(s) ?? /^(.+?)\s*\((?:x\s*)?(\d{1,2})\)$/i.exec(s);
  if (tail) return { qty: +tail[2], explicit: true, name: tail[1] };
  return { qty: 1, explicit: false, name: s };
}

const CODE = /\b(MS01|SD0[12]|EOR01|NCB01|PRM01)[-\s#]*(B?\d{3}[A-Z]?)\b/i;

export function matchCard(input: string, cards: Card[], legendsOnly?: boolean): { card?: Card; guessed?: boolean; options: Card[] } {
  const code = CODE.exec(input);
  if (code) {
    const num = code[2].toUpperCase();
    const hit = cards.find((c) => c.prints.some((p) => SETS[code[1].toUpperCase()].includes(p.set) && (p.num.toUpperCase() === num || p.num.toUpperCase().replace(/[A-Z]$/, "") === num)));
    if (hit) return { card: hit, options: [] };
  }
  const q = plain(input.replace(CODE, " ").replace(/\[[^\]]*\]/g, " "));
  if (!q) return { options: [] };
  // Try the whole text first, so "(Don't Fear) The Reaper" keeps its brackets, then without trailing notes.
  const bare = plain(input.replace(CODE, " ").replace(/(\S)\s*[([].*$/, "$1"));
  for (const want of [...new Set([q, bare])].filter(Boolean)) {
    const find = (f: (name: string) => boolean) => {
      const hits = cards.filter((c) => f(plain(c.name)));
      // "Adam Smasher" is both a Legend and a Unit: the section it's listed under decides.
      const inSection = legendsOnly == null ? hits : hits.filter((c) => (c.type === "Legend") === legendsOnly);
      return inSection.length ? inSection : hits;
    };
    const exact = find((n) => n === want);
    if (exact.length === 1) return { card: exact[0], options: [] };
    const part = find((n) => n.startsWith(`${want} `) || (want.length > 3 && n.endsWith(` ${want}`)));
    if (part.length === 1) return { card: part[0], options: [] };
    if (part.length > 1) return { options: part };
  }
  const max = Math.min(3, Math.floor(bare.length / 5));
  const near = cards.map((c) => ({ c, d: distance(bare, plain(c.name), max) })).filter((x) => x.d <= max).sort((a, b) => a.d - b.d);
  if (near.length && (near.length === 1 || near[0].d < near[1].d)) return { card: near[0].c, guessed: true, options: [] };
  if (near.length) return { options: near.map((x) => x.c) };
  const words = bare.split(" ").filter((w) => w.length > 3);
  return { options: words.length ? cards.filter((c) => words.some((w) => plain(c.name).split(" ").includes(w))).slice(0, 8) : [] };
}

export function parseLists(text: string, all: Card[]): ParsedDeck[] {
  const cards = all.filter((c) => !c.upcoming);
  const rows = text.split(/\r?\n/).map((r) => r.replace(/^[\s\-*•]+(?=\S)/, "").replace(/^"|"$/g, "").trim());
  const decks: ParsedDeck[] = [];
  let cur: ParsedDeck = { name: "", lines: [] };
  let legends: boolean | undefined;
  const close = () => { if (cur.lines.length) decks.push(cur); };
  const start = (name: string) => { close(); cur = { name, lines: [] }; legends = undefined; };
  const nextRow = (i: number) => rows.slice(i + 1).find((r) => r) ?? "";

  rows.forEach((row, i) => {
    if (!row || /^(\/\/|=+$|-+$)/.test(row) || /^(qty|quantity|count)\b.*\b(name|card)/i.test(row)) return;
    const named = /^(?:#+\s*|(?:deck(?: name)?|name)\s*:\s*)(.+)$/i.exec(row);
    if (named && !SECTION.test(named[1])) return start(named[1].trim());
    const section = SECTION.exec(row);
    if (section) {
      const isLegends = /^legend/i.test(section[1]);
      // A second Legends heading without a name still means a new deck.
      if (isLegends && cur.lines.some((l) => l.card?.type === "Legend")) start("");
      legends = isLegends;
      return;
    }
    const { qty, explicit, name } = splitQty(row);
    if (!qty) return;
    const m = matchCard(name, cards, legends);
    const nextIsLegends = /^\W*legends?\b/i.test(nextRow(i)) && SECTION.test(nextRow(i));
    if (!explicit && (nextIsLegends || (!m.card && !cur.lines.length && !cur.name))) return start(row);
    cur.lines.push({ n: i, raw: row, qty, ...m });
  });
  close();
  return decks;
}

/** Apply the player's choices and split into Legends and main deck. */
export function toDeck(p: ParsedDeck, fixes: Record<number, Card | null>) {
  const legends: string[] = [];
  const cards: Record<string, number> = {};
  const extraLegends: Card[] = [];
  let unmatched = 0;
  for (const l of p.lines) {
    const card = fixes[l.n] === undefined ? l.card : fixes[l.n];
    if (card === null) continue; // skipped on purpose
    if (!card) unmatched++;
    else if (card.type !== "Legend") cards[card.id] = (cards[card.id] ?? 0) + l.qty;
    else if (!legends.includes(card.id)) legends.length < 3 ? legends.push(card.id) : extraLegends.push(card);
  }
  return { legends, cards, extraLegends, unmatched };
}
