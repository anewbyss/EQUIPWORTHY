import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { move, movers, priceOf, usd, watchHit, type Mover } from "../lib/market";
import { setWatch, useSaved } from "../lib/store";
import { Change, ItemName, Seg } from "../ui";

export default function Market() {
  const { items, prices, catalog, asOf } = useData();
  const s = useSaved();
  const [days, setDays] = useState(7);
  const [min, setMin] = useState(1);
  const { up, down } = useMemo(() => movers(items, prices, days, min), [items, prices, days, min]);
  const watch = Object.entries(s.watch).filter(([k]) => items.has(k));
  const sealed = catalog.sealed.flatMap((p) => items.get(`${p.pid}N`) ?? items.get(`${p.pid}F`) ?? []).sort((a, b) => (priceOf(prices, b.key) ?? -1) - (priceOf(prices, a.key) ?? -1));
  const table = (title: string, rows: Mover[]) => (
    <section><h2>{title}</h2>
      {rows.length ? <ul className="list">{rows.slice(0, 20).map((m) => <li key={m.item.key}><ItemName item={m.item} /><span>{usd(m.to)}<small className="muted">was {usd(m.from)}</small></span><Change m={m} /></li>)}</ul> : <p className="empty">Nothing moved enough to list.</p>}
    </section>
  );
  return (
    <>
      <h1>Market</h1>
      <p className="lead">TCGplayer market prices, updated {asOf}. This is a new game, so prices can swing on only a few sales.</p>
      <section>
        <h2>Watchlist</h2>
        {watch.length ? <ul className="list">{watch.map(([k, w]) => {
          const hit = watchHit(w, priceOf(prices, k));
          return <li key={k}><ItemName item={items.get(k)!} /><span>{usd(priceOf(prices, k))}<small className="muted">{[w.below != null && `below ${usd(w.below)}`, w.above != null && `above ${usd(w.above)}`].filter(Boolean).join(", ") || "no target"}</small></span>
            {hit ? <span className="tag good">Target hit</span> : <Change m={move(prices, k, 7)} />}<button aria-label={`Stop watching ${items.get(k)!.name}`} onClick={() => setWatch(k, null)}>Remove</button></li>;
        })}</ul> : <p className="empty">Open a card and choose "Watch price" to set a target. <Link to="/cards">Browse cards</Link></p>}
      </section>
      <div className="row wrap">
        <Seg label="Period" value={days} onChange={setDays} options={[[1, "1 day"], [7, "7 days"], [30, "30 days"]]} />
        <Seg label="Minimum price" value={min} onChange={setMin} options={[[1, "$1+"], [5, "$5+"], [25, "$25+"]]} />
      </div>
      <div className="cols">{table("Risers", up)}{table("Fallers", down)}</div>
      <section><h2>Sealed products</h2><ul className="list">{sealed.map((i) => <li key={i.key}><ItemName item={i} /><span>{usd(priceOf(prices, i.key))}</span><Change m={move(prices, i.key, days)} /></li>)}</ul></section>
    </>
  );
}
