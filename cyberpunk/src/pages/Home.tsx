import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { LESSONS } from "../lib/learn";
import { movers, priceOf, usd, watchHit } from "../lib/market";
import { useSaved } from "../lib/store";
import { Change, ItemName } from "../ui";

export default function Home() {
  const { items, prices } = useData();
  const s = useSaved();
  const next = LESSONS.find((l) => !s.lessons[l.id]);
  const done = LESSONS.filter((l) => s.lessons[l.id]).length;
  const { up, down } = movers(items, prices, 7, 2);
  const owned = Object.entries(s.owned);
  const value = owned.reduce((n, [k, o]) => n + (priceOf(prices, k) ?? 0) * o.qty, 0);
  const hits = Object.entries(s.watch).filter(([k, w]) => watchHit(w, priceOf(prices, k)));
  const last = s.decks[s.decks.length - 1];
  return (
    <>
      <section className="hero">
        <div>
          <p className="muted">{done ? `${done} of ${LESSONS.length} lessons done` : "New to the game? Start here"}</p>
          <h1>{next ? next.title : "You know the rules. Build something."}</h1>
          <p>{next ? `${next.summary}. About two minutes, with a short quiz.` : "Pick three Legends and the deck lab will show you what works with them."}</p>
          <Link className="button primary" to={next ? `/learn/${next.id}` : "/decks"}>{next ? (done ? "Continue learning" : "Start the first lesson") : "Open the deck lab"}</Link>
        </div>
        <ol className="pips" aria-hidden="true">{LESSONS.map((l) => <li key={l.id} className={s.lessons[l.id] ? "on" : ""} />)}</ol>
      </section>

      {hits.length > 0 && (
        <section>
          <h2>Watchlist targets hit</h2>
          <ul className="list">{hits.map(([k, w]) => items.get(k) && (
            <li key={k}><ItemName item={items.get(k)!} /><span>{usd(priceOf(prices, k))}</span><span className="tag">{watchHit(w, priceOf(prices, k)) === "below" ? "At or below" : "At or above"} target</span></li>
          ))}</ul>
        </section>
      )}

      <div className="cols">
        <section>
          <div className="row between"><h2>Rising this week</h2><Link to="/market">All movers</Link></div>
          <ul className="list">{up.slice(0, 5).map((m) => <li key={m.item.key}><ItemName item={m.item} /><span>{usd(m.to)}</span><Change m={m} /></li>)}</ul>
          {!up.length && <p className="empty">Nothing over $2 rose this week.</p>}
        </section>
        <section>
          <div className="row between"><h2>Falling this week</h2><Link to="/market">All movers</Link></div>
          <ul className="list">{down.slice(0, 5).map((m) => <li key={m.item.key}><ItemName item={m.item} /><span>{usd(m.to)}</span><Change m={m} /></li>)}</ul>
          {!down.length && <p className="empty">Nothing over $2 fell this week.</p>}
        </section>
      </div>

      <div className="cols">
        <section>
          <h2>Your collection</h2>
          {owned.length ? <p><strong className="big">{usd(value)}</strong> across {owned.reduce((n, [, o]) => n + o.qty, 0)} items. <Link to="/collection">See it all</Link></p>
            : <p>Add a card you own from its page to track what it's worth. <Link to="/cards">Find a card</Link></p>}
        </section>
        <section>
          <h2>Your decks</h2>
          <p><Link to="/play">Test a deck against computer opponents</Link></p>
          {last ? <p>Pick up where you left off: <Link to={`/decks/${last.id}`}>{last.name}</Link></p>
            : <p>Start from a Legend trio that has done well in tournaments. <Link to="/decks">See the trios</Link></p>}
        </section>
      </div>
    </>
  );
}
