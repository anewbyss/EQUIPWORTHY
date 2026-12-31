import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { priceOf, usd } from "../lib/market";
import { RATIO, describe, sure, unpack, type Hit, type Pixels, type Pose } from "../lib/scan";
import type { ScanJob } from "../lib/scan.worker";
import { notify, setOwned, useSaved } from "../lib/store";
import type { Card } from "../lib/types";
import { CardImage } from "../ui";

const W = 300, H = 400, FRAME = 0.82; // the on-screen frame is 82% of the picture's height
const GUESS: Pose = { x: W / 2, y: H / 2, w: H * FRAME * RATIO, h: H * FRAME, tilt: 0 };

/** Draw onto a small canvas and read the pixels. `cover` crops to fill, otherwise the whole picture fits. */
function grab(src: CanvasImageSource, sw: number, sh: number, cover: boolean, w = W, h = H): Pixels {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const k = cover ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  g.fillStyle = "#777"; g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = "high";
  g.drawImage(src, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
  return { data: g.getImageData(0, 0, w, h).data, width: w, height: h };
}
const picture = (url: string, cors = false) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = url; });

/** The matcher, loaded only on this page. Printings newer than the bundled fingerprints are worked out here. */
function useMatcher(pids: number[]) {
  const [ready, setReady] = useState<"loading" | "ok" | "failed">("loading");
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    let gone = false;
    const w = new Worker(new URL("../lib/scan.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    void (async () => {
      try {
        const r = await fetch("./data/scan.json");
        if (!r.ok) throw new Error(`${r.status}`);
        const known = unpack(await r.json());
        if (gone) return;
        w.postMessage({ prints: known } satisfies ScanJob);
        setReady("ok");
        const have = new Set(known.map(([p]) => p)), missing = pids.filter((p) => !have.has(p)).slice(0, 400);
        for (let i = 0; i < missing.length && !gone; i += 6) {
          const got = await Promise.all(missing.slice(i, i + 6).map(async (pid): Promise<[number, Float32Array][]> => {
            try {
              const im = await picture(`https://tcgplayer-cdn.tcgplayer.com/product/${pid}_200w.jpg`, true), { naturalWidth: a, naturalHeight: b } = im;
              const v = describe(grab(im, a, b, true, a, b), { x: a / 2, y: b / 2, w: a, h: b, tilt: 0 });
              return v ? [[pid, v]] : [];
            } catch { return []; } // no picture for this one yet
          }));
          if (!gone && got.flat().length) w.postMessage({ prints: got.flat() } satisfies ScanJob);
        }
      } catch { if (!gone) setReady("failed"); }
    })();
    return () => { gone = true; w.terminate(); };
  }, [pids]);
  const look = (im: Pixels, loose: boolean) => new Promise<Hit[]>((ok, no) => {
    const w = worker.current!;
    w.onmessage = (e: MessageEvent<Hit[]>) => ok(e.data);
    w.onerror = no;
    w.postMessage({ im, guess: GUESS, loose } satisfies ScanJob);
  });
  return { ready, look };
}

export default function Scan() {
  const { catalog, items } = useData();
  const cardOf = useMemo(() => new Map(catalog.cards.flatMap((c) => c.prints.map((p) => [p.pid, c] as const))), [catalog]);
  const pids = useMemo(() => [...cardOf.keys()], [cardOf]);
  const { ready, look } = useMatcher(pids);
  const video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null);
  const [cam, setCam] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [found, setFound] = useState<Hit[] | null>(null);
  const [maybe, setMaybe] = useState<Card[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const id = (pid: number) => cardOf.get(pid)?.id;

  useEffect(() => () => cam?.getTracks().forEach((t) => t.stop()), [cam]);
  useEffect(() => { if (video.current && cam) { video.current.srcObject = cam; void video.current.play().catch(() => {}); } }, [cam]);

  // Keep looking until a card is clear, twice in a row unless the first look is very good.
  useEffect(() => {
    if (!cam || found || ready !== "ok") return;
    let gone = false, last: string | undefined;
    const began = Date.now();
    setSlow(false);
    void (async () => {
      while (!gone) {
        const v = video.current;
        if (v && v.videoWidth && !document.hidden) {
          const hits = await look(grab(v, v.videoWidth, v.videoHeight, true), false).catch(() => []);
          if (gone) return;
          const now = sure(hits, id) ? id(hits[0].pid) : undefined;
          if (now && (now === last || hits[0].score > 0.85)) { navigator.vibrate?.(40); setMaybe([]); setFound(hits); return; }
          last = now;
          if (Date.now() - began > 7000) setSlow(true);
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    })();
    return () => void (gone = true);
  }, [cam, found, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setProblem("");
    if (!navigator.mediaDevices?.getUserMedia) { setProblem("This browser doesn't give websites a camera. Use a photo instead."); return; }
    try {
      setCam(await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }));
    } catch (e) {
      setProblem((e as Error).name === "NotAllowedError" ? "The camera is blocked. Allow it for this site in your browser settings, or use a photo instead."
        : (e as Error).name === "NotFoundError" ? "No camera found on this device. Use a photo instead." : "The camera didn't start. Another app may be using it. Try again, or use a photo.");
    }
  };
  const fromPhoto = async (f?: File) => {
    if (file.current) file.current.value = "";
    if (!f) return;
    setBusy(true); setProblem(""); setFound(null); setMaybe([]);
    const url = URL.createObjectURL(f);
    try {
      const im = await picture(url);
      const hits = await look(grab(im, im.naturalWidth, im.naturalHeight, false), true);
      if (sure(hits, id)) setFound(hits);
      else setMaybe([...new Set(hits.map((h) => cardOf.get(h.pid)!))].slice(0, 4));
    } catch { setProblem("That photo couldn't be read. Try a JPEG or PNG."); }
    URL.revokeObjectURL(url);
    setBusy(false);
  };
  const next = () => { setFound(null); setMaybe([]); window.scrollTo(0, 0); };
  const card = found && cardOf.get(found[0].pid);
  return (
    <>
      <h1>Scan a card</h1>
      <div className="scan">
        <div className={`viewer${cam ? " live" : ""}`}>
          {cam ? <video ref={video} playsInline muted aria-label="Camera view" /> : (
            <div className="viewer-off">
              <button className="primary" disabled={ready !== "ok"} onClick={() => void start()}>Start camera</button>
              <button disabled={ready !== "ok" || busy} onClick={() => file.current?.click()}>Use a photo</button>
            </div>
          )}
          <span className="viewer-frame" aria-hidden="true" />
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void fromPhoto(e.target.files?.[0])} />
        <div>
          {problem && <p className="notice" role="alert">{problem}</p>}
          {ready === "failed" && <p className="notice bad" role="alert">The scanner didn't load. Check your connection, then reload the page.</p>}
          {card ? <Result key={found![0].pid} card={card} hits={found!} onNext={next} onAdd={(t) => setAdded((a) => [t, ...a])} /> : (
            <>
              <p role="status">{busy ? "Looking at your photo…" : cam ? "Looking for a card…" : ready === "loading" ? "Getting the scanner ready…" : "Lay one card flat and fill the frame with it."}</p>
              {cam && slow && <p>Not getting it? Fill the frame, hold the card upright, and tilt it away from the light if it's foil.</p>}
              {maybe.length > 0 && <Pick cards={maybe} onPick={(c) => { setFound([{ pid: c.prints[0].pid, score: 0 }]); setMaybe([]); }} />}
              {cam && <div className="row wrap"><button onClick={() => file.current?.click()} disabled={busy}>Use a photo</button><button onClick={() => setCam(null)}>Stop camera</button></div>}
              <p className="muted">Pictures stay on this device. Nothing is uploaded. <Link to="/cards">Search by name instead</Link></p>
            </>
          )}
          {added.length > 0 && <section><h2>Added just now</h2><ul>{added.map((k, i) => { const it = items.get(k)!; return <li key={added.length - i}>{it.name}<small className="muted">{it.detail}</small></li>; })}</ul><p><Link to="/collection">See your collection</Link></p></section>}
        </div>
      </div>
    </>
  );
}

function Pick({ cards, onPick }: { cards: Card[]; onPick: (c: Card) => void }) {
  return (
    <section>
      <h2>Is it one of these?</h2>
      <ul className="maybe">{cards.map((c) => <li key={c.id}><button onClick={() => onPick(c)}><span className="tile-img"><CardImage pid={c.prints[0].pid} name={c.name} /></span>{c.name}</button></li>)}</ul>
      <p className="muted">If not, take the photo closer, with less glare.</p>
    </section>
  );
}

function Result({ card, hits, onNext, onAdd }: { card: Card; hits: Hit[]; onNext: () => void; onAdd: (key: string) => void }) {
  const { items, prices } = useData();
  const s = useSaved();
  const score = new Map(hits.map((h) => [h.pid, h.score]));
  const top = hits[0].score;
  const all = [...items.values()].filter((i) => i.card?.id === card.id).sort((a, b) => (score.get(b.pid) ?? -1) - (score.get(a.pid) ?? -1));
  // Printings that share the art look the same to the camera, so the person settles which one it is.
  const like = all.filter((i) => (score.get(i.pid) ?? -1) > top - 0.05), rest = all.filter((i) => !like.includes(i));
  const [key, setKey] = useState(all[0].key);
  const item = items.get(key)!, own = s.owned[key];
  // On a phone the answer sits below the camera view, so bring it up.
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (box.current && box.current.getBoundingClientRect().bottom > innerHeight - 70) box.current.scrollIntoView({ block: "start" }); }, []);
  const add = () => {
    const before = own;
    setOwned(key, (own?.qty ?? 0) + 1, own?.paid);
    notify(`Added ${card.name} to your collection.`, () => setOwned(key, before?.qty ?? 0, before?.paid));
    onAdd(key);
    onNext();
  };
  const row = (i: typeof item) => (
    <li key={i.key}><label><input type="radio" name="printing" checked={i.key === key} onChange={() => setKey(i.key)} /><span>{i.detail}</span><b>{usd(priceOf(prices, i.key))}</b></label></li>
  );
  return (
    <section ref={box} className="scan-hit" role="status">
      <div className="row"><span className="tile-img"><CardImage pid={item.pid} name={card.name} /></span>
        <div><h2>{card.name}</h2><p className="muted">{own ? `You own ${own.qty} of this printing.` : "Not in your collection yet."}</p></div></div>
      {all.length > 1 && <p>Which printing is it? Check the number on the card's lower left edge.</p>}
      <ul className="prints">{like.map(row)}</ul>
      {rest.length > 0 && <details open={rest.some((i) => i.key === key)}><summary>Other printings ({rest.length})</summary><ul className="prints">{rest.map(row)}</ul></details>}
      <div className="row wrap"><button className="primary" onClick={add}>Add to collection</button><button onClick={onNext}>Skip</button><Link className="button" to={`/card/${card.id}?print=${key}`}>Open card</Link></div>
    </section>
  );
}
