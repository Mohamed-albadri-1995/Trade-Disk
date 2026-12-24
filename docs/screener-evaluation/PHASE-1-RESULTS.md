# Screener Evaluation: phase 1 results

Protection tests and the calculation engine. No screen, no live data and no database change. No live screener has been evaluated yet.

## 1. In short

**Revision 2, after the owner's review. Draft: nothing here is frozen or validated on the market.**

- All 223 tests pass: the 182 from before, unchanged, and 41 new ones.
- All seven review points are done (section 3).
- The engine is separate, in `app/core/evaluation/`. No page, route or nightly job uses it.
- **No live screener has been evaluated, and no answer can be Good while the method is a draft.**
- The live database has not been touched and has no tested backup yet. That must happen before phase 2 saves anything.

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

## 3. Your seven points

| # | You asked | Now |
|---|---|---|
| 1 | No entry before 09:35 | A find before the open or from 09:30 to 09:34 enters at 09:35. From 09:35 on, it enters at the next minute. The stock's past and its controls must use the find's own minute, or the engine refuses |
| 2 | Label the U check as exploratory | Labelled in the method, the tool and section 6. The method cannot give Good until U is marked validated |
| 3 | Stronger controls | Section 4 |
| 4 | Stronger statistics | Section 5 |
| 5 | No Good short without borrowing | A short needs verified shares and a yearly fee on every trade, or it stays preliminary at best, labelled "price-only". Both directions need a stated cost and its source, or the engine refuses |
| 6 | Closing moves apart from the path | Three separate tables: where the price ended, how far it went up and down, and which level was touched first |
| 7 | Keep it a draft | Status `draft`, no freeze date. A test checks this |

## 4. Controls

- **Unknown sector:** a control without a known sector is left out and counted. If the find's own sector is unknown, it has no controls.
- **Fewer than 3 similar stocks:** the find counts as unmatched. It is never filled up with poor ones.
- **Unknown company size:** the control is allowed, marked, and used last.
- **What the report shows:** how many controls each find has (0 to 5), why others were left out, how alike the groups are in price, dollars traded, volatility and size, and how often one stock is reused.
- **Groups that are not alike** (more than 0.25 standard deviations apart) block the answer.
- **The feature under test is protected.** Every screener must say what it tests, and matching on that is refused. All matching facts, the find's own included, must be from before that day, so today's volume surge cannot be matched away. The report then checks that finds and controls still differ in it. If not, there is no answer.

| Screener | Tests | Never matched on |
|---|---|---|
| Trend Leaders, Volume Surges | Today's volume against normal | Today's volume |
| Pre-Market Movers | Trading before the open | Pre-market volume |
| MA Stack Breakout | Breaking the 1-month high | Distance from that high |
| Growth Pullback | Company growth | Earnings growth |

## 5. Can luck look like an advantage?

I built made-up markets where the screeners know nothing, and ran the complete process: 5 screeners × 4 holding times × 2 directions = 40 questions per report. They include wild and quiet periods, sector moves, stocks found again and again, overlapping holds and shared controls. In the harder one, each screener's finds also move together.

**260 reports, 10,400 questions, true advantage zero.** False alarms per question at the usual 95% level, which allows 5%:

| Held | Easier market | Harder market | Harder, if overlap is forgotten | Harder, if every pair counts as proof |
|---|---:|---:|---:|---:|
| 1 session | 2.1% | 3.1% | 6.6% | 42.8% |
| 5 sessions | 1.9% | 3.5% | 14.1% | 57.2% |
| 10 sessions | 0.5% | 3.3% | 19.6% | 67.1% |
| 20 sessions | 0.2% | 3.9% | 26.3% | 70.2% |

| Whole report of 40 questions | Easier | Harder |
|---|---:|---:|
| At least one alarm, before correcting for many questions | 32.3% | 63.1% |
| At least one alarm, after correcting | 0% | 2.3% |
| An advantage or disadvantage claimed (preliminary) | 0% | 1.5% |

- Good is not in this table, because a draft can never say it. With a pretend frozen method, another 120 markets without an advantage gave no Good.
- **My first version was wrong the other way:** 0 alarms in 4,000 questions. Its ranges were far too wide, so it would have missed real advantages. I replaced the formula. The claimed error is now 1.02 to 1.22 times the real one, so it is still slightly cautious.
- A stock counts once, whether it was a find or a control, however often it appears. Five controls of one find are one vote.
- Every holding time must be included, and unanswered questions still count as asked.
- An answer also needs at least 10 separate time stretches, find stocks and control stocks after uneven use is discounted.

**What it can see.** With about 800 finds over 110 sessions, 5-session holds, harder market:

| True advantage over controls | Seen (preliminary) |
|---:|---:|
| 3.9 points | 1.5% |
| 8.5 points | 43.5% |
| 17.3 points | 99% |

So a small real advantage will often stay "not enough proof yet". That is the price of not being fooled.

**Not covered:** reading the report every day until something turns up. That needs a final-look date fixed in advance, when the method is frozen. The engine does not enforce this yet.

**Other checks**
- Separate Python code recalculated 128 statistics from their definitions. All match.
- I broke the engine in 43 ways. The tests caught all of them.

## 6. Does U behave? EXPLORATORY ONLY

**These numbers use each day's opening price, not 09:35. They must not be used to freeze or validate U or the 1 / 1.5 / 2 U levels.** 40 stocks chosen by hand that all still exist, 2 years:

| Held | Moves | 1.5 U or more | Up | Down | 2 U or more |
|---|---:|---:|---:|---:|---:|
| 1 session | 8,778 | 18.8% | 9% | 9.8% | 9.3% |
| 5 sessions | 1,738 | 18.1% | 9.3% | 8.7% | 8.3% |
| 10 sessions | 858 | 16.6% | 7.8% | 8.7% | 8.7% |
| 20 sessions | 418 | 19.1% | 7.4% | 11.7% | 10.5% |

- Real stocks make big moves more often than a bell curve (13.4% and 4.6%), so U must never be read as a probability.
- The rate differs a lot between stocks, which is why controls are needed.
- To do: repeat this from the right minute, on a list that includes stocks that have disappeared, once phase 2 has the prices.

## 7. The engine

| File | What it does |
|---|---|
| `method.mjs` | Every number of the method, its version and its draft status |
| `time.mjs` | Entry, never before 09:35; repeated finds become one; unknown rules labelled; accounts never mixed |
| `movement.mjs` | U, percentiles, where the price ended, how far it went |
| `trade.mjs` | Reference trade: target 1.5 U, stop 1 U, after stated costs |
| `controls.mjs` | Similar stocks, what each screener tests, and the matching report |
| `stats.mjs` | Ranges that account for repeats, overlap and many questions |
| `report.mjs` | The three separate tables |
| `verdict.mjs` | The answer for each direction, holding time and track |

## 8. The correction: Swing needs minute prices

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

## 9. Settings

**Confirmed by the owner:** main answer at 5 sessions for Swing and 60 minutes for Intraday; at least 5 points over matched controls.

**Mine, still draft:**

| Choice | Value |
|---|---|
| Separate periods, besides 100 / 30 / 30 | 10. A 5-session hold needs about 60 market days, and as many again after the freeze |
| "Similar stock" | Same known sector, price within 1.6×, dollars traded within 2.5×, volatility within 1.4×, company size within 4× when known |
| Controls per find | 3 to 5 |
| Found in the last minute of the day | 09:35 next session |

A screener you build yourself will need one extra line saying what it tests before it can be evaluated.

## 10. What merging would do

Merging to `main` makes Railway publish automatically. The only running code that changes is the market calendar, which gains the 2024 and 2025 holidays. Nobody will see a difference.

**To undo:** revert the pull request. There is no data to put back.

## 11. Files

- **New:** `app/core/evaluation/*`, `app/tools/backup.mjs`, `app/tools/evaluation-calibration.mjs`, `app/tools/evaluation-null-check.mjs`, `app/test/database.test.mjs`, `app/test/evaluation.test.mjs`, `app/test/evaluation-null.test.mjs`, `app/test/evaluation-null.mjs`, `app/test/postgres.mjs`, `app/test/fixtures/live-shape.json` (structure only, no data), `app/db/supabase/radar-history.sql`, `docs/screener-evaluation/*`
- **Changed:** `app/core/calendar.mjs` (past holidays), `app/db/supabase/schema.sql` (the lost line)
- **Removed:** nothing
