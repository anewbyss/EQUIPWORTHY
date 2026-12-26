# Night City Bingo Book (first called Night Ledger): a Cyberpunk TCG companion (design and plan)

Approved in chat on 2026-12-26, with synergies and deck-building tips added.

**Why:** help someone picking up the Cyberpunk TCG learn to play, build legal decks that work, and watch what cards are worth.

## Goals
- **Learn:** short lessons in our own words, each with a quiz and saved progress; keyword glossary; flashcards; a Gig dice trainer.
- **Cards:** search and filter; every printing priced separately; "works well with" and why.
- **Decks:** pick three Legends, add cards, get live rule checks, tips and ranked suggestions, and the cost to finish.
- **Market:** daily and weekly movers, price charts, sealed products, watchlist with target prices.
- **Collection:** what you own, what you paid, what it is worth.

## Not in this version
Price forecasts (history starts September 2026), scanning, sync between devices, an iOS app, condition-specific prices.

## Constraints
- cyberpunktcg.com's terms forbid scraping and copying: lessons are original and link to the official rules.
- TCGCSV sends no CORS header, so a daily GitHub Action fetches prices; the app reads the published JSON and falls back to a bundled copy.
- Synergies come from visible rules over card text, and every match states its reason. Tips are labelled rules of thumb, separate from hard rule errors.
- Everything is saved on the device under `nightledger.*`, because the site shares an origin with EquipWorthy.

## Approaches considered
1. **Separate app in `cyberpunk/`, same repo and site (chosen).** Own look and data; no risk to the Magic app.
2. Game switch inside EquipWorthy: shares collection code, but nearly every screen assumes Scryfall and Magic rules.
3. New repository: cleanest split, but duplicates the publishing set-up.

## Parts
| Part | Files | Checked by |
|---|---|---|
| Data job | `scripts/cyberpunk/build_data.py`, `.github/workflows/cyberpunk.yml` | `test_build_data.py` |
| Card, market, deck and synergy logic | `cyberpunk/src/lib/` | vitest |
| Screens | `cyberpunk/src/pages/` | browser run, desktop and phone |
| Publishing | `pages.yml`, `ci.yml`, EquipWorthy's `sw.js` | combined build |

## Failure cases to cover
Missing price today; card with unknown RAM or cost; saved data that is corrupt or names a card no longer listed; offline or failed feed; one set failing to download (must not wipe its cards or history).
