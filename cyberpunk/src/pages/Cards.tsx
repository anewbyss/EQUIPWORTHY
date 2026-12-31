import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { artPrint, cardKeys, cheapest, move, priceOf, series, usd, type Item } from "../lib/market";
import { newDeck, notify, saveDeck, setOwned, setWatch, useSaved } from "../lib/store";
import { COPIES, fits, ramLimits } from "../lib/deck";
import { partners } from "../lib/synergy";
import { COLORS, TYPES, type Card } from "../lib/types";
import { CardImage, CardTile, Change, MoneyInput, PriceChart, Seg, Stepper, Swatch, mainPrint } from "../ui";

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const matches = (c: Card, q: string) => {
  const hay = plain(`${c.name} ${c.text} ${c.tags.join(" ")}`);
  return plain(q).split(/\s+/).every((w) => hay.includes(w));
};

export function Cards() {
  const { catalog, prices, items } = useData();
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? "";
  const set = (k: string, v: string) => setSp((p) => { v ? p.set(k, v) : p.delete(k); return p; }, { replace: true });
  const tags = useMemo(() => [...new Set(catalog.cards.flatMap((c) => c.tags))].sort(), [catalog]);
  const rarities = useMemo(() => [...new Set(catalog.cards.flatMap((c) => c.prints.map((p) => p.rarity)))].filter(Boolean).sort(), [catalog]);
  const dear = get("art") === "high", inSet = get("set"), rarity = get("rarity");
  // With a set or rarity filter on, the art and price come from the printings that match it.
  const rows = useMemo(() => catalog.cards.map((c) => {
    const art = artPrint(c, prices, dear, c.prints.filter((p) => (!inSet || p.set === +inSet) && (!rarity || p.rarity === rarity)));
    return { c, art, price: art?.price ?? null };
  }), [catalog, prices, dear, inSet, rarity]);
  const sort = get("sort") || "name";
  const list = rows
    .filter(({ c }) => (!get("q") || matches(c, get("q"))) && (!get("color") || c.color === get("color")) && (!get("type") || c.type === get("type"))
      && (!get("cost") || (get("cost") === "7" ? (c.cost ?? 0) >= 7 : c.cost === +get("cost"))) && (!get("ram") || c.ram === +get("ram"))
      && (!get("tag") || c.tags.includes(get("tag")))
      && (!(get("set") || get("rarity")) || c.prints.some((p) => (!get("set") || p.set === +get("set")) && (!get("rarity") || p.rarity === get("rarity")))))
    .sort((a, b) => sort === "cost" ? (a.c.cost ?? 99) - (b.c.cost ?? 99) : sort === "low" ? (a.price ?? 1e9) - (b.price ?? 1e9)
      : sort === "high" ? (b.price ?? -1) - (a.price ?? -1) : a.c.name.localeCompare(b.c.name));
  const select = (k: string, label: string, options: [string, string][]) => (
    <label className="field">{label}<select value={get(k)} onChange={(e) => set(k, e.target.value)}><option value="">Any</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  );
  const NAMES: Record<string, string> = { color: "Color", type: "Type", cost: "Cost", ram: "RAM", tag: "Tag", rarity: "Rarity", set: "Set" };
  const active = Object.keys(NAMES).filter((k) => get(k));
  const shown = (k: string) => k === "set" ? catalog.sets.find((s) => `${s.id}` === get(k))?.name ?? get(k) : k === "cost" && get(k) === "7" ? "7 or more" : get(k);
  const same = (a: (string | number)[]): [string, string][] => a.map((x) => [`${x}`, `${x}`]);
  return (
    <>
      <div className="row between"><h1>Cards</h1><span className="row"><Link className="button" to="/scan">Scan a card</Link><Link to="/synergies">Browse by synergy</Link></span></div>
      <div className="row wrap search-row">
        <label className="field wide">Search names, text and tags<input type="search" value={get("q")} onChange={(e) => set("q", e.target.value)} placeholder="Arasaka, blocker, draw…" /></label>
        <label className="field">Sort by<select value={sort} onChange={(e) => set("sort", e.target.value)}><option value="name">Name</option><option value="cost">Cost</option><option value="high">Price, high first</option><option value="low">Price, low first</option></select></label>
      </div>
      <div className="field art-pick"><span>Show each card's</span><Seg label="Which art to show" value={dear ? "high" : "low"} onChange={(v) => set("art", v === "high" ? v : "")} options={[["low", "Cheapest art"], ["high", "Most expensive art"]]} /></div>
      <details className="filter-box"><summary>Filters{active.length ? ` (${active.length} on)` : ""}</summary><div className="filters">
        {select("color", "Color", same(COLORS))}
        {select("type", "Type", same(TYPES))}
        {select("cost", "Cost", [...same([1, 2, 3, 4, 5, 6]), ["7", "7 or more"]])}
        {select("ram", "RAM", same([1, 2, 3, 4, 5, 6]))}
        {select("tag", "Tag", same(tags))}
        {select("rarity", "Rarity", same(rarities))}
        {select("set", "Set", catalog.sets.map((s) => [`${s.id}`, s.name]))}
      </div></details>
      {active.length > 0 && <div className="chips">{active.map((k) => <button key={k} aria-label={`Remove filter ${NAMES[k]}: ${shown(k)}`} onClick={() => set(k, "")}>{NAMES[k]}: {shown(k)} ✕</button>)}</div>}
      <p className="muted" role="status">{list.length} {list.length === 1 ? "card" : "cards"}, showing the {dear ? "priciest" : "cheapest"} printing.</p>
      {get("q").trim().includes(" ") && <p><Link to={`/rules?q=${encodeURIComponent(get("q"))}`}>Check "{get("q")}" as a rules question</Link></p>}
      {list.length ? <ul className="tiles">{list.map(({ c, price, art }) => <CardTile key={c.id} card={c} price={price} art={art && { ...art, detail: dear ? items.get(art.key)?.detail.split(" · ").slice(1).join(" · ") ?? "" : "" }} />)}</ul>
        : <p className="empty">No cards match. <button className="link" onClick={() => setSp({})}>Clear filters</button></p>}
    </>
  );
}

function Printing({ item }: { item: Item }) {
  const { prices } = useData();
  const s = useSaved();
  const own = s.owned[item.key], w = s.watch[item.key];
  const price = priceOf(prices, item.key);
  return (
    <section className="printing">
      <h2>{item.detail}</h2>
      <PriceChart data={series(prices, item.key)} label={`${item.name}, ${item.detail}`} />
      <p>1 day <Change m={move(prices, item.key, 1)} /> &nbsp; 7 days <Change m={move(prices, item.key, 7)} /> &nbsp; 30 days <Change m={move(prices, item.key, 30)} /> &nbsp; <span className="muted">Lowest listing {usd(prices.low[item.key])}</span></p>
      <div className="row wrap">
        <span className="field">You own<Stepper label={item.name} value={own?.qty ?? 0} onChange={(q) => setOwned(item.key, q, own?.paid)} /></span>
        {own && <MoneyInput label="Paid each" value={own.paid} onChange={(paid) => setOwned(item.key, own.qty, paid)} />}
        <span className="field">Watchlist<button aria-pressed={!!w} onClick={() => setWatch(item.key, w ? null : { below: price != null ? Math.round(price * 80) / 100 : undefined })}>{w ? "Watching" : "Watch price"}</button></span>
        {w && <><MoneyInput label="Tell me below" value={w.below} onChange={(below) => setWatch(item.key, { ...w, below })} /><MoneyInput label="Tell me above" value={w.above} onChange={(above) => setWatch(item.key, { ...w, above })} /></>}
        <a className="button" href={`https://www.tcgplayer.com/product/${item.pid}`} target="_blank" rel="noreferrer">See on TCGplayer</a>
      </div>
      {w && <p className="muted">Targets show on the start page when you open the app.</p>}
    </section>
  );
}

export function CardPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { cards } = useData();
  const card = cards.get(id!);
  if (!card) return <><h1>Card not found</h1><p><Link to="/cards">Browse all cards</Link></p></>;
  return <CardBody key={card.id + (sp.get("print") ?? "")} card={card} print={sp.get("print")} />;
}

function CardBody({ card, print }: { card: Card; print: string | null }) {
  const { catalog, prices, items, ix } = useData();
  const all = [...items.values()].filter((i) => i.card?.id === card.id)
    .sort((a, b) => (priceOf(prices, a.key) ?? 1e9) - (priceOf(prices, b.key) ?? 1e9));
  const [key, setKey] = useState(all.find((i) => i.key === print)?.key ?? cheapest(card, prices)?.key ?? cardKeys(card, prices)[0] ?? all[0].key);
  const item = items.get(key) ?? all[0];
  const [more, setMore] = useState(false);
  const pals = useMemo(() => partners(ix, card, catalog.cards.filter((c) => !c.upcoming || card.upcoming)), [ix, card, catalog]);
  const facts: [string, string | number | null][] = [["Type", card.type], ["Cost", card.cost], ["Power", card.power], ["RAM", card.ram ?? "Not known yet"], ["Sell tag", card.sell ? "Yes" : "No"], ["Tags", card.tags.join(", ") || null]];
  return (
    <>
      <div className="card-head">
        <span className="tile-img large"><CardImage pid={item.pid} name={card.name} size={400} /></span>
        <div>
          <Swatch color={card.color} />{card.upcoming && <span className="tag">Upcoming, not playable yet</span>}
          <h1>{card.name}</h1>
          <p className="card-text">{card.text || "No rules text listed."}</p>
          {card.text && <p><Link to={`/rules?cards=${card.id}`}>When does this happen in a turn?</Link></p>}
          <dl className="facts">{facts.map(([k, v]) => v != null && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {!card.upcoming && <AddToDeck card={card} />}
          {card.type === "Legend" && !card.upcoming && <StartDeck card={card} />}
        </div>
      </div>
      <Printing key={item.key} item={item} />
      {all.length > 1 && (
        <section>
          <h2>All printings</h2>
          <ul className="list pick">{all.map((i) => (
            <li key={i.key}><button className="link" aria-pressed={i.key === item.key} onClick={() => setKey(i.key)}>{i.detail}</button><span>{usd(priceOf(prices, i.key))}</span><Change m={move(prices, i.key, 7)} /></li>
          ))}</ul>
        </section>
      )}
      <section>
        <h2>Works well with</h2>
        {pals.length ? (
          <>
            <ul className="pairs">{pals.slice(0, more ? 60 : 8).map((p) => (
              <li key={p.card.id}>
                <span className="tile-img tiny"><CardImage pid={mainPrint(p.card).pid} name="" /></span>
                <span><Link to={`/card/${p.card.id}`}>{p.card.name}</Link> <span className="muted">{p.card.color} {p.card.type}</span>{p.matches.slice(0, 2).map((m) => <small key={m.theme}><b>{m.title}:</b> {m.text}</small>)}</span>
              </li>
            ))}</ul>
            {pals.length > 8 && <button onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show ${Math.min(60, pals.length)} matches`}</button>}
          </>
        ) : <p className="empty">No specific partners found. This card stands on its own stats.</p>}
      </section>
    </>
  );
}

function AddToDeck({ card }: { card: Card }) {
  const { cards } = useData();
  const { decks } = useSaved();
  const [picked, setPicked] = useState("");
  const deck = decks.find((d) => d.id === picked) ?? decks[decks.length - 1];
  if (!deck) return null;
  const legend = card.type === "Legend";
  const have = legend ? Number(deck.legends.includes(card.id)) : deck.cards[card.id] ?? 0;
  const full = legend ? !have && deck.legends.length >= 3 : have >= COPIES;
  const outside = !legend && deck.legends.length > 0 && fits(card, ramLimits(deck.legends.flatMap((id) => cards.get(id) ?? []))) === false;
  const add = () => {
    saveDeck(legend ? { ...deck, legends: [...deck.legends, card.id] } : { ...deck, cards: { ...deck.cards, [card.id]: have + 1 } });
    notify(`Added ${card.name} to ${deck.name}.`, () => saveDeck(deck));
  };
  return (
    <div className="add-deck">
      <div className="row wrap">
        <label className="field">Add to deck<select value={deck.id} onChange={(e) => setPicked(e.target.value)}>{decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <button onClick={add} disabled={full || (legend && have > 0)}>{have ? (legend ? "In this deck" : `Add another (${have} in)`) : "Add"}</button>
        <Link to={`/decks/${deck.id}`}>Open deck</Link>
      </div>
      {outside && <p className="muted">This needs more {card.color} RAM than that deck's Legends give, so it won't be legal there.</p>}
      {full && <p className="muted">{legend ? "That deck already has three Legends." : `That deck already has ${COPIES} copies.`}</p>}
    </div>
  );
}

function StartDeck({ card }: { card: Card }) {
  const [id, setId] = useState<string | null>(null);
  if (id) return <p className="notice good">Deck started. <Link to={`/decks/${id}`}>Open it in the deck lab</Link></p>;
  return <button className="primary" onClick={() => { const d = newDeck(`${card.name.split(" - ")[0]} deck`, [card.id]); saveDeck(d); setId(d.id); }}>Build a deck with this Legend</button>;
}

export function ProductPage() {
  const { pid } = useParams();
  const { items } = useData();
  const item = items.get(`${pid}N`) ?? items.get(`${pid}F`);
  if (!item) return <><h1>Product not found</h1><p><Link to="/market">Go to the market</Link></p></>;
  return (
    <>
      <div className="card-head"><span className="tile-img large sealed"><CardImage pid={item.pid} name={item.name} size={400} /></span><h1>{item.name}</h1></div>
      <Printing item={item} />
    </>
  );
}
