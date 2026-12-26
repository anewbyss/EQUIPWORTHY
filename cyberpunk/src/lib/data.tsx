import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Card, Catalog, Meta, Prices, PriceKey } from "./types";
import { buildItems, type Item } from "./market";
import { buildIndex, type SynergyIndex } from "./synergy";

/** Published daily by .github/workflows/cyberpunk.yml. The bundled copy covers first load and failures. */
const FEED = "https://raw.githubusercontent.com/anewbyss/EQUIPWORTHY/cyberpunk-data";
const BUNDLED = "./data";

interface Raw { catalog: Catalog; prices: Prices; meta: Meta | null }
export interface Data extends Raw {
  cards: Map<string, Card>;
  items: Map<PriceKey, Item>;
  ix: SynergyIndex;
  /** Date of the newest prices. */
  asOf: string;
}

async function json(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.json();
}

async function loadFrom(base: string): Promise<Raw> {
  const [catalog, prices, meta] = await Promise.all([
    json(`${base}/catalog.json`), json(`${base}/prices.json`), json(`${base}/meta.json`).catch(() => null),
  ]);
  if (!catalog?.cards?.length || !prices?.dates?.length || !prices.p) throw new Error("Unexpected data");
  return { catalog, prices, meta };
}

const newest = (r: Raw) => r.prices.dates[r.prices.dates.length - 1];
const Ctx = createContext<Data | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    const use = (r: Raw) => !gone && setRaw((cur) => (cur && newest(cur) >= newest(r) ? cur : r));
    void Promise.allSettled([loadFrom(BUNDLED).then(use), loadFrom(FEED).then(use)]).then((rs) => {
      if (!gone && rs.every((r) => r.status === "rejected")) setFailed(true);
    });
    return () => void (gone = true);
  }, []);

  const data = useMemo<Data | null>(
    () => raw && {
      ...raw, asOf: newest(raw), cards: new Map(raw.catalog.cards.map((c) => [c.id, c])),
      items: buildItems(raw.catalog, raw.prices), ix: buildIndex(raw.catalog.cards),
    },
    [raw],
  );

  if (data) return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
  return (
    <main className="boot">
      {failed ? (
        <>
          <h1>Card data didn't load</h1>
          <p>Check your connection, then try again. Your saved decks and collection are safe.</p>
          <button className="primary" onClick={() => location.reload()}>Try again</button>
        </>
      ) : <p role="status">Loading cards and prices…</p>}
    </main>
  );
}

export const useData = () => useContext(Ctx)!;
