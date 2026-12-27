import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { RULINGS, SCENES, SOURCES, findCards, flow, guessScene, judge, moments, related, type Moment, type Scene, type Source, type StepId } from "../lib/rules";
import type { Card } from "../lib/types";
import { CardImage, Seg, mainPrint } from "../ui";

const EXAMPLES = [
  "My Unit has Zetatech Faceplate and Gorilla Arms. Can I adjust a Gig before Gorilla Arms triggers?",
  "If my blocker is defeated, does the rival still steal a Gig?",
  "Does Satori draw before Sandevistan readies the Unit?",
  "Can I Call a Legend on my rival's turn?",
];
const Src = ({ s }: { s: Source }) => <small className={`src ${s}`}>{SOURCES[s]}</small>;

export default function Rules() {
  const { catalog, cards } = useData();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const picked = (params.get("cards") ?? "").split(",").flatMap((id) => cards.get(id) ?? []);
  const dropped = (params.get("without") ?? "").split(",").filter(Boolean);
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const found = useMemo(() => findCards(q, catalog.cards), [q, catalog]);
  const list = [...new Set([...found.cards, ...picked])].filter((c) => !dropped.includes(c.id));
  const unsure = found.unsure.filter((u) => !u.options.some((c) => list.includes(c)));
  const scene = (SCENES.find(([s]) => s === params.get("scene"))?.[0] ?? guessScene(q, list)) as Scene;
  const set = (change: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };
  const ask = (s: string) => setParams(s.trim() ? { q: s.trim() } : {});
  const verdict = q || list.length > 1 ? judge(q, list, scene) : null;
  const rulings = q ? related(q, verdict ? 3 : 5, list) : [];
  const nothing = q && !list.length && !unsure.length && !rulings.length && !/\b(turn|order|phases?|steps?|attack\w*|fight\w*|steal\w*)\b/i.test(q);
  const all = list.flatMap(moments);
  const shown = new Set(flow(scene).map((s) => s.id));
  const elsewhere = all.filter((m) => !m.steps.some((s) => shown.has(s)));
  return (
    <>
      <h1>Check a rule</h1>
      <form role="search" className="ask-rule" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <label className="field">Describe the situation, and name the cards
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLES[0]}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); } }} />
        </label>
        <div className="row"><button className="primary">Check it</button>{q && <button type="button" onClick={() => ask("")}>Clear</button>}</div>
      </form>

      {!q && !list.length && <section><h2>Try one of these</h2><ul className="ask-list">{EXAMPLES.map((x) => <li key={x}><button className="link" onClick={() => ask(x)}>{x}</button></li>)}</ul></section>}

      {unsure.map((u) => (
        <section key={u.said}><h2>Which "{u.said}"?</h2>
          <div className="chips">{u.options.map((c) => <button key={c.id} onClick={() => set({ cards: [...picked, c].map((x) => x.id).join(",") })}>{c.name}</button>)}</div>
        </section>
      ))}

      {verdict && (
        <section className={`verdict ${verdict.tone}`} role="status">
          <h2>{verdict.head}</h2>
          <p>{verdict.why}<Src s={verdict.source} /></p>
          {verdict.notes.length > 0 && <ul>{verdict.notes.map((n) => <li key={n.text}>{n.text}<Src s={n.source} /></li>)}</ul>}
        </section>
      )}
      {nothing && <p className="notice">Nothing here matches that yet. Try naming the cards as printed, or use the turn order below. For a tournament, ask a judge.</p>}
      {rulings.length > 0 && <section><h2>{verdict || list.length ? "Related rules" : "Answers"}</h2><Answers list={rulings} /></section>}

      {list.length > 0 && (
        <section>
          <h2>{list.length === 1 ? "Card" : "Cards"} in this question</h2>
          <ul className="asked">{list.map((c) => (
            <li key={c.id}>
              <Link to={`/card/${c.id}`} className="tile-img" aria-label={`Open ${c.name}`}><CardImage pid={mainPrint(c).pid} name="" /></Link>
              <div><b>{c.name}</b>{c.text ? <p className="card-text">{c.text}</p> : <p className="muted">No rules text.</p>}</div>
              <button aria-label={`Remove ${c.name}`} onClick={() => set({ cards: picked.filter((x) => x !== c).map((x) => x.id).join(","), without: [...dropped, c.id].join(",") })}>✕</button>
            </li>
          ))}</ul>
        </section>
      )}

      <section>
        <div className="row between"><h2>{list.length ? "Step by step" : "Turn order"}</h2><Seg label="Show" value={scene} onChange={(s) => set({ scene: s })} options={SCENES} /></div>
        <Timeline scene={scene} all={all} />
        {elsewhere.length > 0 && <><h3>Not part of this</h3><ul className="slots">{elsewhere.map((m) => <Slot key={m.card.id + m.text} m={m} />)}</ul></>}
      </section>

      {!q && <section><h2>Common questions</h2><Answers list={RULINGS} /></section>}
      <p className="muted">An unofficial summary in our own words, checked against the official rules and FAQ in December 2026. Each answer says where it comes from. For a ruling that counts, use the <a href="https://cyberpunktcg.com/comprehensive-rules" target="_blank" rel="noreferrer">Comprehensive Rules</a> and <a href="https://cyberpunktcg.com/rules-faq" target="_blank" rel="noreferrer">card FAQ</a>, or ask a judge.</p>
    </>
  );
}

const Answers = ({ list }: { list: typeof RULINGS }) => (
  <dl className="answers">{list.map((r) => <div key={r.q}><dt>{r.q}</dt><dd>{r.a}<Src s={r.source} /></dd></div>)}</dl>
);

const Slot = ({ m }: { m: Moment }) => <li><b>{(m.card as Card).name}</b> {m.text}</li>;

function Timeline({ scene, all }: { scene: Scene; all: Moment[] }) {
  const steps = flow(scene);
  const phases = [...new Set(steps.map((s) => s.phase))];
  const at = (id: StepId) => all.filter((m) => m.steps.includes(id));
  return (
    <div className="timeline">{phases.map((ph) => {
      const mine = steps.filter((s) => s.phase === ph);
      return (
        <div key={ph}>
          {phases.length > 1 && <h3>{ph}{ph === "Main phase" ? <small className="muted">Any order, as often as you can pay for, except where it says once</small> : scene === "turn" && ph === "Attack" ? <small className="muted">Part of the main phase. Finish one attack before you do anything else.</small> : null}</h3>}
          {(() => { const T = ph === "Main phase" ? "ul" : "ol"; return <T className="steps">{mine.map((s) => {
            const here = at(s.id);
            return <li key={s.id} className={here.length ? "hit" : ""}><strong>{s.title}</strong><p>{s.text}</p>{here.length > 0 && <ul className="slots">{here.map((m) => <Slot key={m.card.id + m.text} m={m} />)}</ul>}</li>;
          })}</T>; })()}
        </div>
      );
    })}</div>
  );
}
