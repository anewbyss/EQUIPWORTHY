import type { Card } from "./types";
import { character } from "./synergy";

/**
 * Rules and scenario search. It reads a plain question, finds the cards in it, puts each of their
 * effects at its moment in the turn, and says which comes first. Everything is worked out from the
 * printed text and the tables below, so the same question always gets the same answer.
 */
export type Source = "guide" | "text" | "reading";
export const SOURCES: Record<Source, string> = { guide: "Official gameplay guide", text: "Printed card text", reading: "Our reading, not an official ruling" };

export type StepId = "win" | "ready" | "draw" | "gig" | "sell" | "call" | "play" | "solo" | "ability" | "declare" | "spend" | "attack" | "react" | "block" | "fight" | "won" | "steal" | "stolen" | "defeated" | "end" | "expire";
export interface Step { id: StepId; phase: "Start of turn" | "Main phase" | "Attack" | "End of turn"; title: string; text: string; source: Source }

/** Every moment in a turn, in order. Main-phase steps can happen in any order and more than once. */
export const STEPS: Step[] = [
  { id: "win", phase: "Start of turn", title: "Check for a win", text: "If you already have seven Gigs, you win before taking a new one.", source: "guide" },
  { id: "ready", phase: "Start of turn", title: "Ready your cards", text: "Turn your spent Units, Legends and Eddies upright. On the first turn of the game, the first player's two spent Legends stay spent.", source: "guide" },
  { id: "draw", phase: "Start of turn", title: "Draw 1", text: "If your deck is empty when you must draw, your rival wins. \"At the start of your turn\" effects belong to this phase too.", source: "guide" },
  { id: "gig", phase: "Start of turn", title: "Take and roll a Gig", text: "Take any die from your fixer area, with the d20 last, and roll it. Effects that care about rolling happen now.", source: "guide" },
  { id: "sell", phase: "Main phase", title: "Sell a card", text: "Once per turn, turn a card with a Sell tag into an Eddie.", source: "guide" },
  { id: "call", phase: "Main phase", title: "Call a Legend", text: "Once per turn, pay 1 to flip a random face-down Legend. Its Call effect happens as it flips.", source: "guide" },
  { id: "play", phase: "Main phase", title: "Play a card", text: "Pay the cost, then do its Play effect. A new Unit has Lag: it can't attack or spend itself for an effect this turn.", source: "guide" },
  { id: "solo", phase: "Main phase", title: "Go Solo", text: "Pay a face-up Legend's cost to put it on the field ready. It can attack this turn.", source: "guide" },
  { id: "ability", phase: "Main phase", title: "Use an ability", text: "Pay what's printed before the effect, such as Eddies or spending the card, then do the effect.", source: "guide" },
  { id: "declare", phase: "Attack", title: "Choose the target", text: "Pick a ready Unit without Lag, then a spent rival Unit or the rival's Gig area. The kind of attack is locked in now.", source: "guide" },
  { id: "spend", phase: "Attack", title: "Spend the attacker", text: "Turn it sideways. \"When this Unit is spent\" effects happen here, before your rival can react and before any Gig is stolen. The same effects happen if the card is spent for another reason, such as blocking.", source: "guide" },
  { id: "attack", phase: "Attack", title: "Attack effects", text: "Attack effects on the Unit and its Gear happen, still before your rival reacts.", source: "guide" },
  { id: "react", phase: "Attack", title: "Rival reacts", text: "The defender may use any number of reactions: Quick cards and abilities, one Call if they haven't Called this turn, and a Blocker.", source: "guide" },
  { id: "block", phase: "Attack", title: "Block", text: "A ready Blocker is spent and becomes the target. The attack turns into a fight, so no Gig is stolen even if the attacker wins.", source: "guide" },
  { id: "fight", phase: "Attack", title: "Fight", text: "Compare power. The lower one is defeated; on a tie, both are.", source: "guide" },
  { id: "won", phase: "Attack", title: "After the fight", text: "Effects for winning or losing the fight happen.", source: "reading" },
  { id: "steal", phase: "Attack", title: "Steal", text: "The attacker takes one Gig of their choice, plus one more for every 10 power. At 0 power it takes nothing.", source: "guide" },
  { id: "stolen", phase: "Attack", title: "After the steal", text: "\"When this Unit steals\" effects happen. The stolen Gig is already yours, so it counts as a friendly Gig.", source: "reading" },
  { id: "defeated", phase: "Attack", title: "Defeated effects", text: "The Unit and its Gear go to the trash and Defeated effects happen. This applies whenever a Unit is defeated, not only in attacks.", source: "guide" },
  { id: "end", phase: "End of turn", title: "End of turn effects", text: "Anything that says \"at the end of your turn\" happens.", source: "text" },
  { id: "expire", phase: "End of turn", title: "Things wear off", text: "Lag and \"this turn\" effects end. \"Until your next turn\" effects stay.", source: "guide" },
];
const AT = Object.fromEntries(STEPS.map((s, i) => [s.id, i])) as Record<StepId, number>;
export const stepOf = (id: StepId) => STEPS[AT[id]];

export type Scene = "gigs" | "unit" | "turn";
export const SCENES: [Scene, string][] = [["gigs", "Attack on Gigs"], ["unit", "Attack on a Unit"], ["turn", "Whole turn"]];
const FLOW: Record<Scene, StepId[]> = {
  gigs: ["declare", "spend", "attack", "react", "block", "steal", "stolen", "end"],
  unit: ["declare", "spend", "attack", "react", "block", "fight", "won", "defeated", "end"],
  turn: STEPS.map((s) => s.id),
};
export const flow = (scene: Scene) => FLOW[scene].map(stepOf);

// ---------- when each line of a card happens ----------
export interface Moment { card: Card; text: string; steps: StepId[] }
const WHEN: [RegExp, StepId][] = [
  [/start of your turn|when you roll/i, "draw"],
  [/end of (your|this) turn/i, "end"],
  [/\[CALL\]/, "call"],
  [/\[PLAY\]|^Play this|when you play|time you play|play your first/i, "play"],
  [/\[GO SOLO\]|use \[GO SOLO\]/, "solo"],
  [/\bis spent\b/i, "spend"],
  [/\[ATTACK\]|Units? attacks? each turn|while attacking|next time this Unit attacks/i, "attack"],
  [/\[QUICK\]/, "react"],
  [/\[BLOCKER\]/, "block"],
  [/while fighting|fights? this turn|in a fight|wins all fights/i, "fight"],
  [/(wins|loses) a fight/i, "won"],
  [/would steal|steals 1 fewer|can't steal/i, "steal"],
  [/(?<!would )\bsteals? (a|1 or more|\w+ or more) (Gigs?|d\d+)|time another friendly Unit steals/i, "stolen"],
  [/\[DEFEATED\]|would be defeated|\bis defeated\b/i, "defeated"],
];
const plainText = (c: Card) => c.text.replace(/\([^)]*\)/g, " ");

/** Split a card into its separate effects. Bullets stay with the line that introduces them. */
export function moments(card: Card): Moment[] {
  const lines: string[] = [];
  for (const raw of plainText(card).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    if (raw.startsWith("•") && lines.length) { lines[lines.length - 1] += ` ${raw}`; continue; }
    // "[ATTACK] … . At the end of your turn, …" is two effects on one line.
    const cut = raw.search(/(?<=\. )At the end of your turn/);
    lines.push(...(cut > 0 ? [raw.slice(0, cut).trim(), raw.slice(cut)] : [raw]));
  }
  return lines.map((text) => {
    const program = card.type === "Program";
    let steps = WHEN.filter(([re]) => re.test(text)).map(([, s]) => s);
    if (program) steps = text.includes("[QUICK]") ? ["play", "react"] : ["play"];
    // An ability is used when you choose to; words later in its text describe what it does.
    else if (/^\d* ?(Eddies )?\[SPEND\]|^\[QUICK\]/.test(text)) steps = text.includes("[QUICK]") ? ["ability", "react"] : ["ability"];
    // The bracketed trigger decides the moment; "[PLAY] … [BLOCKER]" on one line gives, it doesn't block.
    else if (/^\[(PLAY|CALL|ATTACK|DEFEATED)\]/.test(text)) {
      const lead = text.match(/^(\[(PLAY|CALL|ATTACK|DEFEATED)\] ?)+/)![0];
      steps = [["[PLAY]", "play"], ["[CALL]", "call"], ["[ATTACK]", "attack"], ["[DEFEATED]", "defeated"]].filter(([t]) => lead.includes(t)).map(([, s]) => s as StepId);
    } else if (/^(When|If|The first time|At the)/.test(text) && steps.length > 1) {
      const first = text.split(",")[0];
      const lead = WHEN.filter(([re]) => re.test(first)).map(([, s]) => s);
      if (lead.length) steps = lead;
    }
    return { card, text, steps: [...new Set(steps)] };
  });
}

// ---------- finding cards in a question ----------
const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export interface Found { cards: Card[]; /** Names that fit several cards, for the person to choose. */ unsure: { said: string; options: Card[] }[]; words: string[] }
export function findCards(question: string, all: Card[]): Found {
  const pool = all.filter((c) => !c.upcoming || c.text);
  const vocab = new Map<string, Card[]>();
  for (const c of pool) for (const t of new Set(norm(c.name).split(" "))) vocab.set(t, [...(vocab.get(t) ?? []), c]);
  // Ordinary words can't identify a card on their own.
  const common = new Set(norm(pool.map((c) => `${plainText(c)} ${c.tags.join(" ")}`).join(" ") + STEPS.map((s) => ` ${s.title} ${s.text}`).join("") + RULINGS.map((r) => ` ${r.q} ${r.a}`).join("")).split(" "));
  for (const w of "time last first best good street night city edge black delicate family peace trust streets desire hill sword pistol wild memories relapse surveillance assembly consumed operator security squad heavy bond party after shield memory guardian sentinel".split(" ")) common.add(w);

  // "zeta tech" is how people type "Zetatech".
  const raw = norm(question).split(" ").filter(Boolean);
  const words: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const two = raw[i] + (raw[i + 1] ?? "");
    if (raw[i + 1] && two.length >= 6 && vocab.has(two) && !(vocab.has(raw[i]) && vocab.has(raw[i + 1]))) (words.push(two), i++);
    else words.push(raw[i]);
  }
  const hits = new Map<Card, number>();
  const unsure = new Map<string, Card[]>();
  const taken = new Array(words.length).fill(false);
  const spans: { key: string; cards: Card[] }[] = [];
  const add = (key: string, c: Card) => { const s = spans.find((x) => x.key === key); s ? s.cards.includes(c) || s.cards.push(c) : spans.push({ key, cards: [c] }); };
  for (const c of pool) { add(norm(c.name), c); if (c.name.includes(" - ")) for (const part of c.name.split(" - ")) add(norm(part), c); }
  spans.sort((a, b) => b.key.length - a.key.length);
  const claim = (from: number, n: number, cards: Card[]) => {
    if (taken.slice(from, from + n).some(Boolean)) return;
    taken.fill(true, from, from + n);
    if (cards.length === 1) { if (!hits.has(cards[0])) hits.set(cards[0], from); }
    else unsure.set(words.slice(from, from + n).join(" "), cards);
  };
  // Exact names first, longest first, then small typos in longer names, then a telling single word.
  for (const fuzzy of [false, true])
    for (const { key, cards } of spans) {
      const n = key.split(" ").length, tight = key.replace(/ /g, "");
      if (n === 1 && (key.length < (fuzzy ? 8 : 5) || common.has(key))) continue;
      if (fuzzy && tight.length < 8) continue;
      for (let i = 0; i + n <= words.length; i++) {
        const said = words.slice(i, i + n).join("");
        if (fuzzy ? distance(said, tight, tight.length > 12 ? 2 : 1) <= (tight.length > 12 ? 2 : 1) : said === tight) claim(i, n, cards);
      }
    }
  words.forEach((w, i) => {
    const cards = vocab.get(w);
    if (taken[i] || !cards || w.length < 4 || common.has(w)) return;
    if ([...hits.keys()].some((c) => cards.includes(c)) || [...unsure.values()].some((o) => o.some((c) => cards.includes(c)))) return; // a short way to say one already found
    if (cards.length <= 5) claim(i, 1, cards);
  });
  // "Goro Takemura, Hands Unclean": the subtitle settles which one.
  for (const [said, options] of unsure) if (options.some((c) => hits.has(c))) unsure.delete(said);
  const list = [...hits.entries()].sort((a, b) => a[1] - b[1]).map(([c]) => c);
  return { cards: list, unsure: [...unsure].map(([said, options]) => ({ said, options })), words };
}

// ---------- the verdict ----------
export interface Verdict { tone: "yes" | "no" | "same" | "order"; head: string; why: string; notes: { text: string; source: Source }[] }
const nick = (c: Card) => (c.name.includes(" - ") && c.type !== "Gear" ? character(c) : c.name);

/** Where a card is mentioned, using any telling word from its name. */
function mentions(words: string[], c: Card, others: Card[]): number[] {
  const mine = norm(c.name).split(" ").filter((t) => t.length >= 4 && !others.some((o) => o !== c && norm(o.name).split(" ").includes(t)));
  return words.flatMap((w, i) => (mine.some((t) => t === w || (t.length > 7 && distance(t, w, 1) <= 1)) ? [i] : []));
}

export function guessScene(question: string, cards: Card[]): Scene {
  const q = ` ${norm(question)} `;
  if (/ turn (order|structure|steps?|sequence)| whole turn| phases? /.test(q) && !/ attack| steal| fight| block/.test(q)) return "turn";
  if (/ (steal|steals|stealing|stole|stolen) /.test(q) || / attack\w* (?:\w+ ){0,4}gigs? /.test(q)) return "gigs";
  if (/ (fight|fights|fighting) | attack\w* (?:\w+ ){0,4}units? /.test(q)) return "unit";
  const steps = cards.flatMap(moments).flatMap((m) => m.steps);
  if (steps.includes("stolen") || steps.includes("steal")) return "gigs";
  if (steps.some((s) => s === "fight" || s === "won")) return "unit";
  if (/ (attack\w*|block\w*|react\w*) /.test(q) || steps.some((s) => ["spend", "attack", "react", "block"].includes(s))) return "gigs";
  return "turn";
}

const CHANGES_GIG = /\b(adjust|increase|decrease|swap|set)\b[^.]*\bGig/i;
const READS_GIG = /value|min Gig|max Gig|Street Cred/i;

/** Compare the two cards the question is about. Null when there aren't two timed effects to compare. */
export function judge(question: string, found: Card[], scene: Scene): Verdict | null {
  const inScene = (c: Card) => moments(c).flatMap((m) => m.steps.filter((s) => FLOW[scene].includes(s)).slice(0, 1).map((step) => ({ m, step })));
  const timed = found.map((c) => ({ c, at: inScene(c) })).filter((x) => x.at.length);
  if (timed.length < 2) return null;
  const words = findCards(question, found).words;
  const pivot = words.findIndex((w) => w === "before" || w === "after");
  let a = timed[0], b = timed[1], asked: "before" | "after" | null = null;
  if (pivot >= 0) {
    const cards = timed.map((x) => x.c);
    const near = (side: -1 | 1) => timed.map((x) => ({ x, d: Math.min(...mentions(words, x.c, cards).filter((i) => Math.sign(i - pivot) === side).map((i) => Math.abs(i - pivot)), 999) })).filter((y) => y.d < 999).sort((p, q) => p.d - q.d)[0]?.x;
    const left = near(-1), right = near(1);
    if (left && right && left !== right) { a = left; b = right; asked = words[pivot] as "before" | "after"; }
  }
  // A card with several timed effects is judged on the pair that sits closest together.
  const pairs = a.at.flatMap((x) => b.at.map((y) => ({ x, y, gap: Math.abs(AT[x.step] - AT[y.step]) }))).sort((p, q) => Number(p.gap === 0) - Number(q.gap === 0) || p.gap - q.gap);
  const { x, y } = pairs[0];
  const A = nick(a.c), B = nick(b.c), sa = stepOf(x.step), sb = stepOf(y.step);
  const loose = [sa, sb].some((s) => s.phase === "Main phase" || s.id === "defeated") && [sa, sb].every((s) => s.phase === "Main phase" || s.phase === "Attack");
  if (loose && x.step !== y.step)
    return { tone: "same", head: `Either can come first, depending on what you do.`, why: `${A} happens at "${sa.title}" and ${B} happens at "${sb.title}". In your main phase you can sell, Call, play, use abilities and attack in any order, but each attack has to finish before you do anything else.`, notes: [] };
  if (x.step === y.step)
    return { tone: "same", head: `${A} and ${B} happen at the same moment.`, why: `Both belong to "${sa.title}".`, notes: [{ text: "The gameplay guide doesn't say who picks the order when two effects land together. Many card games let the player who controls them choose. Agree on it before you play, or ask a judge at an event.", source: "reading" }] };
  const aFirst = AT[x.step] < AT[y.step];
  const [p, q, P, Q] = aFirst ? [x, y, A, B] : [y, x, B, A];
  const yes = asked && (asked === "before") === aFirst;
  const notes: Verdict["notes"] = [];
  if (CHANGES_GIG.test(p.m.text) && READS_GIG.test(q.m.text))
    notes.push({ text: `${Q} looks at Gig values when it happens, so ${P}'s change counts${q.step === "stolen" ? ", and so does the Gig you just stole" : ""}. Plan ahead: you can't go back and use ${P} once you see how the ${q.step === "stolen" ? "steal" : "next step"} turned out.`, source: "reading" });
  if (q.step === "stolen" || q.step === "steal")
    notes.push({ text: `Your rival reacts in between. If they block or stop the steal, ${P} has still happened, but ${q.step === "stolen" ? `${Q} doesn't trigger` : `there may be nothing left for ${Q}`}.`, source: "guide" });
  if (p.step === "react" || q.step === "react")
    notes.push({ text: `Only the player being attacked can use Quick here. The attacker can use ${p.step === "react" ? P : Q} before or after the attack, but not during it.`, source: "guide" });
  return {
    tone: asked ? (yes ? "yes" : "no") : "order",
    head: asked ? `${yes ? "Yes" : "No"}. ${P} always comes first${yes ? "" : `, then ${Q}`}.` : `${P} comes first, then ${Q}.`,
    why: `${P} happens at "${stepOf(p.step).title}" and ${Q} happens at "${stepOf(q.step).title}", which is later${stepOf(q.step).phase === "Attack" && stepOf(p.step).phase === "Attack" ? " in the same attack" : ""}.`,
    notes,
  };
}

// ---------- common questions ----------
export interface Ruling { q: string; a: string; keys: string; source: Source }
export const RULINGS: Ruling[] = [
  { q: "Can I attack a ready Unit?", a: "No. You can attack spent rival Units or the Gig area. A few cards make exceptions, and they say so.", keys: "attack ready unspent unit target", source: "guide" },
  { q: "Can a Unit attack the turn it's played?", a: "No, because of Lag. Adrenaline lets it attack right away, and a Legend that Goes Solo can attack too.", keys: "attack same turn played lag summoning sickness adrenaline go solo new unit", source: "guide" },
  { q: "If a Blocker is defeated, do I still steal a Gig?", a: "No. The block turned your attack into a fight, so that attack steals nothing.", keys: "block blocker defeat win steal gig through trample", source: "guide" },
  { q: "Can a spent Unit block?", a: "No. Blocking means spending the Blocker, so it has to be ready.", keys: "spent blocker block ready tapped", source: "guide" },
  { q: "Can a Unit that just arrived block?", a: "Yes, in practice: Lag ends when your turn does, so by your rival's attack it's gone.", keys: "lag blocker new unit block just played", source: "guide" },
  { q: "What happens on a tie in a fight?", a: "Both Units are defeated.", keys: "tie equal same power fight draw", source: "guide" },
  { q: "How many Gigs does a Unit steal?", a: "One, plus one for every 10 power: two at 10, three at 20. A Unit with 0 power steals none.", keys: "how many gigs steal power 10 20 extra zero", source: "guide" },
  { q: "Who chooses which Gig is stolen?", a: "The attacking player.", keys: "who chooses choose which gig stolen steal pick", source: "guide" },
  { q: "When do I win?", a: "If you start your turn with seven or more Gigs. Once Overtime begins, after the last player's seventh turn, having seven wins at once.", keys: "win winning seven 7 gigs overtime sudden death victory", source: "guide" },
  { q: "What if my deck runs out?", a: "Nothing until you have to draw. If you must draw and can't, your rival wins.", keys: "deck out empty no cards draw lose mill", source: "guide" },
  { q: "Can I Call a Legend on my rival's turn?", a: "Yes, as a reaction when a rival Unit attacks. It costs 1, and you can Call only once per turn.", keys: "call legend rival opponent turn reaction react attack once", source: "guide" },
  { q: "Can I spend a face-down Legend for money?", a: "Yes. Any ready Legend, face-up or face-down, can be spent to pay 1.", keys: "legend face down spend pay eddies money face-down", source: "guide" },
  { q: "Does spending a Legend to pay a cost trigger \"when spent\" Gear?", a: "Yes. The Gear says \"when this Unit or Legend is spent\" and doesn't care why it was spent.", keys: "legend spend pay cost trigger gear when spent faceplate netdriver", source: "reading" },
  { q: "What happens to Gear when its Unit leaves the field?", a: "It goes to the same place as the Unit: the trash, your hand or the bottom of the deck.", keys: "gear equipped unit defeated leaves hand trash bounce return", source: "guide" },
  { q: "Can a Unit have more than one Gear?", a: "Yes. The guide sets no limit, and some cards count how many Gear a Unit has.", keys: "multiple gear two equipped limit stack more than one", source: "reading" },
  { q: "What happens when a Go Solo Legend is defeated?", a: "It's removed from the game. It doesn't go to the trash or back to your Legends.", keys: "go solo legend defeated removed leaves field dies", source: "guide" },
  { q: "When can I use Quick?", a: "On your own turn, or as a reaction when a rival Unit attacks.", keys: "quick when use reaction rival turn timing instant", source: "guide" },
  { q: "Can I react more than once to an attack?", a: "Yes, any number of reactions, but only one Call each turn. After a block the attack already has its new target.", keys: "react reactions multiple more than once attack quick call block", source: "guide" },
  { q: "Can the attacker respond to a reaction?", a: "The guide only gives reactions to the player being attacked, so no.", keys: "attacker respond response counter reaction stack chain", source: "reading" },
  { q: "Can a Gig go above its highest number or below 1?", a: "No. A die can only show its own faces, so a change stops at 1 or the die's highest number.", keys: "gig above maximum below minimum cap adjust increase decrease die limit", source: "reading" },
  { q: "Can \"adjust a Gig\" change a rival's Gig?", a: "Yes. When a card doesn't say \"friendly\" or \"rival\", it can be either player's Gig.", keys: "adjust gig rival opponent friendly any increase decrease change", source: "reading" },
  { q: "Does \"up to\" let me choose zero?", a: "Yes. \"Adjust by up to 1\" lets you leave the Gig as it is.", keys: "up to zero none choose not adjust optional", source: "reading" },
  { q: "What does the first player give up?", a: "Their two leftmost Legends start spent and stay spent on their first turn.", keys: "first player go first penalty second legends spent start", source: "guide" },
  { q: "Can I redraw my opening hand?", a: "Once. Shuffle all six cards back and draw six new ones.", keys: "mulligan redraw opening hand starting six", source: "guide" },
  { q: "Do I have to attack?", a: "No, unless an effect says a Unit must. A ready Unit can't be attacked, so holding back can be right.", keys: "have to must attack forced optional", source: "guide" },
  { q: "What if the card and the guide disagree?", a: "Follow the card.", keys: "card text conflict contradict disagree guide rule override", source: "guide" },
];
const STOP = new Set("a an and the is it its i my me you your to of in on if can do does what when how who which with for be or that this has will would they them their then so at by from while are as not card cards player".split(" "));
const stem = (w: string) => w.replace(/(ing|ers|er|ed|es|s)$/, "");
const terms = (s: string) => new Set(norm(s).split(" ").filter((w) => !STOP.has(w)).map(stem).filter((w) => w.length > 1));

/** Common questions close to this one, best first. */
export function related(question: string, limit = 4, omit: Card[] = []): Ruling[] {
  const names = terms(omit.map((c) => c.name).join(" "));
  const want = [...terms(question)].filter((w) => !names.has(w));
  if (!want.length) return [];
  const df = (w: string) => RULINGS.filter((r) => terms(`${r.q} ${r.keys}`).has(w)).length;
  return RULINGS.map((r) => {
    const q = terms(r.q), k = terms(r.keys);
    const s = want.reduce((n, w) => n + (q.has(w) || k.has(w) ? (q.has(w) ? 1.3 : 1) / Math.sqrt(df(w)) : 0), 0);
    return { r, s: s + [...q].filter((w) => want.includes(w)).length / q.size, n: want.filter((w) => q.has(w) || k.has(w)).length };
  }).filter((x) => x.n >= Math.min(2, want.length)).sort((a, b) => b.s - a.s).filter((x, _, l) => x.s >= l[0].s * 0.5).slice(0, limit).map((x) => x.r);
}

/** A search box entry that is a question rather than a card name. */
export const isQuestion = (q: string) => /\?/.test(q) || (norm(q).split(" ").length >= 4 && /^(can|does|do|what|when|how|who|which|if|is|are|will|should|player|my|i)\b/i.test(q.trim())) || norm(q).split(" ").length >= 9;
