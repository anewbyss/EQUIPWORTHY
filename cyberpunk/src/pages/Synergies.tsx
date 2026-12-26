import { Link, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { cheapest } from "../lib/market";
import { THEMES } from "../lib/synergy";
import type { Card } from "../lib/types";
import { CardTile } from "../ui";

export default function Synergies() {
  const { catalog, ix, prices } = useData();
  const [sp, setSp] = useSearchParams();
  const th = THEMES.find((t) => t.id === sp.get("theme")) ?? THEMES[0];
  const pool = catalog.cards.filter((c) => !c.upcoming);
  const pick = (m: Map<string, Set<string>>) => pool.filter((c) => m.get(c.id)?.has(th.id)).sort((a, b) => (a.type === "Legend" ? 0 : 1) - (b.type === "Legend" ? 0 : 1) || (a.color ?? "").localeCompare(b.color ?? ""));
  const group = (title: string, hint: string, list: Card[]) => (
    <section><h2>{title} <span className="muted">{list.length}</span></h2><p>{hint}</p>
      <ul className="tiles small">{list.map((c) => <CardTile key={c.id} card={c} price={cheapest(c, prices)?.price ?? null} />)}</ul></section>
  );
  const everyCard = th.id === "gear" || th.id === "program";
  return (
    <>
      <h1>Synergies</h1>
      <p className="lead">Pick a game plan. Payoffs reward you for it, and enablers make it happen. A good deck runs more enablers than payoffs.</p>
      <div className="themes" role="group" aria-label="Game plan">{THEMES.map((t) => <button key={t.id} aria-pressed={t === th} onClick={() => setSp({ theme: t.id }, { replace: true })}>{t.title}</button>)}</div>
      <p className="theme-blurb">{th.blurb}</p>
      {group("Payoffs", "Cards that get better when you do this.", pick(ix.wants))}
      {everyCard ? <section><h2>Enablers</h2><p>Every {th.id === "gear" ? "Gear" : "Program"} card counts. <Link to={`/cards?type=${th.id === "gear" ? "Gear" : "Program"}`}>See them all</Link></p></section>
        : group("Enablers", "Cards that make it happen.", pick(ix.gives))}
      <p className="muted">Matches come from each card's rules text, so they point to good ideas rather than proven decks. For tag teams such as Arasaka, open a card and look under "Works well with".</p>
    </>
  );
}
