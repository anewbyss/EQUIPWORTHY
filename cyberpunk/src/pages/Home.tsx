import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useData } from "../lib/data";
import { LESSONS } from "../lib/learn";
import { artPrint, movers, priceOf, usd, watchHit } from "../lib/market";
import { useSaved } from "../lib/store";
import { CardImage, Change, ItemName } from "../ui";

const DOORS = [
  ["/scan", "Scan a card", "Name it with your camera"], ["/cards", "Browse cards", "Search and compare art prices"], ["/decks", "Build a deck", "Or paste a list you have"],
  ["/play", "Play a game", "Against the computer"], ["/learn", "Learn to play", "Seven short lessons"], ["/collection", "Your collection", "What you own and its value"],
];

export default function Home() {
  const { catalog, items, prices } = useData();
  const go = useNavigate();
  const [ask, setAsk] = useState("");
  const showcase = useMemo(() => catalog.cards.flatMap((c) => artPrint(c, prices, true) ?? []).sort((a, b) => b.price - a.price).slice(0, 3), [catalog, prices]);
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
      <section className="opening-page">
        <div>
          <h1>Night City Bingo Book</h1>
          <p className="lead">Rules, cards, decks and prices for the Cyberpunk TCG.</p>
          <form role="search" onSubmit={(e) => { e.preventDefault(); go(`/rules${ask.trim() ? `?q=${encodeURIComponent(ask.trim())}` : ""}`); }}>
            <label className="field">Got a rules question?<input id="ask" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Can a spent Unit block?" enterKeyHint="search" /></label>
            <button className="primary">Check it</button>
          </form>
        </div>
        <ul className="fan" aria-hidden="true">{showcase.map((c) => <li key={c.pid} className="tile-img"><CardImage pid={c.pid} name="" size={400} /></li>)}</ul>
      </section>

      <nav aria-label="What you can do"><ul className="doors">{DOORS.map(([to, t, d]) => <li key={to}><Link to={to}><b>{t}</b><small>{d}</small></Link></li>)}</ul></nav>

      <section className="next-lesson">
        <h2>{next ? (done ? "Keep learning" : "New to the game?") : "You know the rules"}</h2>
        <p>{next ? `${done ? `${done} of ${LESSONS.length} lessons done. ` : ""}Next: ${next.title.toLowerCase()}. About two minutes, with a short quiz.` : "Pick three Legends and the deck lab will show you what works with them."}</p>
        <Link className="button" to={next ? `/learn/${next.id}` : "/decks"}>{next ? (done ? "Continue learning" : "Start the first lesson") : "Open the deck lab"}</Link>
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
            : <p>Add the cards you own to track what they're worth. <Link to="/scan">Scan a card</Link></p>}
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
