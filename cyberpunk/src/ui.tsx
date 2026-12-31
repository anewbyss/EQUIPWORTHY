import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Card } from "./lib/types";
import { pct, usd, type Item, type Move } from "./lib/market";

export function CardImage({ pid, name, size = 200 }: { pid: number; name: string; size?: 200 | 400 }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [pid]);
  if (bad) return <span className="img-missing" aria-hidden="true">{name}</span>;
  return <img src={`https://tcgplayer-cdn.tcgplayer.com/product/${pid}_${size}w.jpg`} alt="" loading="lazy" onError={() => setBad(true)} />;
}

/** The cheapest-looking plain printing first: latest non-foil-special print is usually the standard art. */
export const mainPrint = (c: Card) => c.prints.find((p) => /Common|Uncommon|Rare$|^Epic|Secret/.test(p.rarity) && !/Nova|Iconic/.test(p.rarity)) ?? c.prints[0];

export const Swatch = ({ color }: { color: string | null }) => <span className={`swatch c-${(color ?? "none").toLowerCase()}`}>{color ?? "No color"}</span>;

export function Change({ m }: { m: Move | null }) {
  if (!m) return <span className="muted">–</span>;
  return <span className={m.pct > 0 ? "up" : m.pct < 0 ? "down" : "muted"}>{m.pct > 0 ? "▲ " : m.pct < 0 ? "▼ " : ""}{pct(m.pct)}</span>;
}

export function CardTile({ card, price, art, children }: { card: Card; price?: number | null; art?: { pid: number; key: string; detail: string } | null; children?: ReactNode }) {
  return (
    <li className="tile">
      <Link to={`/card/${card.id}${art ? `?print=${art.key}` : ""}`} className="tile-link">
        <span className="tile-img"><CardImage pid={art?.pid ?? mainPrint(card).pid} name={card.name} /></span>
        <strong>{card.name}</strong>
      </Link>
      <span className="tile-meta"><Swatch color={card.color} /> {card.type}{card.upcoming ? " · Upcoming" : price !== undefined ? ` · ${usd(price)}` : ""}</span>
      {art?.detail && <small className="muted">{art.detail}</small>}
      {children}
    </li>
  );
}

export const itemLink = (i: Item) => (i.card ? `/card/${i.card.id}` : `/product/${i.pid}`);
export function ItemName({ item }: { item: Item }) {
  return (
    <span className="item-name">
      <Link to={itemLink(item)}>{item.name}</Link>
      <small className="muted">{item.detail}</small>
    </span>
  );
}

export function Seg<T extends string | number>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

const DAY = 86_400_000;
const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** One price line with a hover/touch/arrow-key readout. */
export function PriceChart({ data, label }: { data: [string, number][]; label: string }) {
  const [days, setDays] = useState(400);
  const [at, setAt] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const pts = useMemo(() => {
    const end = data.length ? Date.parse(data[data.length - 1][0]) : 0;
    return data.filter(([d]) => end - Date.parse(d) <= days * DAY);
  }, [data, days]);
  useEffect(() => setAt(null), [pts]);
  if (data.length < 2) return <p className="empty">Not enough price history for a chart yet.</p>;

  const W = 640, H = 220, L = 58, R = 12, T = 14, B = 26;
  const xs = pts.map(([d]) => Date.parse(d)), ys = pts.map(([, p]) => p);
  const x0 = xs[0], x1 = xs[xs.length - 1];
  const lo0 = Math.min(...ys), hi0 = Math.max(...ys), pad = (hi0 - lo0 || hi0 || 1) * 0.12;
  const lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
  const X = (x: number) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (y: number) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
  const i = at ?? pts.length - 1;
  const pick = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    xs.forEach((v, k) => { if (Math.abs(X(v) - x) < Math.abs(X(xs[best]) - x)) best = k; });
    setAt(best);
  };
  return (
    <figure className="chart">
      <div className="row between">
        <figcaption><strong className="big">{usd(ys[i])}</strong> <span className="muted">{nice(pts[i][0])}</span></figcaption>
        <Seg label="Time range" value={days} onChange={setDays} options={[[7, "7D"], [30, "30D"], [400, "All"]]} />
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
        aria-label={`${label}: ${usd(ys[0])} on ${nice(pts[0][0])} to ${usd(ys[ys.length - 1])} on ${nice(pts[pts.length - 1][0])}. Arrow keys read each day.`}
        onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)}
        onKeyDown={(e) => {
          const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          if (step) (e.preventDefault(), setAt(Math.max(0, Math.min(pts.length - 1, i + step))));
        }}>
        {[lo0, (lo0 + hi0) / 2, hi0].filter((v, k, a) => a.indexOf(v) === k).map((v) => (
          <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className="grid" /><text x={L - 8} y={Y(v) + 4} textAnchor="end">{usd(v)}</text></g>
        ))}
        <text x={L} y={H - 6}>{nice(pts[0][0])}</text>
        <text x={W - R} y={H - 6} textAnchor="end">{nice(pts[pts.length - 1][0])}</text>
        <path className="line" d={pts.map(([, p], k) => `${k ? "L" : "M"}${X(xs[k]).toFixed(1)},${Y(p).toFixed(1)}`).join("")} />
        {at != null && <line x1={X(xs[i])} x2={X(xs[i])} y1={T} y2={H - B} className="cross" />}
        <circle cx={X(xs[i])} cy={Y(ys[i])} r={5} className="dot" />
      </svg>
      <span className="sr" aria-live="polite">{at != null ? `${nice(pts[i][0])}: ${usd(ys[i])}` : ""}</span>
    </figure>
  );
}

/** Number box that lets you clear it while typing; empty means "not set". */
export function MoneyInput({ label, value, onChange }: { label: string; value?: number; onChange: (v: number | undefined) => void }) {
  const [text, setText] = useState(value?.toString() ?? "");
  useEffect(() => setText((t) => (parseFloat(t) === value ? t : value?.toString() ?? "")), [value]);
  return (
    <label className="field">{label}
      <input inputMode="decimal" placeholder="$" value={text}
        onChange={(e) => {
          const t = e.target.value.replace(/[^0-9.]/g, "");
          setText(t);
          const n = parseFloat(t);
          onChange(Number.isFinite(n) ? n : undefined);
        }} />
    </label>
  );
}

export function Stepper({ label, value, max = 999, onChange }: { label: string; value: number; max?: number; onChange: (n: number) => void }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button aria-label={`Remove one ${label}`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
      <output>{value}</output>
      <button aria-label={`Add one ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}
