import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { ramLimits, resolve, ruleErrors } from "../lib/deck";
import { parseLists, toDeck, type Line } from "../lib/decklist";
import { newDeck, notify, saveDeck, update, useSaved } from "../lib/store";
import type { Card } from "../lib/types";
import { Seg } from "../ui";

const EXAMPLE = `# Street muscle
Legends
1 V: Streetkid
1 Padre
1 Adam Smasher

Main deck
3 Minotaur
3x Ruthless Lowlife
Corporate Surveillance x3`;

// Kept while the app is open, so Undo or a detour to another page never loses the paste.
let draft = "";

export default function ImportPage() {
  const { catalog, cards } = useData();
  const { decks } = useSaved();
  const [sp] = useSearchParams();
  const go = useNavigate();
  const into = decks.find((d) => d.id === sp.get("into"));
  const [text, setTextState] = useState(draft);
  const setText = (t: string) => { draft = t; setTextState(t); };
  // Fixes are kept per line text, so editing one line doesn't lose the others.
  const [fixes, setFixes] = useState<Record<string, Card | null>>({});
  const [mode, setMode] = useState<"add" | "replace">("add");
  const parsed = useMemo(() => parseLists(text, catalog.cards), [text, catalog]);
  const results = parsed.map((p, i) => {
    const mine = Object.fromEntries(p.lines.filter((l) => l.raw in fixes).map((l) => [l.n, fixes[l.raw]]));
    return { p, out: toDeck(p, mine), name: p.name || (parsed.length > 1 ? `Pasted deck ${i + 1}` : "Pasted deck") };
  });
  const open = results.reduce((n, r) => n + r.out.unmatched, 0);
  const usable = results.filter((r) => r.out.legends.length || Object.keys(r.out.cards).length);
  const fix = (l: Line, c: Card | null | undefined) => setFixes((f) => {
    const { [l.raw]: _old, ...rest } = f;
    return c === undefined ? rest : { ...rest, [l.raw]: c };
  });

  const save = () => {
    if (into) {
      const sum = mode === "replace" ? {} : { ...into.cards };
      const legends = mode === "replace" ? [] as string[] : [...into.legends];
      for (const { out } of usable) {
        for (const [id, q] of Object.entries(out.cards)) sum[id] = (sum[id] ?? 0) + q;
        for (const l of out.legends) if (legends.length < 3 && !legends.includes(l)) legends.push(l);
      }
      saveDeck({ ...into, legends: legends.length ? legends : into.legends, cards: sum });
      notify(`Updated ${into.name}.`, () => saveDeck(into));
      return go(`/decks/${into.id}`);
    }
    const made = usable.map(({ out, name }) => ({ ...newDeck(name, out.legends), cards: out.cards }));
    update((s) => ({ ...s, decks: [...s.decks, ...made] }));
    const ids = new Set(made.map((d) => d.id));
    notify(made.length === 1 ? `Saved ${made[0].name}.` : `Saved ${made.length} decks.`, () => { update((s) => ({ ...s, decks: s.decks.filter((d) => !ids.has(d.id)) })); go("/decks/import"); });
    go(made.length === 1 ? `/decks/${made[0].id}` : "/decks");
  };

  return (
    <>
      <p><Link to={into ? `/decks/${into.id}` : "/decks"}>{into ? `Back to ${into.name}` : "All decks"}</Link></p>
      <h1>{into ? `Paste cards into ${into.name}` : "Paste deck lists"}</h1>
      <p className="lead">{into ? "Paste a list and check the matches before anything changes." : "Paste one deck or many. Nothing is saved until you've checked the matches."}</p>
      <div className="import">
        <div>
          <label className="field">Your list
            <textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} spellCheck={false} autoCapitalize="off" />
          </label>
          <div className="row wrap">
            {text ? <button onClick={() => { const old = text; setText(""); notify("Cleared the list.", () => setText(old)); }}>Clear</button> : <button onClick={() => setText(EXAMPLE)}>Try an example</button>}
          </div>
          <details><summary>Formats that work</summary>
            <p>One card per line: <b>3 Floor It</b>, <b>3x Floor It</b>, <b>Floor It x3</b> or <b>3 MS01-080</b>. Lines without a number count as one copy.</p>
            <p>For several decks, start each with <b># Deck name</b>.</p>
          </details>
        </div>
        <div aria-live="polite">
          {!results.length && <p className="empty">Your matched cards will show here.</p>}
          {results.map(({ p, out, name }, i) => {
            const r = resolve({ id: "", name, legends: out.legends, cards: out.cards }, cards);
            const bad = ruleErrors(r), lim = ramLimits(r.legends);
            const show = p.lines.filter((l) => !l.card || l.guessed);
            return (
              <section key={i} className="parsed">
                <h2>{into ? "Matches" : name}</h2>
                <p>{r.legends.length} {r.legends.length === 1 ? "Legend" : "Legends"} and {r.count} other cards {!into && <span className={`tag ${bad.length ? "" : "good"}`}>{bad.length ? "Not legal yet" : "Legal"}</span>}</p>
                {show.length > 0 && <ul className="fixes">{show.map((l) => {
                  const chosen = fixes[l.raw];
                  if (chosen !== undefined) return <li key={l.n}><b>{l.raw}</b><span>{chosen ? `Using ${chosen.name}` : "Skipped"} <button className="link" onClick={() => fix(l, undefined)}>Change</button></span></li>;
                  if (l.card) return <li key={l.n}><b>{l.raw}</b><span>Read as {l.card.name}. <button className="link" onClick={() => fix(l, null)}>Skip it</button></span></li>;
                  return (
                    <li key={l.n} className="open"><b>{l.raw}</b>
                      <span>{l.options.length ? "Which card is this?" : "No card matches this line."}</span>
                      <span className="chips">{l.options.map((c) => <button key={c.id} onClick={() => fix(l, c)}>{c.name} <small className="muted">{c.color} {c.type}</small></button>)}<button onClick={() => fix(l, null)}>Skip line</button></span>
                    </li>
                  );
                })}</ul>}
                {out.extraLegends.length > 0 && <p className="notice">A deck has three Legends, so these are left out: {out.extraLegends.map((c) => c.name).join(", ")}.</p>}
                <details><summary>See the cards</summary>
                  <p>{r.legends.map((c) => c.name).join(", ") || "No Legends"}</p>
                  <ul>{r.main.map((x) => <li key={x.card.id}>{x.qty} {x.card.name}{x.card.color && r.legends.length > 0 && (x.card.ram ?? 0) > lim[x.card.color] ? <span className="muted"> (over your RAM limit)</span> : ""}</li>)}</ul>
                </details>
              </section>
            );
          })}
          {usable.length > 0 && (
            <div className="save-bar">
              {into && <Seg label="How to add" value={mode} onChange={setMode} options={[["add", "Add to deck"], ["replace", "Replace cards"]]} />}
              <button className="primary" onClick={save}>{into ? (mode === "add" ? "Add these cards" : "Replace the deck") : usable.length === 1 ? "Save deck" : `Save ${usable.length} decks`}</button>
              {open > 0 && <p>{open} {open === 1 ? "line has" : "lines have"} no match yet and will be left out.</p>}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
