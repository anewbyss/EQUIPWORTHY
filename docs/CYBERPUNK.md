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
- The official site's terms forbid scraping, so no text or data is copied from it. Lessons are original.

To refresh the bundled copy: `python3 scripts/cyberpunk/build_data.py --out cyberpunk/public/data`.

## Synergies
`cyberpunk/src/lib/synergy.ts` holds a list of themes. For each, one rule finds cards that **want** something (payoffs) and another finds cards that **give** it (enablers). Two cards match when one gives what the other wants. Tags in capitals in card text ("ARASAKA Units") and named characters also match. Every match shows its reason. New sets may bring wording the rules don't know, so read the Synergies page after a release.

## Deck lab
`cyberpunk/src/lib/deck.ts`. **Rule errors** follow the official guide: 3 Legends with unique names, 40 to 50 other cards, 3 copies, RAM limits by color. "Unique names" is read as one Legend per character. **Tips** are our own rules of thumb and never make a deck illegal.

## Pasting deck lists
`cyberpunk/src/lib/decklist.ts` reads one or many lists: quantities before or after the name, card codes (`MS01-080`), section headings and `# Deck name`. Close misspellings are corrected and shown. Shared names are settled by section where possible; otherwise the player chooses. Nothing is saved until they confirm, and Undo reverses it. New sets need their code added to `SETS`.

## Playing against the computer
`/play` runs games in the browser. The code is in `cyberpunk/src/sim/`:

- `engine.ts`: the rules, as one generator that pauses whenever a player has a choice. Randomness comes from a seed, so a game is just its seed plus the player's answers. Undo and surviving a reload both replay that list.
- `cards.ts`: what each card does, by card id, with a `score`/`ai` hint for the computer. **A new set needs entries here.** `sim.test.ts` fails when a released card in the bundled catalogue has rules text and no entry; until then the app plays the card without its effect and says so.
- `play.ts`: the computer's choices, replays, win-rate runs and the ready-made opponents (tournament Legends with a main deck this app builds).

The rules follow WeirdCo's [Comprehensive Rules](https://cyberpunktcg.com/comprehensive-rules) and [card FAQ](https://cyberpunktcg.com/rules-faq) (last updated 9 November 2026), read by hand and restated in our own words; recheck both when they change. Triggered effects never run on the spot: they go into a waiting list with `later`, and `settle` runs it at the points where the rules say so, letting each player order their own. The computer picks the best-looking move one step at a time, so win rates suit comparing versions of a deck, not forecasting tournaments.

## Rules check
`/rules` answers a typed question or scenario; `cyberpunk/src/lib/rules.ts` does the work, with no AI service involved. It finds the cards named in the question, sorts each printed effect into a step of the turn (`WHEN`, `moments`), compares the steps (`judge`) and looks up common questions (`RULINGS`). Every answer carries its source: the Comprehensive Rules, the official FAQ, the printed card, or our own reading. New cards need no work unless they use a new trigger word; then add it to `WHEN`. The header search sends anything phrased as a question here.

## Card scanner
`/scan` names a card from the camera or a photo. It all runs on the device; no picture is uploaded. `cyberpunk/src/lib/scan.ts` shrinks the picture to a small fingerprint of light and color, tries it at different places, sizes and tilts, and compares it with one for every printing. Below the `SURE` limits it names nothing (camera) or offers four guesses (photo).

Printings that share the same art, and foil or not, can't be told apart this way, so the person picks from a list.

`cyberpunk/public/data/scan.json` holds the fingerprints. After a new set, run `python3 scripts/cyberpunk/build_scan.py` (needs Pillow) and commit the file. Until then the scan page works out the missing ones from TCGplayer's pictures each time it opens. If you change `describe` in `scan.ts`, change it in the script too.

On simulated photos the camera search named 75 of 75 easy ones. With heavy blur, glare, tilt and bad light it was right on 146 of 150, and 135 of those passed the limits, with no wrong names passing. Pictures with no card passed 3 times in 50; the camera asks for the same card twice in a row unless the match is very strong. These are simulations, not phone tests.

## Saved data
The app was first called Night Ledger. Its storage and backup ids keep that name so existing data still loads.

One `localStorage` value, `nightledger.v1`, cleaned on load. Backup and restore are on the Collection page.
