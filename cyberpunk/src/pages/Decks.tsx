import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useData } from "../lib/data";
import { COPIES, MIN, costToFinish, deckText, deckTips, fits, ramLimits, resolve, ruleErrors, stats, suggest, trioLegends } from "../lib/deck";
import { TIPS } from "../lib/learn";
import { cheapest, usd } from "../lib/market";
import { newDeck, notify, removeDeck, saveDeck, useSaved } from "../lib/store";
import { character } from "../lib/synergy";
import { COLORS, TYPES, type Card, type Deck } from "../lib/types";
import { CardImage, Seg, Stepper, Swatch, mainPrint } from "../ui";
import { matches } from "./Cards";

export function Decks() {
  const { cards, catalog, meta } = useData();
  const s = useSaved();
  const go = useNavigate();
  const start = (name: string, legends: string[] = []) => { const d = newDeck(name, legends); saveDeck(d); go(`/decks/${d.id}`); };
  const trios = (meta?.trios ?? []).map((t) => ({ ...t, ids: trioLegends(t.name, catalog.cards) })).filter((t) => t.ids.length === 3);
  return (
    <>
      <div className="row between"><h1>Decks</h1><span className="row wrap"><Link className="button primary" to="/decks/import">Paste deck lists</Link><button onClick={() => start("New deck")}>Start an empty deck</button></span></div>
      {s.decks.length > 0 && <ul className="list">{s.decks.map((d) => {
        const r = resolve(d, cards), bad = ruleErrors(r).length;
        return <li key={d.id}><span className="item-name"><Link to={`/decks/${d.id}`}>{d.name}</Link><small className="muted">{r.legends.map((l) => character(l)).join(", ") || "No Legends yet"}</small></span><span>{r.count} cards</span><span className={`tag ${bad ? "" : "good"}`}>{bad ? "Not legal yet" : "Legal"}</span></li>;
      })}</ul>}
      {trios.length > 0 && meta && (
        <section>
          <h2>Start from a tournament trio</h2>
          <p>The most-played Legend trios in {meta.decks} tournament decks, as of {meta.date}. You get the Legends, and the lab helps with the rest.</p>
          <ul className="trios">{trios.map((t) => (
            <li key={t.name}>
              <span className="trio-imgs">{t.ids.map((id) => <span className="tile-img" key={id}><CardImage pid={mainPrint(cards.get(id)!).pid} name={cards.get(id)!.name} /></span>)}</span>
              <strong>{t.ids.map((id) => character(cards.get(id)!)).join(", ")}</strong>
              <span className="muted">{t.decks} decks, {t.top8} in the top 8, {t.wins} {t.wins === 1 ? "win" : "wins"}</span>
              <span className="row"><button onClick={() => start(t.ids.map((id) => character(cards.get(id)!).split(" ")[0]).join(" / "), t.ids)}>Build with these</button><a href={t.url} target="_blank" rel="noreferrer">Lists on Deckodex</a></span>
            </li>
          ))}</ul>
        </section>
      )}
      <section>
        <h2>Deck-building tips</h2>
        <p>Rules of thumb to get you going, not official advice. The deck lab checks your own list against them.</p>
        <ol className="tips-guide">{TIPS.map(([t, d]) => <li key={t}><strong>{t}</strong><p>{d}</p></li>)}</ol>
      </section>
    </>
  );
}

export function DeckLab() {
  const { id } = useParams();
  const deck = useSaved().decks.find((d) => d.id === id);
  if (!deck) return <><h1>Deck not found</h1><p>It may have been deleted, or saved on another device. <Link to="/decks">See your decks</Link></p></>;
  return <Lab key={deck.id} deck={deck} />;
}

function LegendPicker({ deck, onPick }: { deck: Deck; onPick: (id: string) => void }) {
  const { catalog, cards } = useData();
  const taken = deck.legends.flatMap((l) => cards.get(l) ?? []).map(character);
  const list = catalog.cards.filter((c) => c.type === "Legend" && !c.upcoming && !taken.includes(character(c)));
  return (
    <details className="picker" open={!deck.legends.length}>
      <summary>Add a Legend ({3 - deck.legends.length} to go)</summary>
      {COLORS.map((color) => (
        <div key={color}><Swatch color={color} />
          <ul className="choices">{list.filter((c) => c.color === color).map((c) => (
            <li key={c.id}><button onClick={() => onPick(c.id)} disabled={c.ram == null}><b>{c.name}</b><small>{c.ram == null ? "RAM not known yet" : c.text.replace(/\n/g, " ")}</small></button></li>
          ))}</ul>
        </div>
      ))}
    </details>
  );
}

type Tab = "deck" | "add" | "check";

function Lab({ deck }: { deck: Deck }) {
  const { cards, catalog, ix, prices, items } = useData();
  const s = useSaved();
  const go = useNavigate();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [tab, setTab] = useState<Tab>(deck.legends.length === 3 && Object.values(deck.cards).reduce((a, b) => a + b, 0) < MIN ? "add" : "deck");
  const r = useMemo(() => resolve(deck, cards), [deck, cards]);
  const errors = ruleErrors(r), tips = deckTips(r, ix), st = stats(r), lim = ramLimits(r.legends);
  const ideas = useMemo(() => suggest(r, catalog.cards, ix), [r, catalog, ix]);
  const setQty = (id: string, n: number) => {
    const { [id]: _old, ...rest } = deck.cards;
    saveDeck({ ...deck, cards: n > 0 ? { ...rest, [id]: Math.min(COPIES, n) } : rest });
  };
  const owned = useMemo(() => {
    const m = new Map<string, number>();
    for (const [k, o] of Object.entries(s.owned)) { const c = items.get(k)?.card; if (c) m.set(c.id, (m.get(c.id) ?? 0) + o.qty); }
    return m;
  }, [s.owned, items]);
  const cost = costToFinish(r, (id) => owned.get(id) ?? 0, prices);
  const found = catalog.cards.filter((c) => c.type !== "Legend" && !c.upcoming && fits(c, lim) !== false && (!type || c.type === type) && (!q || matches(c, q)));
  const maxCurve = Math.max(1, ...st.curve);
  const copy = async () => {
    try { await navigator.clipboard.writeText(deckText(deck.name, r)); notify("Deck list copied."); } catch { notify("Your browser blocked copying."); }
  };
  const line = (c: Card, extra?: React.ReactNode) => (
    <li key={c.id}>
      <span className="tile-img tiny"><CardImage pid={mainPrint(c).pid} name="" /></span>
      <span className="item-name"><Link to={`/card/${c.id}`}>{c.name}</Link><small className="muted"><Swatch color={c.color} />Cost {c.cost ?? "?"}, {c.ram ?? "?"} RAM, {usd(cheapest(c, prices)?.price)}{owned.get(c.id) ? `, own ${owned.get(c.id)}` : ""}</small>{extra}</span>
      <Stepper label={c.name} value={deck.cards[c.id] ?? 0} max={COPIES} onChange={(n) => setQty(c.id, n)} />
    </li>
  );
  return (
    <>
      <div className="row between"><Link to="/decks">All decks</Link>{!errors.length && <Link className="button" to={`/play?deck=${deck.id}`}>Test this deck</Link>}</div>
      <label className="deck-name"><span className="sr">Deck name</span><input value={deck.name} onChange={(e) => saveDeck({ ...deck, name: e.target.value })} /></label>

      <section>
        <ul className="legend-row">{r.legends.map((c) => (
          <li key={c.id}><span className="tile-img"><CardImage pid={mainPrint(c).pid} name={c.name} /></span><Link to={`/card/${c.id}`}>{c.name}</Link><button aria-label={`Remove ${c.name}`} onClick={() => saveDeck({ ...deck, legends: deck.legends.filter((x) => x !== c.id) })}>Remove</button></li>
        ))}</ul>
        {r.legends.length < 3 && <LegendPicker deck={deck} onPick={(l) => saveDeck({ ...deck, legends: [...deck.legends.filter((x) => cards.has(x)), l] })} />}
        {r.legends.length > 0 && <p>RAM limit: {COLORS.filter((c) => lim[c]).map((c) => <span key={c} className="ram"><Swatch color={c} /> {lim[c]}</span>)}</p>}
      </section>

      <div className="lab-bar">
        <p><strong className="big">{r.count}</strong> of 40–50 <span className={`tag ${errors.length ? "" : "good"}`}>{errors.length ? `${errors.length} to fix` : "Legal"}</span></p>
        <span className="meter" aria-hidden="true"><span style={{ width: `${Math.min(100, (r.count / 40) * 100)}%` }} /></span>
        <Seg<Tab> label="Deck lab view" value={tab} onChange={setTab} options={[["deck", "Deck"], ["add", "Add cards"], ["check", "Check"]]} />
      </div>
      <div className={`lab show-${tab}`}>
        <div>
          <div className="pane-deck">
          <section>
            <h2>Main deck</h2>
            {r.main.length ? TYPES.map((t) => {
              const rows = r.main.filter((x) => x.card.type === t);
              return rows.length > 0 && <div key={t} className="group"><h3>{t === "Unit" || t === "Program" ? `${t}s` : t} <span className="muted">{rows.reduce((n, x) => n + x.qty, 0)}</span></h3><ul className="list deck-list">{rows.map((x) => line(x.card))}</ul></div>;
            }) : r.legends.length ? <p className="empty">No cards yet. <button className="link" onClick={() => setTab("add")}>See suggested cards</button> or <Link to={`/decks/import?into=${deck.id}`}>paste a list</Link>.</p>
              : <p className="empty">Pick a Legend first. Your Legends decide which cards you can use.</p>}
          </section>
          </div>
          <div className="pane-add">
          {!r.legends.length && <p className="empty">Pick a Legend above to see cards you can use.</p>}
          {r.legends.length > 0 && (
            <section>
              <h2>Find a card</h2>
              <div className="row wrap">
                <label className="field wide">Search cards you can play<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
                <Seg label="Card type" value={type} onChange={setType} options={[["", "All"], ...TYPES.filter((t) => t !== "Legend").map((t): [string, string] => [t, t])]} />
              </div>
              {found.length ? <ul className="list deck-list">{found.slice(0, q || type ? 30 : 0).map((c) => line(c))}</ul> : <p className="empty">Nothing in your RAM limit matches.</p>}
              {!q && !type ? <p className="muted">{found.length} cards fit your RAM limit. Search or choose a type to list them.</p> : found.length > 30 && <p className="muted">Showing 30 of {found.length}. Search to narrow it down.</p>}
            </section>
          )}
          {ideas.length > 0 && (
            <section>
              <h2>Suggested cards</h2>
              <p>Ranked by how well they fit your Legends and the cards you've added.</p>
              <ul className="list deck-list">{ideas.map((i) => line(i.card, <>
                {i.fills.length > 0 && <small><b>Fills a gap:</b> adds {i.fills.map((f) => ({ attacker: "an attacker", blocker: "a blocker", removal: "removal", draw: "card draw" })[f]).join(" and ")}.</small>}
                {i.reasons.map((m) => <small key={m.theme}><b>{m.title}:</b> {m.text}</small>)}
              </>))}</ul>
            </section>
          )}
          </div>
        </div>
        <aside>
          <section className={`status ${errors.length ? "" : "ok"}`}>
            <h2>{errors.length ? "Before it's legal" : "Legal deck"}</h2>
            {errors.length ? <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul> : <p>This list follows the deck-building rules.</p>}
            {r.main.filter((x) => x.card.ram == null).map((x) => <p key={x.card.id}>{x.card.name}: RAM isn't listed yet, so check it on the card.</p>)}
          </section>
          <section>
            <h2>Tips for this deck</h2>
            {tips.length ? <ul className="tips">{tips.map((t) => <li key={t.title} className={t.level}><strong>{t.title}</strong><p>{t.text}</p></li>)}</ul>
              : <p className="empty">Tips appear once you have about 15 cards.</p>}
          </section>
          {r.count > 0 && (
            <section>
              <h2>Cost curve</h2>
              <ol className="curve" aria-label="Cards at each cost">{st.curve.map((n, i) => i > 0 && <li key={i}><span className="n">{n}</span><span className="bar" style={{ height: `${(n / maxCurve) * 80}px` }} /><span>{i === 7 ? "7+" : i}</span></li>)}</ol>
              <p className="muted">{st.types.Unit} Units, {st.types.Program} Programs, {st.types.Gear} Gear. {st.sell} can be sold.</p>
            </section>
          )}
          <section>
            <h2>Cost to finish</h2>
            {cost.missing ? <p><strong className="big">{usd(cost.total)}</strong> for the {cost.missing} cards you don't own, at the cheapest printing's market price{cost.unpriced ? `. ${cost.unpriced} have no price yet` : ""}. Shipping not included.</p> : <p>{r.count ? "You own everything in this list." : "Add cards to see a total."}</p>}
          </section>
          <div className="row wrap">
            <button onClick={copy}>Copy list</button>
            <Link className="button" to={`/decks/import?into=${deck.id}`}>Paste cards in</Link>
            <button onClick={() => { removeDeck(deck.id); go("/decks"); }}>Delete deck</button>
          </div>
        </aside>
      </div>
    </>
  );
}
