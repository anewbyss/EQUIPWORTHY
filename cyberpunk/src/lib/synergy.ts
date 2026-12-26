import type { Card } from "./types";

/**
 * Synergy rules. Each card's text says what it WANTS (a payoff) and what it GIVES (an enabler).
 * Two cards work together when one gives what the other wants. No hidden scoring: every match
 * carries the sentence shown to the player.
 */
export interface Theme {
  id: string;
  title: string;
  blurb: string;
  /** How much one match is worth. Narrow themes score higher than common ones. */
  weight: number;
  wants: (c: Card, text: string) => boolean;
  gives: (c: Card, text: string) => boolean;
  /** Reads as "<giver> <why>". */
  why: string;
}

/** Card text without reminder text, which describes rules rather than what the card does. */
export const rulesText = (c: Card) => c.text.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ");
const sentences = (t: string) => t.split(/(?<=[.•])\s+/);
const some = (t: string, yes: RegExp, no?: RegExp) => sentences(t).some((s) => yes.test(s) && !(no && no.test(s)));

export const THEMES: Theme[] = [
  {
    id: "gig-high", title: "Big Gigs", weight: 2,
    blurb: "Push your Gig values up for 8+ bonuses, or to stay ahead on Street Cred.",
    wants: (_c, t) =>
      /8\+ value|friendly max Gig|friendly d20|have more Street Cred|less than 20 Street Cred|less Street Cred than a Rival, they/.test(t) &&
      !/more Street Cred than a Rival, discard/.test(t),
    gives: (_c, t) => /increase (a Gig|it) (by )?up to|increase it by|adjust a Gig|set a player's Gig|swap a friendly Gig/i.test(t),
    why: "raises Gig values",
  },
  {
    id: "gig-low", title: "Min Gigs", weight: 3,
    blurb: "Drop your dice to their lowest value. You trade Street Cred for powerful Blue effects.",
    wants: (_c, t) => /min Gigs?\b|less Street Cred than a Rival(?!, they)|more Street Cred than a Rival, discard/.test(t),
    gives: (_c, t) => /decrease a (friendly )?Gig|adjust a Gig/i.test(t),
    why: "lowers Gig values",
  },
  {
    id: "gig-exact", title: "Dialed-in Gigs", weight: 2,
    blurb: "Pairs, evens, odds or exact matches. You need ways to nudge a die to the right number.",
    wants: (_c, t) => /value-pair|even number|even value|odd value|value is even|different values|equals? (to )?(the value of )?(a|any) friendly Gig/.test(t),
    gives: (_c, t) => /adjust a Gig|(increase|decrease) a (friendly )?Gig|set a (player's )?Gig|swap a friendly Gig/i.test(t),
    why: "sets Gigs to the number you need",
  },
  {
    id: "gear", title: "Gear up", weight: 2,
    blurb: "Cards that pay you for equipping Gear, finding it, or losing it.",
    wants: (c, t) => {
      const own = t.replace(/defeat a (rival )?Gear/gi, "").replace(/an? (rival )?unequipped/gi, "");
      return c.type !== "Gear" && /\bequipped\b|\bGears?\b/.test(own);
    },
    gives: (c) => c.type === "Gear",
    why: "is Gear to equip",
  },
  {
    id: "program", title: "Program chain", weight: 2,
    blurb: "Payoffs for playing, finding, discarding or replaying Programs.",
    // "BRAINDANCE Program" is a tag want, handled below, so it is not counted twice.
    wants: (_c, t) => /\bPrograms?\b/.test(t.replace(/this Program/gi, "").replace(/\b[A-Z]{3,} Programs?/g, "")),
    gives: (c) => c.type === "Program",
    why: "is a Program",
  },
  {
    id: "trash", title: "Back from the trash", weight: 2,
    blurb: "Fill your trash, then play or pick up what lands there.",
    wants: (_c, t) => /(from|in) your (hand or )?trash/.test(t),
    gives: (_c, t) => some(t, /\btrash (\d|1|the top)|\bdiscard (\d|a |your|their)|you may trash it|trash it\b/i, /Rival discards|rival discards/),
    why: "puts cards in your trash",
  },
  {
    id: "spent", title: "Tap them down", weight: 2,
    blurb: "Spend rival Units first: only spent Units can be attacked, and some cards only hit spent ones.",
    wants: (_c, t) => /spent (rival )?Units?\b/.test(t),
    gives: (_c, t) => /spend (a|all) rival Units?|Spend this Unit and a rival Unit/i.test(t),
    why: "spends rival Units",
  },
  {
    id: "power-zero", title: "Shrink and bury", weight: 4,
    blurb: "Cut a rival Unit to 0 power, then bottom-deck it.",
    wants: (_c, t) => /rival Units? with power 0/.test(t),
    gives: (_c, t) => /rival Units? -\d+ power|rival Unit loses power/i.test(t),
    why: "cuts rival power",
  },
  {
    id: "fight", title: "Pick fights", weight: 1,
    blurb: "Rewards for winning fights, backed by power boosts.",
    wants: (_c, t) => /wins a fight|has power \d\+/.test(t),
    gives: (c, t) => (c.type === "Gear" && (c.power ?? 0) >= 2) || /(give|have|has) [^.]*\+\d+ power/i.test(t),
    why: "adds power to win fights",
  },
  {
    id: "legends-up", title: "Everyone face-up", weight: 3,
    blurb: "Flip Legends early with free Calls, then cash in on having them face-up.",
    wants: (_c, t) => /face-up Legend|Legends are face-up/.test(t),
    gives: (_c, t) => /Call (a Legend|it) for free/.test(t),
    why: "Calls Legends for free",
  },
  {
    id: "go-solo", title: "Go Solo", weight: 3,
    blurb: "Legends that hit the field themselves, plus the cards that help them do it.",
    wants: (_c, t) => /friendly Legend steals|Legend may use \[GO SOLO\]|has \[GO SOLO\]/.test(t),
    gives: (c, t) => c.type === "Legend" && t.replace(/has \[GO SOLO\]/g, "").includes("[GO SOLO]"),
    why: "is a Legend that can Go Solo",
  },
  {
    id: "blocker", title: "Hold the line", weight: 2,
    blurb: "Extra value whenever your Units block.",
    wants: (_c, t) => /friendly Unit uses \[BLOCKER\]/.test(t),
    gives: (c, t) => c.type !== "Program" && /\[BLOCKER\]/.test(t) && !/(with|uses) \[BLOCKER\](?!.*\. \[BLOCKER\])/.test(t.replace(/When this Unit uses \[BLOCKER\]/g, "")),
    why: "can block",
  },
  {
    id: "steal", title: "Smash and grab", weight: 2,
    blurb: "Bonuses when your Units steal Gigs, with ways to get attacks through.",
    wants: (_c, t) => /(friendly|GANGER) Unit steals/.test(t),
    gives: (_c, t) => /can't be blocked|\[ADRENALINE\]|\[BREACH\]|also steals a Gig|steal a rival Gig/.test(t),
    why: "helps steal Gigs",
  },
];

interface TagWant { tag: string; type?: string }

/** Tags a card asks for, e.g. "ARASAKA Units" → Arasaka on Units. Tags it only fights against are skipped. */
export function tagWants(c: Card, allTags: string[]): TagWant[] {
  const t = rulesText(c).replace(/"[^"]*"/g, "");
  const out: TagWant[] = [];
  for (const s of sentences(t)) {
    if (/If that Unit is an/.test(s)) continue;
    for (const tag of allTags) {
      const T = tag.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = new RegExp(`(against )?\\b${T}\\b(?:(?: or [A-Z' ]+?)? (Unit|Gear|Program|Legend))?`).exec(s);
      if (m && !m[1] && !out.some((o) => o.tag === tag)) out.push({ tag, type: m[2] });
    }
  }
  return out;
}

export interface Match { theme: string; title: string; weight: number; text: string }

export interface SynergyIndex {
  wants: Map<string, Set<string>>;
  gives: Map<string, Set<string>>;
  tags: Map<string, TagWant[]>;
}

export const character = (c: Card) => c.name.split(" - ")[0];

export function buildIndex(cards: Card[]): SynergyIndex {
  const allTags = [...new Set(cards.flatMap((c) => c.tags))];
  const ix: SynergyIndex = { wants: new Map(), gives: new Map(), tags: new Map() };
  for (const c of cards) {
    const t = rulesText(c);
    ix.wants.set(c.id, new Set(THEMES.filter((x) => x.wants(c, t)).map((x) => x.id)));
    ix.gives.set(c.id, new Set(THEMES.filter((x) => x.gives(c, t)).map((x) => x.id)));
    ix.tags.set(c.id, tagWants(c, allTags));
  }
  return ix;
}

function oneWay(ix: SynergyIndex, payoff: Card, giver: Card): Match[] {
  const out: Match[] = [];
  for (const th of THEMES)
    if (ix.wants.get(payoff.id)?.has(th.id) && ix.gives.get(giver.id)?.has(th.id))
      out.push({ theme: th.id, title: th.title, weight: th.weight, text: `${giver.name} ${th.why}, which ${payoff.name} rewards.` });
  for (const w of ix.tags.get(payoff.id) ?? []) {
    const typeOk = !w.type || giver.type === w.type || (w.type === "Unit" && ix.gives.get(giver.id)?.has("go-solo"));
    if (giver.tags.includes(w.tag) && typeOk)
      out.push({ theme: `tag:${w.tag}`, title: w.tag, weight: 3, text: `${payoff.name} looks for ${w.tag} cards, and ${giver.name} is one.` });
  }
  const named = /named "([^"]+)"/.exec(payoff.text)?.[1];
  if (named && giver.type !== "Program" && character(giver) === named)
    out.push({ theme: "name", title: named, weight: 4, text: `${payoff.name} has a bonus for ${named}.` });
  return out;
}

/** Why two cards work together, strongest first. One line per theme. */
export function synergy(ix: SynergyIndex, a: Card, b: Card): Match[] {
  if (a.id === b.id) return [];
  const seen = new Set<string>();
  return [...oneWay(ix, a, b), ...oneWay(ix, b, a)]
    .filter((m) => !seen.has(m.theme) && seen.add(m.theme))
    .sort((x, y) => y.weight - x.weight);
}

export const score = (m: Match[]) => m.reduce((n, x) => n + x.weight, 0);

export function partners(ix: SynergyIndex, card: Card, pool: Card[]): { card: Card; matches: Match[]; score: number }[] {
  return pool
    .map((c) => ({ card: c, matches: synergy(ix, card, c) }))
    .filter((x) => x.matches.length)
    .map((x) => ({ ...x, score: score(x.matches) }))
    .sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name));
}
