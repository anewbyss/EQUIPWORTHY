import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { pct, priceOf, usd } from "../lib/market";
import { makeBackup, parseBackup, setOwned, update, useSaved, type Saved } from "../lib/store";
import { ItemName, Stepper } from "../ui";

export default function Collection() {
  const { items, prices } = useData();
  const s = useSaved();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Saved | null>(null);
  const [msg, setMsg] = useState("");
  const rows = Object.entries(s.owned).map(([key, o]) => ({ key, ...o, item: items.get(key), price: priceOf(prices, key) }))
    .sort((a, b) => (b.price ?? 0) * b.qty - (a.price ?? 0) * a.qty);
  const value = rows.reduce((n, r) => n + (r.price ?? 0) * r.qty, 0);
  // Profit only counts rows with both a price paid and a current price.
  const known = rows.filter((r) => r.paid != null && r.price != null);
  const paid = known.reduce((n, r) => n + r.paid! * r.qty, 0);
  const gain = known.reduce((n, r) => n + r.price! * r.qty, 0) - paid;
  const save = () => {
    const url = URL.createObjectURL(new Blob([makeBackup(s)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "bingo-book-backup.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const open = async (f?: File) => {
    if (!f) return;
    try { setPending(parseBackup(await f.text())); setMsg(""); } catch { setPending(null); setMsg("That file isn't a backup from this app. Nothing was changed."); }
    if (file.current) file.current.value = "";
  };
  return (
    <>
      <div className="row between"><h1>Collection</h1><Link className="button primary" to="/scan">Scan a card</Link></div>
      {rows.length ? (
        <>
          <p className="lead"><strong className="big">{usd(value)}</strong> at market price{paid > 0 && <>, <span className={gain >= 0 ? "up" : "down"}>{gain >= 0 ? "up" : "down"} {usd(Math.abs(gain))} ({pct((gain / paid) * 100)})</span> on what you paid</>}.</p>
          <ul className="list">{rows.map((r) => (
            <li key={r.key}>{r.item ? <ItemName item={r.item} /> : <span className="item-name">Item {r.key} is no longer listed</span>}
              <span>{usd(r.price == null ? null : r.price * r.qty)}<small className="muted">{r.paid != null ? `paid ${usd(r.paid * r.qty)}` : "price paid not set"}</small></span>
              <Stepper label={r.item?.name ?? "item"} value={r.qty} onChange={(q) => setOwned(r.key, q, r.paid)} /></li>
          ))}</ul>
          <p className="muted">Market prices are for near-mint copies in general; played cards sell for less. Selling fees aren't included.</p>
        </>
      ) : <p className="empty">Nothing here yet. Scan your cards with your camera, or open a card, choose the printing you own, and press +. <Link to="/cards">Find a card</Link></p>}
      <section>
        <h2>Backup</h2>
        <p>Your collection, decks, watchlist and lessons are saved only in this browser. Download a backup to keep them safe or move them to another device.</p>
        <div className="row wrap"><button onClick={save}>Download backup</button><button onClick={() => file.current?.click()}>Restore a backup</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void open(e.target.files?.[0])} /></div>
        {pending && <div className="notice"><p>Replace everything saved here with this backup? It has {Object.keys(pending.owned).length} collection entries and {pending.decks.length} decks.</p>
          <div className="row"><button className="danger" onClick={() => { update(() => pending); setPending(null); setMsg("Backup restored."); }}>Replace my data</button><button onClick={() => setPending(null)}>Cancel</button></div></div>}
        <p role="status">{msg}</p>
      </section>
    </>
  );
}
