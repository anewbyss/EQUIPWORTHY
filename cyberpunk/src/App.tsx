import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useData } from "./lib/data";
import { daysOld } from "./lib/market";
import { findCards, isQuestion } from "./lib/rules";
import { dismiss, useNotice, useSaveFailed } from "./lib/store";
import Home from "./pages/Home";
import { Flash, Learn, LessonPage } from "./pages/Learn";
import { CardPage, Cards, ProductPage } from "./pages/Cards";
import { DeckLab, Decks } from "./pages/Decks";
import ImportPage from "./pages/Import";
import Play from "./pages/Play";
import Rules from "./pages/Rules";
import Scan from "./pages/Scan";
import Synergies from "./pages/Synergies";
import Market from "./pages/Market";
import Collection from "./pages/Collection";

const NAV = [["/learn", "Learn"], ["/rules", "Rules"], ["/cards", "Cards"], ["/synergies", "Synergies"], ["/decks", "Decks"], ["/play", "Play"], ["/market", "Market"], ["/collection", "Collection"]];

function Toast() {
  const n = useNotice();
  useEffect(() => {
    if (!n) return;
    const t = setTimeout(dismiss, n.undo ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [n]);
  return (
    <div className="toast-area" role="status">
      {n && <div className="toast" key={n.id}><span>{n.text}</span>{n.undo && <button onClick={() => { n.undo!(); dismiss(); }}>Undo</button>}<button aria-label="Dismiss" onClick={dismiss}>✕</button></div>}
    </div>
  );
}

function QuickSearch() {
  const go = useNavigate();
  const { catalog } = useData();
  const [q, setQ] = useState("");
  // Naming two cards means "how do these work together", which is the rules check's job.
  const asks = (s: string) => isQuestion(s) || findCards(s, catalog.cards).cards.length > 1;
  return (
    <form role="search" className="quick" onSubmit={(e) => { e.preventDefault(); if (q.trim()) (go(`/${asks(q) ? "rules" : "cards"}?q=${encodeURIComponent(q.trim())}`), setQ("")); }}>
      <input type="search" aria-label="Search cards, or ask a rules question" placeholder="Cards or rules" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

export default function App() {
  const { asOf } = useData();
  const failed = useSaveFailed();
  const { pathname } = useLocation();
  // Braces matter: newer browsers return a promise from scrollTo, which React would call as a cleanup.
  // Back and Forward keep your place; only a new page starts at the top.
  const nav = useNavigationType();
  useEffect(() => { if (nav !== "POP") window.scrollTo(0, 0); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = daysOld(asOf);
  return (
    <>
      <header className="top">
        <Link to="/" className="brand"><img src="./favicon.svg" alt="" width={26} height={26} />Night City Bingo Book</Link>
        <nav aria-label="Main">{NAV.map(([to, t]) => <NavLink key={to} to={to} className={to === "/synergies" || to === "/learn" ? "minor" : undefined}>{t}</NavLink>)}</nav>
        <QuickSearch />
      </header>
      <main>
        {failed && <p className="notice bad" role="alert">Your last change couldn't be saved on this device. Storage may be full or blocked by private browsing.</p>}
        {old > 3 && <p className="notice">These prices are {old} days old. The daily update may have stopped, so check before you buy or sell.</p>}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/learn/flashcards" element={<Flash />} />
          <Route path="/learn/:id" element={<LessonPage />} />
          <Route path="/cards" element={<Cards />} />
          <Route path="/card/:id" element={<CardPage />} />
          <Route path="/product/:pid" element={<ProductPage />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="/scan" element={<Scan />} />
          <Route path="/synergies" element={<Synergies />} />
          <Route path="/decks" element={<Decks />} />
          <Route path="/decks/import" element={<ImportPage />} />
          <Route path="/decks/:id" element={<DeckLab />} />
          <Route path="/play" element={<Play />} />
          <Route path="/market" element={<Market />} />
          <Route path="/collection" element={<Collection />} />
          <Route path="*" element={<><h1>Page not found</h1><p><Link to="/">Go to the start page</Link></p></>} />
        </Routes>
      </main>
      <footer>
        TCGplayer market prices in USD, via <a href="https://tcgcsv.com/">TCGCSV</a>, as of {asOf}. Tournament data from <a href="https://deckodex.com/cyberpunk">Deckodex</a>.
        Unofficial fan app, not affiliated with WeirdCo or CD PROJEKT RED. Not financial advice. Official rules: <a href="https://cyberpunktcg.com/gameplay-guide">gameplay guide</a>.
      </footer>
      <Toast />
    </>
  );
}
