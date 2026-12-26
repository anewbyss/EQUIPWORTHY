import { useEffect } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useData } from "./lib/data";
import { daysOld } from "./lib/market";
import { useSaveFailed } from "./lib/store";
import Home from "./pages/Home";
import { Flash, Learn, LessonPage } from "./pages/Learn";
import { CardPage, Cards, ProductPage } from "./pages/Cards";
import { DeckLab, Decks } from "./pages/Decks";
import Synergies from "./pages/Synergies";
import Market from "./pages/Market";
import Collection from "./pages/Collection";

const NAV = [["/learn", "Learn"], ["/cards", "Cards"], ["/synergies", "Synergies"], ["/decks", "Decks"], ["/market", "Market"], ["/collection", "Collection"]];

export default function App() {
  const { asOf } = useData();
  const failed = useSaveFailed();
  const { pathname } = useLocation();
  // Braces matter: newer browsers return a promise from scrollTo, which React would call as a cleanup.
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const old = daysOld(asOf);
  return (
    <>
      <header className="top">
        <Link to="/" className="brand"><img src="./favicon.svg" alt="" width={26} height={26} />Night Ledger</Link>
        <nav aria-label="Main">{NAV.map(([to, t]) => <NavLink key={to} to={to}>{t}</NavLink>)}</nav>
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
          <Route path="/synergies" element={<Synergies />} />
          <Route path="/decks" element={<Decks />} />
          <Route path="/decks/:id" element={<DeckLab />} />
          <Route path="/market" element={<Market />} />
          <Route path="/collection" element={<Collection />} />
          <Route path="*" element={<><h1>Page not found</h1><p><Link to="/">Go to the start page</Link></p></>} />
        </Routes>
      </main>
      <footer>
        TCGplayer market prices in USD, via <a href="https://tcgcsv.com/">TCGCSV</a>, as of {asOf}. Tournament data from <a href="https://deckodex.com/cyberpunk">Deckodex</a>.
        Unofficial fan app, not affiliated with WeirdCo or CD PROJEKT RED. Not financial advice. Official rules: <a href="https://cyberpunktcg.com/gameplay-guide">gameplay guide</a>.
      </footer>
    </>
  );
}
