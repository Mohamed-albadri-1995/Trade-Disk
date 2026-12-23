# Screener Evaluation: phase 1 results

Protection tests and the calculation engine. No screen, no live data and no database change. No live screener has been evaluated yet.

## 1. In short

- All tests pass: 182 from before, unchanged, and 30 new ones.
- The engine is separate, in `app/core/evaluation/`. No page, route or nightly job uses it.
- **Swing needs older minute prices too.** I was wrong in the inventory to say daily prices were enough.
- **Backup and restore work on a test database, but the live database has not been backed up.** That must happen before phase 2 saves anything.

## 2. Protection

| Test | Result |
|---|---|
| Repo files rebuild the live structure: 29 tables, 60 constraints, 35 access rules, word for word | Pass |
| Two accounts, 22 private tables: no reading, adding, changing, taking over or deleting the other's rows | Pass |
| Signed out sees nothing. A member cannot change shared settings or their own role, or read secrets | Pass |
| Backup → restore into an empty database: every record identical. Damaged files are refused; nothing is overwritten | Pass on test data |
| Clock changes: entry, scheduler, Radar's session check, Research clock | Pass |

These run on a real Postgres: version 16 here and 18 on GitHub. The live one is version 17.

Found on the way:

- `schema.sql` could not run: I lost one line of it in the previous pull request. Fixed. The live database was not affected.
- Three live tables had no file in the repo. Now recorded in `radar-history.sql`.
- Signed-in and signed-out roles still hold Postgres's "truncate" (empty a table) right on most tables. The API the app uses has no such command, so I rate it low risk. Removing it is a database change, so it waits for your yes.

## 3. The engine

| File | What it does |
|---|---|
| `method.mjs` | Every number of the method, with a version. Marked draft until you freeze it |
| `time.mjs` | First possible entry; repeated finds become one; unknown rules labelled; accounts never mixed |
| `movement.mjs` | U, the stock's own percentiles, and moves for long and short |
| `trade.mjs` | Reference trade: target 1.5 U, stop 1 U, after costs, gaps and unknown order included |
| `controls.mjs` | Similar stocks the screener did not pick, from a list dated before that day |
| `stats.mjs` | Ranges that account for repeated days and stocks, and for asking many questions |
| `verdict.mjs` | The answer for each direction, holding time and track |

## 4. Was it checked properly?

- **Recalculated in separate Python code:** 96 values on AAPL, FLYW, PLUG and KO. None differ.
- **Deliberate mistakes:** I broke the engine in 18 ways, such as looking ahead or ignoring your 5-point rule. The tests now catch all 18. At first two slipped through, so I added tests for every condition of a Good verdict.
- **Made-up markets with no advantage:** 120 tries, never called Good, and an advantage was claimed in at most 5%. With a large real advantage, it was found at least 19 times in 20. Smaller ones will take more data.

## 5. Does U behave?

Tested on 40 stocks and 2 years of daily prices, always using only the past:

| Held | Moves | 1.5 U or more | Up | Down | 2 U or more |
|---|---:|---:|---:|---:|---:|
| 1 session | 8,760 | 18.8% | 9.1% | 9.8% | 9.3% |
| 5 sessions | 1,720 | 17.9% | 9.1% | 8.8% | 8.3% |
| 10 sessions | 840 | 16.7% | 7.9% | 8.8% | 8.9% |
| 20 sessions | 400 | 19.5% | 7.8% | 11.8% | 10.8% |

- A normal bell curve would give 13.4% and 4.6%. Real stocks make big moves more often, so U must never be read as a probability.
- About 9 in 100 *ordinary* moves already count as strong up. This is why the control group matters.
- The rate differs a lot between stocks (9% to 30% for 1 session).
- The formula you warned about, MAD of absolute returns, came out smaller and is not used.
- A stock that hardly trades gets no U, never a zero.
- These 40 stocks were chosen by hand and all still exist today. This checks the ruler, not a trading edge.

## 6. The correction: Swing needs minute prices

Your rule says the past must be measured from the same minute as the find. Daily prices only know the open and the close. I measured what happens if we cheat, on 40 stocks over the last 60 sessions:

| Shortcut | Stocks where U is wrong by more than 10% |
|---|---:|
| The day's open instead of 09:35 | 14 of 40 |
| The day's open instead of 12:00 | 24 of 40 |
| The day's close instead of 12:00 | 23 of 40 |

So the shortcut is not good enough, and the engine does not offer it.

**Free Polygon should be able to supply this, slowly.** Nothing below has been tried with your key:

| Need | Requests | Time at 5 a minute |
|---|---:|---:|
| Minute prices, about 2,100 found stocks | up to 12,800 | up to 2 days |
| Whole market, one list per day, for controls | about 300 | 1 hour |
| Minute prices for control stocks | not known until they are matched | probably several more days |

It runs once, then only new days are added. No purchase is needed to start.

## 7. Choices I made that need your approval

| Choice | Value |
|---|---|
| Main holding time for the Swing answer | 5 sessions (1, 10 and 20 are shown too) |
| Main time for the Intraday answer | 60 minutes |
| Separate periods needed, besides 100 / 30 / 30 | 10. A 5-session hold needs about 50 market days |
| "Similar stock" | Same sector, price within 1.6×, dollars traded within 2.5×, volatility within 1.4×, company size within 4× when known |
| Found in the last minute of the day | 09:35 next session |

One result of your entry rule: a stock found at 09:31 is entered at 09:32, earlier than one found before the open. Only 4 of today's finds fall between 09:30 and 09:35.

## 8. What merging does

Merging to `main` makes Railway publish automatically. For this pull request the only running code that changes is the market calendar, which gains the 2024 and 2025 holidays. Nobody will see a difference.

**To undo:** revert the pull request. There is no data to put back.

## 9. Files

- **New:** `app/core/evaluation/*`, `app/tools/backup.mjs`, `app/tools/evaluation-calibration.mjs`, `app/test/database.test.mjs`, `app/test/evaluation.test.mjs`, `app/test/postgres.mjs`, `app/test/fixtures/live-shape.json` (structure only, no data), `app/db/supabase/radar-history.sql`, `docs/screener-evaluation/*`
- **Changed:** `app/core/calendar.mjs` (past holidays), `app/db/supabase/schema.sql` (the lost line)
- **Removed:** nothing
