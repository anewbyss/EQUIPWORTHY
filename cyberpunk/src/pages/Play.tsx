import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { resolve, ruleErrors, type Resolved } from "../lib/deck";
import { useSaved } from "../lib/store";
import type { Card } from "../lib/types";
import { LEVELS, add, autoGame, emptyTally, interval, replay, rivals, setup, unknownCards, type Level, type Start, type Table, type Tally } from "../sim/play";
import type { Game, Inst, Option, Side } from "../sim/engine";
import { CardImage, Seg, mainPrint } from "../ui";

const KEY = "nightledger.table";
interface Picked { name: string; legends: string[]; main: [string, number][] }
interface Match { v: string; you: Picked; rival: Picked; seed: number; level: Level; first?: number; answers: number[][] }
const pack = (name: string, r: Resolved): Picked => ({ name, legends: r.legends.map((c) => c.id), main: r.main.map((x) => [x.card.id, x.qty]) });
const seed = () => Math.floor(Math.random() * 2 ** 31);

/** The game in progress survives a reload of this tab, unless the card data has changed since. */
function loadMatch(v: string): Match | null {
  try { const m = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); return m?.v === v && Array.isArray(m.answers) ? m : null; } catch { return null; }
}
function keepMatch(m: Match | null) {
  try { m ? sessionStorage.setItem(KEY, JSON.stringify(m)) : sessionStorage.removeItem(KEY); } catch { /* playing still works without it */ }
}

export default function Play() {
  const { catalog, cards } = useData();
  const [match, setMatch] = useState<Match | null>(() => loadMatch(catalog.updated));
  const change = (m: Match | null) => (keepMatch(m), setMatch(m));
  const table = useMemo(() => {
    if (!match) return null;
    const side = (p: Picked, name: string) => setup(name, resolve({ id: "", name, legends: p.legends, cards: Object.fromEntries(p.main) }, cards));
    const start: Start = { decks: [side(match.you, "You"), side(match.rival, "Rival")], seed: match.seed, level: match.level, first: match.first };
    try { return replay(start, match.answers); } catch (e) { console.error(e); return "broken" as const; }
  }, [match, cards]);
  useEffect(() => { window.scrollTo(0, 0); }, [!match]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!match || !table) return <Setup onStart={change} v={catalog.updated} />;
  const undo = match.answers.length ? () => change({ ...match, answers: match.answers.slice(0, -1) }) : undefined;
  if (table === "broken") return <><h1>This game hit a problem</h1><p>Something in the simulator went wrong on that move.</p><div className="row">{undo && <button className="primary" onClick={undo}>Take back the move</button>}<button onClick={() => change(null)}>Leave the game</button></div></>;
  return <Board t={table} match={match} undo={undo} onAnswer={(a) => change({ ...match, answers: [...match.answers.slice(0, table.used), a] })}
    onAgain={() => change({ ...match, seed: seed(), answers: [] })} onLeave={() => change(null)} />;
}

// ---------- choosing decks ----------
function Setup({ onStart, v }: { onStart: (m: Match) => void; v: string }) {
  const { cards, meta, ix } = useData();
  const saved = useSaved();
  const [params] = useSearchParams();
  const field = useMemo(() => rivals(meta, cards, ix), [meta, cards, ix]);
  const mine = saved.decks.map((d) => { const r = resolve(d, cards); return { id: d.id, name: d.name, r, note: "Your deck", bad: ruleErrors(r) }; });
  const legal = mine.filter((d) => !d.bad.length);
  const all = [...legal, ...field];
  const want = params.get("deck");
  const [you, setYou] = useState(want && legal.some((d) => d.id === want) ? want : all[0]?.id);
  const [foe, setFoe] = useState((field.find((d) => d.id !== you) ?? all[0])?.id);
  const [level, setLevel] = useState<Level>("veteran");
  const [first, setFirst] = useState("random");
  const a = all.find((d) => d.id === you) ?? all[0], b = all.find((d) => d.id === foe) ?? all[0];
  if (!a || !b) return <><h1>Play</h1><p>No opponents could be built from today's card data. Try again after the next daily update.</p></>;
  const unknown = [...new Set([...unknownCards(a.r), ...unknownCards(b.r)].map((c) => c.name))];
  const options = (
    <>
      {legal.length > 0 && <optgroup label="Your decks">{legal.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>}
      <optgroup label="Ready-made decks">{field.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>
    </>
  );
  const blocked = mine.find((d) => d.id === want && d.bad.length);
  const unfinished = mine.length - legal.length;
  return (
    <>
      <h1>Play</h1>
      <p className="lead">Test a deck against computer opponents. Play it yourself, or let the computer play hundreds of games to find your win rate.</p>
      {blocked && <p className="notice"><b>{blocked.name}</b> isn't legal yet, so it can't be played: {blocked.bad[0]} <Link to={`/decks/${blocked.id}`}>Finish it</Link></p>}
      <div className="versus">
        <DeckChoice label="Your deck" value={a.id} onChange={setYou} deck={a}>{options}</DeckChoice>
        <DeckChoice label="Opponent" value={b.id} onChange={setFoe} deck={b}>{options}</DeckChoice>
      </div>
      {unfinished > 0 && !blocked && <p className="muted">{unfinished} of your decks {unfinished === 1 ? "isn't" : "aren't"} legal yet, so {unfinished === 1 ? "it's" : "they're"} not listed. <Link to="/decks">See your decks</Link></p>}
      {!saved.decks.length && <p className="muted">You have no saved decks, so pick a ready-made one or <Link to="/decks/import">paste your own list</Link>.</p>}
      {unknown.length > 0 && <p className="notice">The simulator doesn't know these cards' effects yet, so they're played without them: {unknown.join(", ")}.</p>}
      <div className="row wrap">
        <div className="field"><span>Opponent skill</span><Seg label="Opponent skill" value={level} onChange={setLevel} options={LEVELS} /></div>
        <div className="field"><span>Who goes first</span><Seg label="Who goes first" value={first} onChange={setFirst} options={[["random", "Random"], ["0", "You"], ["1", "Opponent"]]} /></div>
        <button className="primary" onClick={() => onStart({ v, you: pack(a.name, a.r), rival: pack(b.name, b.r), seed: seed(), level, first: first === "random" ? undefined : +first, answers: [] })}>Start game</button>
      </div>
      <WinRates key={a.id} you={a} field={field.filter((d) => d.id !== a.id)} extra={legal.filter((d) => d.id !== a.id)} />
      <section>
        <h2>How close is it to the real game?</h2>
        <p>It follows the official gameplay guide and scripts the effect of every released card. Where the guide doesn't settle how two effects interact, we made a sensible call, so check the official rules before relying on a corner case.</p>
        <p>Ready-made decks use Legend trios from tournaments, but this app chose the other 40 cards. They aren't the tournament lists. To test against a real list, <Link to="/decks/import">paste it in</Link> and choose it as the opponent.</p>
      </section>
    </>
  );
}

function DeckChoice({ label, value, onChange, deck, children }: { label: string; value: string; onChange: (v: string) => void; deck: { r: Resolved; note: string }; children: React.ReactNode }) {
  return (
    <section>
      <label className="field">{label}<select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>
      <span className="trio-imgs">{deck.r.legends.map((c) => <span className="tile-img" key={c.id}><CardImage pid={mainPrint(c).pid} name={c.name} /></span>)}</span>
      <details><summary>{deck.note}, {deck.r.count} cards</summary><ul className="plain">{deck.r.main.map((x) => <li key={x.card.id}>{x.qty} <Link to={`/card/${x.card.id}`}>{x.card.name}</Link></li>)}</ul></details>
    </section>
  );
}

const GAMES = 200;
const pc = (n: number) => `${Math.round(n * 100)}%`;
function WinRates({ you, field, extra }: { you: { name: string; r: Resolved }; field: { id: string; name: string; r: Resolved }[]; extra: { id: string; name: string; r: Resolved }[] }) {
  const [rows, setRows] = useState<Record<string, Tally>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);
  const foes = [...extra, ...field];
  const run = () => {
    let gone = false, n = 0;
    const got: Record<string, Tally> = Object.fromEntries(foes.map((f) => [f.id, emptyTally()]));
    const me = setup("You", you.r), them = foes.map((f) => setup("Rival", f.r)), base = seed();
    setRows(got); setBusy(true); setFailed(false);
    stop.current = () => { gone = true; setBusy(false); };
    // Short bursts keep the page responsive.
    const burst = () => {
      if (gone) return;
      try {
        const end = performance.now() + 25;
        while (n < GAMES * foes.length && performance.now() < end) {
          const k = n % foes.length;
          const g = Math.floor(n / foes.length); // each opponent sees both seats equally
          got[foes[k].id] = add(got[foes[k].id], autoGame([me, them[k]], (base + n * 7919) >>> 0, ["veteran", "veteran"], g % 2));
          n++;
        }
      } catch (e) { console.error(e); gone = true; setFailed(true); setBusy(false); return; }
      setRows({ ...got });
      if (n < GAMES * foes.length) setTimeout(burst); else setBusy(false);
    };
    setTimeout(burst);
  };
  const list = Object.values(rows), sum = (k: keyof Tally) => list.reduce((n, t) => n + t[k], 0);
  const games = sum("games"), seconds = games - sum("firstGames");
  const [lo, hi] = interval(sum("wins"), games);
  return (
    <section>
      <h2>Win rate</h2>
      <p>The computer plays <b>{you.name}</b> against every other deck here, {GAMES} games each, half going first.</p>
      <div className="row">{busy ? <button onClick={() => stop.current()}>Stop</button> : <button onClick={run} disabled={!foes.length}>{games ? "Run again" : "Run the games"}</button>}{busy && <span className="muted">{games} of {GAMES * foes.length}</span>}</div>
      {failed && <p className="notice bad" role="alert">A game went wrong, so the run stopped early. The results so far are below.</p>}
      {games > 0 && (
        <>
          <p className="rate" role="status">{busy ? "" : <><b className="big">{pc(sum("wins") / games)}</b> overall. {pc(sum("firstWins") / Math.max(1, sum("firstGames")))} going first, {pc((sum("wins") - sum("firstWins")) / Math.max(1, seconds))} going second. Games last about {(sum("turns") / games).toFixed(1)} turns.</>}</p>
          <ul className="list rates">{foes.map((f) => { const t = rows[f.id], [l, h] = interval(t?.wins ?? 0, t?.games ?? 0); return t?.games ? (
            <li key={f.id}><span className="item-name"><b>{f.name}</b><small className="muted">Likely between {pc(l)} and {pc(h)}</small></span><span className="meter" aria-hidden="true"><span style={{ width: pc(t.wins / t.games) }} /></span><span><b>{pc(t.wins / t.games)}</b></span></li>) : null; })}</ul>
          {!busy && <p className="muted">Use this to compare versions of your deck: change some cards, run it again, and see if the number moves by more than a few points (this run is good to about {Math.max(1, Math.round((hi - lo) * 50))} points either way overall). The computer plays simply and can't plan combos, so it isn't a tournament forecast.</p>}
        </>
      )}
    </section>
  );
}

// ---------- the table ----------
const ACTIONS = ["call", "end", "pass"];

function Board({ t, match, undo, onAnswer, onAgain, onLeave }: { t: Table; match: Match; undo?: () => void; onAnswer: (a: number[]) => void; onAgain: () => void; onLeave: () => void }) {
  const { game: g, ask } = t;
  const [sel, setSel] = useState<number | null>(null);
  const [many, setMany] = useState<number[]>([]);
  const [leaving, setLeaving] = useState(false);
  const turnKey = match.answers.length;
  useEffect(() => { setSel(null); setMany([]); setLeaving(false); }, [turnKey, match.seed]);
  const [me, foe] = g.ps;
  const find = (uid: number | null) => g.ps.flatMap((s) => [...s.field, ...s.legends, ...s.hand, ...s.trash]).flatMap((i) => [i, ...i.gear]).find((i) => i.uid === uid);
  // Copies in hand are interchangeable, so an option for one lights up all of them.
  const mainHand = ask?.kind === "main" || ask?.kind === "react";
  const optsFor = (i: Inst): [Option, number][] => (ask?.opts ?? []).flatMap((o, n) => {
    if (o.uid == null) return [];
    const same = o.uid === i.uid || (mainHand && me.hand.includes(i) && me.hand.some((h) => h.uid === o.uid && h.card.id === i.card.id));
    return same ? [[o, n] as [Option, number]] : [];
  });
  const picked = find(sel);
  const hidden = picked && g.faceDown(picked);
  const multi = !!ask && ask.max > 1;
  const choose = (n: number) => (multi ? setMany((m) => (m.includes(n) ? m.filter((x) => x !== n) : m.length < ask!.max ? [...m, n] : m)) : onAnswer([n]));
  const news = g.log.slice(t.mark);
  const button = ([o, n]: [Option, number]) => <button key={n} aria-pressed={multi ? many.includes(n) : undefined} onClick={() => choose(n)}>{o.label}</button>;
  const every = (ask?.opts ?? []).map((o, n) => [o, n] as [Option, number]);
  const general = every.filter(([o]) => ACTIONS.includes(o.kind ?? ""));
  const card = { optsFor, sel, onSelect: (i: Inst) => setSel(sel === i.uid ? null : i.uid), g };
  const won = g.over?.winner === 0;
  return (
    <div className="table">
      <div className="row between table-head">
        <h1>{g.over ? (won ? "You win" : "Rival wins") : g.overtime ? "Overtime" : `Turn ${Math.max(1, g.ps[g.active].turns)}`}</h1>
        <span className="row"><button onClick={undo} disabled={!undo}>Undo</button>{leaving ? <><button className="danger" onClick={onLeave}>Leave game</button><button onClick={() => setLeaving(false)}>Stay</button></> : <button onClick={() => (g.over ? onLeave() : setLeaving(true))}>{g.over ? "Change decks" : "Leave"}</button>}</span>
      </div>
      <div className={`board ${g.ps.some((s) => s.turns) ? "" : "opening"}`}>
      <SideView s={foe} p={1} title={match.rival.name} {...card} />
      <SideView s={me} p={0} title={match.you.name} {...card} />
      <section className="hand" aria-label="Your hand">
        <h2>Your hand <span className="muted">{me.hand.length}</span></h2>
        <ul className="cards scroll">{me.hand.map((i) => <CardButton key={i.uid} i={i} {...card} />)}</ul>
        {!me.hand.length && <p className="empty">Empty</p>}
      </section>
      <p><Link to="/rules">Check a rule or the turn order</Link></p>
      <details className="log"><summary>Game log</summary><ol>{g.log.map((l, n) => <li key={n} className={/, turn \d+$/.test(l.text) ? "turn" : ""}>{l.text}</li>)}</ol></details>
      </div>

      <div className="ask" role="region" aria-label="Your move">
        {news.length > 0 && !picked && <details className="news" open={news.length <= 4 && (g.over != null || matchMedia("(min-width: 861px)").matches || ask?.kind === "react")}><summary>Since your last move ({news.length})</summary><ul>{news.map((l, n) => <li key={n} className={l.p === 1 ? "them" : ""}>{l.text}</li>)}</ul></details>}
        {picked && (
          <div className="zoom">
            {!hidden && <Link to={`/card/${picked.card.id}`} className="tile-img" aria-label={`Open ${picked.card.name}`}><CardImage pid={mainPrint(picked.card).pid} name="" /></Link>}
            <div><b>{hidden ? "Face-down Legend" : picked.card.name}</b>{hidden ? <p>You find out which Legend this is when you Call it.</p> : <CardFacts g={g} i={picked} />}
              {!!picked.gear.length && <p><b>Gear:</b> {picked.gear.map((x) => x.card.name).join(", ")}</p>}</div>
            <button aria-label="Close" onClick={() => setSel(null)}>✕</button>
          </div>
        )}
        {ask ? (
          <>
            <p className="prompt" role="status"><b>{ask.prompt}</b>{ask.kind === "main" && !picked && <span className="muted"> Tap an outlined card to use it.</span>}{multi && <span className="muted"> Choose {ask.min === ask.max ? ask.max : ask.min ? `${ask.min} to ${ask.max}` : `up to ${ask.max}`}.</span>}</p>
            <div className="chips acts">
              {ask.kind === "main" ? <>{picked && optsFor(picked).map(button)}{general.map(button)}</> : every.map(button)}
              {multi && <button className="primary" disabled={many.length < ask.min} onClick={() => onAnswer(many)}>{many.length ? "Confirm" : "None"}</button>}
              {!multi && ask.min === 0 && <button onClick={() => onAnswer([])}>No thanks</button>}
            </div>
            {ask.kind === "main" && every.length > general.length && <details className="moves"><summary>List all moves ({every.length})</summary><div className="chips">{every.map(button)}</div></details>}
          </>
        ) : g.over && (
          <><p className="prompt" role="status"><b>{won ? "You win." : "Rival wins."}</b> {g.over.why}</p><div className="chips acts"><button className="primary" onClick={onAgain}>Play again</button><button onClick={onLeave}>Change decks</button></div></>
        )}
      </div>
    </div>
  );
}

function CardFacts({ g, i }: { g: Game; i: Inst }) {
  const c: Card = i.card, live = g.ps[i.owner].field.includes(i);
  const power = live ? g.power(i) : c.power;
  return <><small className="muted">{c.color} {c.type}{c.cost != null && `, cost ${c.cost}`}{power != null && `, ${power} power`}{live && power !== c.power && ` (printed ${c.power ?? 0})`}{c.sell && ", can be sold"}</small>{c.text && <p className="card-text">{c.text}</p>}</>;
}

interface CardProps { optsFor: (i: Inst) => [Option, number][]; sel: number | null; onSelect: (i: Inst) => void; g: Game }
function CardButton({ i, optsFor, sel, onSelect, g }: CardProps & { i: Inst }) {
  const down = g.faceDown(i), live = g.ps[i.owner].field.includes(i), can = optsFor(i).length > 0;
  const state = [i.spent && "spent", live && i.lag && "just played", can && "can be used"].filter(Boolean).join(", ");
  return (
    <li>
      <button className={`cardb ${can ? "can" : ""} ${i.spent ? "spent" : ""}`} aria-pressed={sel === i.uid} aria-label={`${down ? "Face-down Legend" : i.card.name}${live ? `, ${g.power(i)} power` : ""}${state ? `, ${state}` : ""}`} onClick={() => onSelect(i)}>
        <span className="tile-img">{down ? <span className="back" /> : <CardImage pid={mainPrint(i.card).pid} name={i.card.name} />}</span>
        {live && <b className="pow">{g.power(i)}</b>}
        {i.gear.length > 0 && <span className="gearn">+{i.gear.length} Gear</span>}
      </button>
      {i.spent ? <small>Spent</small> : live && i.lag ? <small>Just played</small> : null}
    </li>
  );
}

function SideView({ s, p, title, ...card }: CardProps & { s: Side; p: number; title: string }) {
  const g = card.g, ready = s.eddies.filter((e) => !e.spent).length;
  const gigs = (
    <div className="gigs"><ul aria-label={`${p ? "Rival" : "Your"} Gigs`}>{s.gigs.map((d) => <li key={d.id} className={d.value === 1 ? "min" : d.value >= 8 ? "high" : ""}><b>{d.value}</b><small>d{d.sides}</small></li>)}</ul>
      <span><b>{s.gigs.length}</b> of 7 Gigs, <b>{g.cred(p)}</b> Street Cred</span></div>
  );
  const row = (
    <div className="zones">
      <ul className="cards legends" aria-label={`${p ? "Rival" : "Your"} Legends`}>{s.legends.map((i) => <CardButton key={i.uid} i={i} {...card} />)}</ul>
      <ul className="cards field-row" aria-label={`${p ? "Rival" : "Your"} Units`}>{s.field.map((i) => <CardButton key={i.uid} i={i} {...card} />)}{!s.field.length && <li className="empty">No Units</li>}</ul>
    </div>
  );
  return (
    <section className={`side ${p ? "rival" : "you"}`} aria-label={p ? "Rival" : "You"}>
      <p className="side-head"><b>{p ? "Rival" : "You"}</b> <span className="muted">{title}</span></p>
      {gigs}{row}
      <p className="counts"><span><b>{g.money(p)}</b> to spend<span className="extra"> ({ready} Eddies, {s.legends.filter((l) => !l.spent).length} Legends)</span></span>{p === 1 && <span><b>{s.hand.length}</b> in hand</span>}<span><b>{s.deck.length}</b> in deck</span></p>
      {s.trash.length > 0 && <details><summary>{p ? "Rival's trash" : "Your trash"} ({s.trash.length})</summary><p>{s.trash.map((i) => i.card.name).join(", ")}</p></details>}
    </section>
  );
}
