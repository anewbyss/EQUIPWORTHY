# Night City Bingo Book: Cyberpunk TCG companion

An unofficial web app in `cyberpunk/`. Run it with `cd cyberpunk && npm install && npm run dev`; test with `npm test`.

## Data
`scripts/cyberpunk/build_data.py` runs daily (`.github/workflows/cyberpunk.yml`, 20:43 UTC, on `main`) and publishes to the `cyberpunk-data` branch. The app shows its bundled copy at once, then switches to the published one if it is newer.

| File | Contents |
|---|---|
| `catalog.json` | Cards (printings merged), sets, sealed products |
| `prices.json` | `dates`, plus one market-price series per product and finish (`715007F` is foil, `N` is normal); `low` is today's lowest listing |
| `meta.json` | Legend trios from tournament decks |

- Prices: TCGplayer via [TCGCSV](https://tcgcsv.com/), category 92. History starts 2026-09-11: every third day until late November, then daily.
- Tournament trios: [Deckodex](https://deckodex.com/cyberpunk) open data, linked from each trio.
- A failed download stops the job, so a partial catalogue never replaces a good one.
- When printings disagree on a stat, the most common value wins. Known mistakes are corrected in `FIXES`; spelling differences go in `ALIASES`.
- The official site's terms forbid scraping, so nothing is taken from it. Lessons are original.

To refresh the bundled copy: `python3 scripts/cyberpunk/build_data.py --out cyberpunk/public/data`.

## Synergies
`cyberpunk/src/lib/synergy.ts` holds a list of themes. For each, one rule finds cards that **want** something (payoffs) and another finds cards that **give** it (enablers). Two cards match when one gives what the other wants. Tags in capitals in card text ("ARASAKA Units") and named characters also match. Every match shows its reason. New sets may bring wording the rules don't know, so read the Synergies page after a release.

## Deck lab
`cyberpunk/src/lib/deck.ts`. **Rule errors** follow the official guide: 3 Legends with unique names, 40 to 50 other cards, 3 copies, RAM limits by color. "Unique names" is read as one Legend per character. **Tips** are our own rules of thumb and never make a deck illegal.

## Pasting deck lists
`cyberpunk/src/lib/decklist.ts` reads one or many lists: quantities before or after the name, card codes (`MS01-080`), section headings and `# Deck name`. Close misspellings are corrected and shown. Shared names are settled by section where possible; otherwise the player chooses. Nothing is saved until they confirm, and Undo reverses it. New sets need their code added to `SETS`.

## Saved data
The app was first called Night Ledger. Its storage and backup ids keep that name so existing data still loads.

One `localStorage` value, `nightledger.v1`, cleaned on load. Backup and restore are on the Collection page.
