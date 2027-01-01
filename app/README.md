# Trade-Disk — solo build (run it locally)

The Trading Station and its tools, running on your own machine: a Node server
(built-in HTTP + SQLite, **no external services of its own**) that serves the
static front ends and an `/api`. Demo data by default; opt into live Yahoo quotes
per data group in Admin (personal use). No orders — ever.

## Requirements
- **Node 22.5+** (uses the built-in `node:sqlite`).

## Run it (two commands)
```bash
cd app
npm run setup     # installs + builds the 3 front ends, seeds the demo database
npm start         # starts the server
```
Then open **http://localhost:8787** — the Station launcher.

- `/` — the **Station** (launcher)
- `/journal/` — the **Journal** (working: ledger, calendar, stats, notes, and import by hand, from a CSV, or from Tradovate's own Performance and Cash History files: `core/tradovate.mjs`)
  A futures trade written down by hand gets the dollars of its own contract (`core/futures.mjs`), a usual fee when none is given, and can be looked at apart from stocks.
- `/radar/` — **Radar** (Screener · Shortlist · Market · Settings · 4-tab Analysis)
- `/admin/` — **Admin** — the data-source feed switch (personal ⇄ commercial, provider per group, keys). Linked from the Station footer.

## Handy
- `npm run seed` — reset the demo database (22 trades + 8 radar stocks + market snapshot).
- `npm run refresh` — pull live quotes for the Radar watchlist from the Price group's
  active feed. Set that group to **Yahoo** in Admin first (or use the Refresh button there);
  on demo it's a no-op. Wires groups 1·2·3·4·7 (price/volume/range/indicators/name);
  5·6·8 stay demo until a paid feed is added.
- `npm test` — the Radar test suite (144 tests; no network or database needed). The review
  it came from is in `test/RADAR-REVIEW.md`.
- Re-run `npm run setup` any time to rebuild after code changes.

## Futures (built, for review, not live)
Radar and the Lab have two sides, **Stocks | Futures**, switched at the top (`ui-shared/kind.js`). The two never share a list.
Free prices for personal use, so only in Personal mode.
- **Radar:** the market table, ready-made futures screeners and a page for each market with its price levels.
  `api/futures.mjs`, `core/futuresMarkets.mjs` (markets, dollars per point, screeners), `core/futuresDay.mjs` (the futures day runs
  from 18:00 to 17:00 New York time; the contract that is traded now; levels). The table is 10 minutes late, candles about 30.
  "Busy" compares the volume so far with what the market usually has done by that time of its day (the average of two months of
  half-hour candles), and says nothing in the first minutes. Each market has its own hours: grains pause, cattle has no night,
  crypto never closes; US holidays and half days follow CME's calendar of 2027.
- **Lab:** tests a strategy on each market by itself, in dollars for one contract after fees: `api/labFutures.mjs`,
  `core/lab/futures.mjs`, the same engine as for stocks. Free 5-minute candles go back about two months. Where one contract
  replaces the next, the older prices are moved onto the price of the contract traded now, so the jump is never a gain or a loss; a
  market whose prices are too patchy for that is refused. Prices and stops lie on the contract's steps, a target counts only when the
  price went one step past it, and a signal of one day never opens a trade on the next.
- **Journal:** futures trades come from Tradovate's files, see above.
- Tests: `test/futures.test.mjs`, `test/lab-futures.test.mjs`, `test/tradovate.test.mjs`, `test/journal-futures.test.mjs`; in a browser:
  `test/e2e/futures.e2e.mjs`, `test/e2e/tradovate.e2e.mjs`.

## What's where
- `server.mjs` — the front door: serves `web/` + routes `/api/...`.
- `db/` — schema + seed (SQLite at `data/journal.db`).
- `api/` — the Journal and Radar read/write services.
- `ui/` (Journal), `ui-radar/` (Radar), `ui-station/` (Station) — Vite/React apps
  that build into `web/`.

> Note: parts of this page predate the move to Supabase — the API now reads and writes
> through Supabase (`lib/supabase.mjs`), and TradeLab (`/lab/`, `ui-lab/`) is built.
> TradePilot is not built yet. Hosted mode (accounts, Postgres/
> Supabase, licensed data providers) is designed in `/design`, not built here.
