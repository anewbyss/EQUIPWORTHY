import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useData } from "../lib/data";
import { GLOSSARY, LESSONS, gigChecks, nextCards, rollDice, type Quiz } from "../lib/learn";
import { finishLesson, setBox, useSaved } from "../lib/store";
import { CardImage, mainPrint } from "../ui";

export function Learn() {
  const s = useSaved();
  return (
    <>
      <h1>Learn to play</h1>
      <p><Link className="button" to="/rules">Check a rule or scenario</Link></p>
      <p className="lead">Seven short lessons, in order. Each ends with a quick quiz.</p>
      <ol className="lessons">
        {LESSONS.map((l, i) => (
          <li key={l.id}><Link to={`/learn/${l.id}`}>
            <span className="num">{i + 1}</span>
            <span><strong>{l.title}</strong><small className="muted">{l.summary}</small></span>
            {s.lessons[l.id] && <span className="tag good">Done</span>}
          </Link></li>
        ))}
      </ol>
      <div className="row"><Link className="button primary" to="/learn/flashcards">Practice with flashcards</Link><Link className="button" to="/decks">Deck-building tips</Link></div>
      <h2>Glossary</h2>
      <dl className="glossary">{GLOSSARY.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
    </>
  );
}

function Question({ quiz, n, onRight }: { quiz: Quiz; n: number; onRight: () => void }) {
  const [pick, setPick] = useState<number | null>(null);
  const right = pick === quiz.answer;
  return (
    <fieldset className="quiz">
      <legend>{n}. {quiz.q}</legend>
      {quiz.options.map((o, i) => (
        <button key={o} className={pick === i ? (right ? "right" : "wrong") : ""} aria-pressed={pick === i} disabled={right}
          onClick={() => { setPick(i); if (i === quiz.answer) onRight(); }}>{o}</button>
      ))}
      <p role="status">{pick == null ? "" : right ? `Right. ${quiz.why}` : "Not quite. Try another answer."}</p>
    </fieldset>
  );
}

function DiceTrainer() {
  const [dice, setDice] = useState(() => rollDice());
  const { cred, checks } = gigChecks(dice);
  return (
    <section className="dice">
      <div className="row between"><h2>Try it: roll your six Gigs</h2><button className="primary" onClick={() => setDice(rollDice())}>Roll again</button></div>
      <ul className="die-row">{dice.map((d) => <li key={d.sides} className={d.value === 1 ? "min" : d.value >= 8 ? "high" : ""}><b>{d.value}</b><small>d{d.sides}</small></li>)}</ul>
      <p role="status"><strong className="big">{cred}</strong> Street Cred</p>
      <ul className="checks">{checks.map((c) => <li key={c.label} className={c.on ? "on" : ""}><span>{c.on ? "✓" : "✗"} {c.label}</span> <Link to={`/synergies?theme=${c.theme}`}>Cards that care</Link></li>)}</ul>
    </section>
  );
}

export function LessonPage() {
  const { id } = useParams();
  return <LessonBody key={id} id={id!} />;
}

function LessonBody({ id }: { id: string }) {
  const s = useSaved();
  const i = LESSONS.findIndex((l) => l.id === id);
  const l = LESSONS[i];
  const [right, setRight] = useState<Set<number>>(new Set());
  if (!l) return <><h1>Lesson not found</h1><p><Link to="/learn">See all lessons</Link></p></>;
  const next = LESSONS[i + 1];
  const answer = (n: number) => {
    const now = new Set(right).add(n);
    setRight(now);
    if (now.size === l.quiz.length) finishLesson(l.id);
  };
  return (
    <article className="lesson">
      <p><Link to="/learn">All lessons</Link> <span className="muted">Lesson {i + 1} of {LESSONS.length}</span></p>
      <h1>{l.title}</h1>
      {l.body.map(([h, t]) => <section key={h}><h2>{h}</h2><p>{t}</p></section>)}
      {l.dice && <DiceTrainer />}
      <h2>Check yourself</h2>
      {l.quiz.map((q, n) => <Question key={q.q} quiz={q} n={n + 1} onRight={() => answer(n)} />)}
      {s.lessons[l.id] && (
        <p className="notice good">Lesson done. {next ? <Link to={`/learn/${next.id}`}>Next: {next.title}</Link> : <Link to="/decks">Now build your first deck</Link>}</p>
      )}
      <p className="muted">For exact wording, see the <a href="https://cyberpunktcg.com/gameplay-guide">official gameplay guide</a> and <a href="https://cyberpunktcg.com/comprehensive-rules">comprehensive rules</a>.</p>
    </article>
  );
}

export function Flash() {
  const { catalog } = useData();
  const s = useSaved();
  const [round, setRound] = useState(0);
  const [n, setN] = useState(0);
  const [open, setOpen] = useState(false);
  const all = useMemo(() => [
    ...GLOSSARY.map(([t, d]) => ({ id: `g:${t}`, front: t, back: d, pid: null as number | null })),
    ...catalog.cards.filter((c) => c.text && !c.upcoming).map((c) => ({
      id: `c:${c.id}`, front: c.name, pid: mainPrint(c).pid,
      back: `${[c.color, c.type, c.cost != null && `cost ${c.cost}`, c.power != null && `power ${c.power}`].filter(Boolean).join(" · ")}\n${c.text}`,
    })),
  ], [catalog]);
  // The round is fixed when it starts, so answering doesn't reshuffle it.
  const deck = useMemo(() => {
    const terms = nextCards(all.filter((x) => x.id.startsWith("g:")), s.flash, 5);
    const cards = nextCards(all.filter((x) => x.id.startsWith("c:")), s.flash, 5);
    return [...terms, ...cards];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, round]);
  const known = all.filter((c) => (s.flash[c.id] ?? 0) >= 2).length;
  const c = deck[n];
  const grade = (box: number) => { setBox(c.id, box); setOpen(false); setN(n + 1); };
  return (
    <>
      <p><Link to="/learn">All lessons</Link></p>
      <h1>Flashcards</h1>
      <p className="lead">Ten at a time: five terms, five cards. Ones you miss come back sooner. You know {known} of {all.length} so far.</p>
      {c ? (
        <div className="flash">
          <p className="muted">{n + 1} of {deck.length}</p>
          <h2>{c.front}</h2>
          {!open ? <><p>{c.pid ? "What does this card do?" : "What does this mean?"}</p><button className="primary" onClick={() => setOpen(true)}>Show answer</button></> : (
            <>
              <div className="flash-back">{c.pid && <span className="tile-img"><CardImage pid={c.pid} name={c.front} /></span>}<p className="card-text">{c.back}</p></div>
              <div className="row"><button onClick={() => grade(0)}>Didn't know it</button><button className="primary" onClick={() => grade((s.flash[c.id] ?? 0) + 1)}>Knew it</button></div>
            </>
          )}
        </div>
      ) : <div className="flash"><h2>Round done</h2><button className="primary" onClick={() => { setN(0); setRound(round + 1); }}>Play another ten</button></div>}
    </>
  );
}
