# Radar review — 2026-11-11

Scope: the Radar back end (`api/radar.mjs`, `api/registers.mjs`, `core/screeners.mjs`,
`core/screenerTranslate.mjs`, `core/register.mjs`, `core/collect.mjs`, `core/labels.mjs`,
`core/scheduler.mjs`, `core/technicals.mjs`, `core/analysis.mjs`, the TradingView / Yahoo /
Polygon providers, the Radar routes in `server.mjs`) and the pure logic in `ui-radar/src`.
Not reviewed: `core/market.mjs`, `core/oneilGroups.mjs`, `providers/edgar.mjs`,
`providers/news.mjs`, and the React screens themselves.

Run the tests: `cd app && npm install && npm test` (no network, no database needed).
90 tests, all passing. "Live" means checked against the real TradingView scanner.

## Fixed

1. **One bad web address stopped the whole app.** `GET /%E0%A4%A` (no sign-in) made Node
   exit. The server now answers 400, and no request error can end the process.
2. **Scheduled scans could mix accounts.** `readRegister` / `tickerStamps` now take the
   account and filter by it, so the service-role client the scheduler uses is scoped too.
3. **Custom screeners silently returning nothing.** The translator now knows the lengths the
   scanner really has (live, 2026-11-11) and reports any other one with the list:
   SMA/EMA 2, 3, 5–10, 12–15, 20, 21, 25, 26, 30, 34, 40, 50, 55, 60, 75, 89, 100, 120, 144,
   150, 200, 250, 300; RSI 2, 3, 4, 5, 7, 9, 10, 14, 20, 21, 30; VWMA 20, ATR 14, ADX 14,
   CCI 20, ROC 9 only; WMA does not exist. Week high/low now use the 5-day fields and
   Dividend yield uses `dividends_yield_current` (the old field names were empty).
4. **"Device local time" fired on New York time.** The page now saves the device's real time
   zone and the scheduler reads each schedule in its own zone. A schedule saved before this
   change still holds `device` and keeps running on US Eastern until it is saved again.
5. **Built-ins in the builder = the built-ins that run.** MA Stack Breakout and Trend Leaders
   now load with their real 1-minute / 5-minute rules; all five match rule for rule (live:
   same result counts). Eight metrics the built-ins needed were added to the builder library.
6. **RSI** is now Wilder's, matching other platforms. Indicator length is honoured.
7. **"Between"** with an empty bound, or against another filter, is reported instead of run.
8. **Intraday bars** are cached only for a finished day that has bars.
9. **A custom screener can no longer take a built-in's id.**
10. **Card details:** market cap shows 1.5B (not "2B"), a −100% day no longer puts `Infinity`
    on the card, and a stock with no down days counts as accumulating.
11. **Scheduler:** skips NYSE holidays (2026–2027 listed in `core/scheduler.mjs` — extend
    yearly) and ticks three times a minute so a drifting timer cannot step over a due scan.
12. **Smaller:** the daily bar counts as "still forming" only before 16:00 ET; a negative or
    junk `limit` falls back to 50; the analysis cache is capped at 500 tickers;
    `tools/radar-smoke.mjs` (it called the old SQLite API and crashed) is removed.

## Second pass — builder, schedule, cards, Market tab

Checked each against live data (TradingView scanner and Yahoo) as well as by test.

**Builder**
13. **"OR" was ignored** — every condition was ANDed. OR now runs (AND binds tighter:
    `a AND b OR c` is `(a AND b) OR c`); live: 121 + 778 stocks = 899 for the OR of two rules.
14. **A timeframe on a daily-only metric matched nothing.** Performance, week/month high/low,
    pre-market, market cap, valuation, growth and classification metrics exist only on the
    daily view; the timeframe is now ignored for them. Intraday relative volume exists only
    on 5 minutes and always uses it. All 47 runnable metrics × 9 timeframes were swept live.
15. **Reported instead of mis-run:** text metrics (Sector, Industry, Exchange, Country) with
    anything but = / ≠ (the scanner answers HTTP 400); "Percentage distance" mode (it ran as
    a plain value compare); an indicator Source other than Close (it was ignored).

**Schedule** — a tick is now testable end to end: a due window scans, updates the register
and freezes the snapshot, per account and per time zone, once per minute, not on weekends
or holidays (`test/radar-live-paths.test.mjs`).

**Cards**
16. **A falling stock showed "+-1.20 (+-4.00%)" in green.** Sign and colour now follow the move.
17. **Pre-market high / low / range were always 0** and PM/ADR was an approximation; they now
    come from the scanner. ADR% uses the scanner's average daily range (ATR as fallback), and
    the $ change is the scanner's own.
18. **The "Earnings" filter could never match** (nothing set the tag). Cards now carry an
    Earnings tag when the next report is today or within 7 days.
19. **The scanner's data is 15 minutes delayed** (`update_mode: delayed_streaming_900`, the
    free feed). This cannot be changed here; the header now says "15-MIN DELAYED" instead of
    implying real time. Live check: card prices matched Yahoo allowing for that delay.

**Market tab**
20. **During the session it showed yesterday.** Today's forming bar was dropped, so prices and
    day changes were the prior close until 8pm ET. It now uses the live bar (live check: SPY
    price and day % equal Yahoo's); only the distribution-day count waits for the close.
21. **Not refreshed on time.** The snapshot is rebuilt after 2 minutes during the session (10
    outside it), and the open page re-reads it every minute; before, it loaded once and
    changed only when a scan was run by hand.
22. **A reader who could not store the snapshot got the old one** although a fresh one had
    just been built. The fresh one is now returned, kept in memory, and built once for
    concurrent readers.

## Third pass — the items left open after the second

23. **Shortlist tab** now shows every starred stock, quoted fresh by ticker
    (`/api/radar/shortlist-cards`), whichever screener it came from.
24. **The screener list refreshes itself**: once a minute the page re-reads today's saved
    list for the screener on screen (it does not run a scan), so stocks found by a
    scheduled scan appear without pressing Run. Applied filters are kept.
25. **News filter works.** Each card's "news in the last 24h" flag is looked up in the
    background after a scan (Yahoo news search, about half a second per stock, answers kept
    15 minutes) and written into the day's list, so it shows on the next refresh — a scan
    never waits for it (`core/newsFlags.mjs`).
26. **CAN SLIM filter works.** The flag is set when quarterly and annual EPS are both up 25%
    or more — the same earnings test the Growth Pullback screener uses. It is that test
    only, not a full CAN SLIM score.
27. **Outcome labels run twice**: after the 16:00 ET close and again after 20:00 ET, so
    stocks first seen by an after-hours window are labelled.
28. **Builder names**: Sector, Industry, Exchange and Country offer the scanner's exact names
    as a pick-list (`core/reference/tv-classification.json`, captured from the scanner
    2026-11-12) and typed text is matched case-insensitively; an unknown name is reported
    with the closest matches. The "Indicator type" selector on a moving average is removed
    (the filter already is the type).
29. **Sparkline** now follows the day: previous close → pre-market close → open → last.

## Fourth pass — in a real browser, as the owner

Radar was driven in headless Chromium through the real server and real code, with live
market data and an in-memory database in place of Supabase (`test/e2e/`; nothing touches
the hosted project). Every screen loaded with no page or console errors.

30. **The sidebar filters were prototype leftovers.** "Market" (NASDAQ / NYSE) did nothing;
    "Sector" offered five fixed names that never matched a real card; "Pre-Market Movers"
    was ticked by default and did nothing; and pressing Apply silently added a minimum
    activity of 60, relative volume of 2 and a $5–$500 price range. Now: Market filters by
    exchange, Sector lists the industries in the results on screen, Pre-Market works, every
    numeric filter starts off, and Reset keeps the screener on screen. Browser check: Growth
    Pullback 5 cards → "Above 20 EMA" 0 (correct: that screener is below it) → Reset 5.
31. **The header said LIVE at 3am.** It now reads MARKET CLOSED / PRE-MARKET / AFTER-HOURS
    outside the session.
32. **Light theme:** the selected analysis tab was dark text on blue; now white.
33. **Accounts (database, applied 2026-11-12):** a user can no longer set or change their own
    role or plan, and new accounts are members, not owners. The two existing accounts keep
    their owner role (`db/supabase/2026-11-12-profile-role-lock.sql`).

## Fifth pass — the hosted database's own record

Read from the live project (2026-11-12), three trading days back.

34. **The scheduler itself is healthy.** Each of the four all-day schedules fired 85 times a
    day, every 5 minutes from 09:00 to 16:00 ET, and Trend Leaders fired its two pre-market
    runs; every stock seen had its analysis captured (151 of 151, 133 of 133, 277 of 277).
35. **But only ~20 stocks a day got outcome labels** (20 of 151, 23 of 133, 22 of 277). The
    labels job read the day's snapshot rows in one request, and the API returns at most 1000
    rows; a day has 8,000–14,000. It now reads in pages (`lib/pages.mjs`). The day's export
    had the same cap and is paged too. Past days can be back-filled within about a month:
    `POST /api/radar/labels?day=YYYY-MM-DD`.

36. **Analysis context:** the per-ticker cache now holds only the fetched data; each request
    builds its own snapshot, so one user's card name, sector and the current market regime
    are never served from another request's minutes-old copy.
37. **Prototype leftovers removed:** the Notifications button (it only said "outside this
    prototype"); the sidebar's two hard-coded "Quick screeners" now list the user's own saved
    screeners; the indicator catalog returns an empty list, not a server error, when the
    qp-compute service is not configured.

## Still open

- **Finish the Polygon key move.** Done on the hosted database (2026-11-12): `app_secret`
  exists, holds the key, and signed-in users cannot read it. Not done: the old readable row
  in `app_setting` is still there, because the deployed app still runs the old code and
  reads it. After this branch is deployed, delete that row (step 2 in
  `db/supabase/2026-11-11-app-secret.sql`).
- **Re-save the five schedules.** All five saved schedules hold `device` as their time zone,
  so they keep running on US Eastern until each is opened and saved again from the page.
- **Provider keys in `source_group.keys` are readable by every signed-in user** (same
  problem the Polygon key had). No key is stored there today, so nothing is exposed yet;
  move them to `app_secret` before the first one is saved.
- **Supabase Auth: leaked-password protection is off** (the project's only security
  advisory besides the intended policy-less `app_secret`). Turn it on in the dashboard:
  https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- **Back-fill the missing labels** after deploy (item 35) for each day since collection
  began, before Yahoo's month of 5-minute history rolls off.
- **Snapshot volume.** MA Stack Breakout alone writes 5,000–12,000 snapshot rows a day (every
  sticky stock, every 5 minutes, with its full card). Watch the database size; a slower
  cadence or storing only changed cards would cut it by an order of magnitude.
- The after-close labels run is remembered only in memory (a restart after 16:05 ET runs it
  again; harmless, it overwrites the same rows).
- `tools/smoke.mjs` (Journal) still calls the old SQLite API and crashes; most of
  `app/README.md` still describes the SQLite build.

---

# Lab review — 2026-11-13

Scope: the backtest engine (`core/lab/evaluate.mjs`, `backtest.mjs`, `report.mjs`) and the
Lab page in a real browser (`test/e2e/lab.e2e.mjs`: chart, strategy save, a daily backtest
over live Yahoo data, the register tab — all ran with no page, console or API errors).
Tests: `test/lab-engine.test.mjs`.

## Fixed

1. **Close fills could hit their target on the bar they entered.** With the `close` / `live`
   fill, the entry bar's own high and low were checked against the new stop and target —
   prices that happened before the position existed. The walk now starts on the next bar.
2. **Trailing indicator stops looked ahead.** The stop for a bar was moved using that bar's
   own (close-based) indicator value, then tested against its low. It now moves on the last
   closed bar's value.
3. **Stop and target in the same bar counted as a win.** Daily bars cannot say which came
   first; the target was assumed. Now the stop is assumed unless the bar opened beyond the
   target (`stop_first: false` restores the optimistic order on purpose). A gap through the
   target fills at the open.
4. **Account backtests sized trades on money not yet made.** Equity grew trade by trade in
   ENTRY order, so a trade's profit sized trades that entered before it closed, and every
   concurrent position could use the whole account. Sizing now uses equity realised by the
   entry time and the cash not already in open positions.
5. A close fill on the last bar is reported as an open position (it was dropped);
   Sharpe/Sortino annualise the calendar-daily series by 365 (was 252).

## Still open (Lab)

- **Saved backtests from before this change** keep their old numbers; re-run any you rely on.
- **Unit-% mode** compounds trades one after another as if one position at a time; with
  several symbols at once it overstates compounding. Use account mode for portfolio numbers.
- **Intraday backtest** needs the Polygon key (now server-only) and fetches about 5 stock-days
  a minute on the free tier; not exercised in the browser here.
- **qp-compute** (the Python indicator service) is not configured in this environment, so
  every run used the JS indicator library — documented as bar-for-bar equal, not re-verified.

---

# Sixth pass — the live record, 2026-12-23

Read from the hosted database (41 trading days) before touching code. The scheduler is
healthy: about 340 runs a day, 97% of stocks labelled (it was about 15%).

## Fixed

1. **The database was about to fill up**: 491 MB of the free plan's 500 MB, growing 8–11 MB a
   day. 84% of snapshot rows (298,153 of 356,810) were stocks carried over from earlier in the
   day, whose price path the outcome label already holds. Only stocks the scan returned now
   are stored, and one market row covers screeners that fire together.
2. **Results screen** (`core/scorecard.mjs`, `radar_pick_outcomes`): each screener judged on
   what happened after it found a stock: bought at the first bar after it was seen, sold at
   the close, after costs, against SPY. Buying is only in market hours and from 09:35 ET. Tested on daily averages, with a stricter bar because
   several screeners are tested at once. SPY is now stored with each day's labels.
3. **A night, weekend or holiday scan was recorded as today's find** although the scanner
   still showed the last session. It is now shown but not recorded (`core/calendar.mjs`).
4. **No feed had a time limit**, so one hung request could stall a scan or the labels job.
   The groups build had a timer that was never connected; two could also run at once.
5. **News flags matched wrong stocks**: ticker "A" matched any headline starting with "A",
   "First Solar" matched "First quarter", "Target" matched "price target".
6. **Journal: an open trade could not be closed.** The exit price is now editable.
7. **Journal import** saved unreadable rows as zeros, duplicated a file imported twice, broke
   on quoted numbers, and could stop half-way. A journal over 1,000 trades was cut short, and
   ids would have repeated past TD-9999.
8. Intraday backtest: failed Polygon requests did not count against the request limit.

9. **Why the database filled, and what stops it happening again.** Two causes: the repeated
   rows above (deleted with the owner's approval, 298,153 rows), and two years of daily bars
   stored inside every stock's daily analysis (87% of that table; no longer stored). Settings
   now shows how full the database is, and at 92% bulk snapshots pause so the app never goes
   read-only (`core/storage.mjs`; set `DB_LIMIT_MB` after a plan upgrade).

## Still open

- The bars already stored in `radar_snapshot_facts` (about 85 MB) can be stripped if space is
  needed.
- The old readable Polygon key row in `app_setting` (unused) still needs deleting.

## 2026-12-23: outside audit, first phase
Fixed: daily screener tests traded stocks before the screener found them; the 60-stock and
300-stock-day limits always took the first ones (now parts, `core/sample.mjs`); an imaginary
earlier trade could block a real one in the minute test, and open positions were sold at
after-hours prices; test errors were hidden; the server did not verify login tokens; provider
keys were stored where every user could read them; half days; failed captures were not noted
(`radar_capture_failure`).
Still open: delete the old readable `polygon_api_key` row in `app_setting` (the code no longer
uses it) and replace that key; trading costs by liquidity; out-of-sample and walk-forward tests;
automatic tests on GitHub; several server copies would run the schedule twice.

## 23 December 2026: Research

- The menu is Screener, Watchlist, Market, Research, Settings. Results and Registers became Research (Overview, Same day, Held longer, History), with one screener choice and one period. The database is under Settings.
- `core/research.mjs` judges each screener twice from the same buy: sold the same day, and held 1, 5, 10 or 20 sessions. Holds are judged on separate blocks of sessions, a stock that stays on the list is one signal, and the proof asked for is p < 0.002 because about 25 questions are asked at once. "Proven" also needs days from 24 December 2026, after these rules were fixed.
- `core/outcomes.mjs` works the outcomes out after the close into `radar_signal_outcome`. Screeners now carry a fingerprint of their rules; finds from older rules are not credited to new ones. Finds before 23 December 2026 have no fingerprint.
- `core/costs.mjs`: estimated cost per stock from price and dollars traded. Estimates, not quotes. The Lab uses it by default and reports the last 30% of the period apart (check period).
- `.github/workflows/test.yml` runs every test and builds every screen on each change.
- Not done: comparison with similar stocks the screener did not pick; sector comparison uses the closest sector fund for TradingView's sector names; market-condition splits.
- Still open: the old copy of the Polygon key in `app_setting` has not been deleted.

## 23 December 2026: build plan, phases 1 and 2 (Lab foundations)

- Any screener that has recorded finds can be tested in the Lab: built-in, your own, and the old desk's (`core/finds.mjs`). 5 and 15-minute tests use the 5-minute prices Radar already saves, so they need no Polygon key; 1-minute tests still do.
- `test/fixtures`: 76 strategies covering every builder option, with the trades the engine made from each. A redesign must not change them.
- `core/lab/validate.mjs`: each problem says which field it is in. `core/lab/eligibility.mjs`: how long a found stock may be bought, chosen for every daily test. `core/lab/run.mjs`: each run keeps a record of what was tested (screener rules, strategy version, period, prices, entry assumption, costs).
- Old versions of a strategy can be listed, compared and opened. Deleting a strategy asks first.
- "Fill" is now "Backtest entry assumption". `live` is hidden; it always did the same as the signal candle close, and old strategies with it still work.

## 23 December 2026: build plan, phases 3 to 7

- One menu everywhere (`ui-shared/mainnav.js`): Radar, Lab, Playbooks, Journal. Left on a computer, bottom of the screen on a phone. Each tool's own pages are tabs at the top. `--navw` and `--navh` tell the tools how much room it takes.
- Lab rewritten in `ui-lab/src`: Workshop (nested groups and every option the server offers), a step-by-step test, results in plain words with each trade on its chart, compare up to several runs.
- Playbook (`core/lab/playbook.mjs`, table `lab_playbook`): one screener + one strategy version + the tests behind it. "Proven" is refused until the checklist you set passes.
- Radar's stock page shows the Playbooks that fit, condition by condition, on the last finished candle. Plan prices appear only on a new signal and are never written as a fill.
- Journal: trades keep their Playbook, plan, entry and exit times and exit reason. A target you did not give is left empty; before, one was invented at twice the risk.
- `test/e2e/flow.e2e.mjs` drives the whole path. Not checked: 1-minute tests with real prices, and screens signed in as the owner.
- Not built on purpose: broker orders, automatic trading, an optimiser.
