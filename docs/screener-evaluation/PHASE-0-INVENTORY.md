# Screener Evaluation: Phase 0 inventory and baseline

23 December 2026. Approved by the owner as the baseline, with corrections (section 11). Taken from `main` at e8ba86c and read-only counts from the live database.
Nothing was replaced, deleted or migrated.

## 1. In short

- The product is healthy: 182 of 182 tests pass and all five screens build.
- About half of what the spec needs already exists and can be reused.
- Two things are missing, and both are data, not code:
  1. **Older intraday prices.** The free source keeps 60 sessions of 5-minute prices and 8 days of 1-minute prices. The spec wants 120 sessions *before* each find.
  2. **Stocks the screeners did not pick.** Radar never recorded them, so there is no control group yet.
- Swing can be built on data we can already get. Intraday needs a paid or slower source first. **Corrected in phase 1: Swing also needs older minute prices, because the entry is at 09:35 or at the minute of the find. See PHASE-1-RESULTS.md.**
- No screener can get a "Good candidates" verdict yet. That needs new days nobody has looked at: mid-February 2027 at the earliest.

## 2. The finds we have (main account)

| Screener | Finds | Days | Stocks | Before the open | Meets the 100 finds / 30 days / 30 stocks gate |
|---|---:|---:|---:|---:|---|
| MA Stack Breakout | 5,134 | 42 | 1,913 | 152 | Yes |
| Growth Pullback | 576 | 42 | 96 | 282 | Yes |
| Pre-Market Movers | 306 | 42 | 226 | 76 | Yes |
| Volume Surges | 265 | 42 | 154 | 144 | Yes |
| Trend Leaders | 59 | 29 | 56 | 49 | No |

Period: 26 October to 23 December 2026. The older desk's record (`radar_history`) adds 3,350 finds over 80 days, under screeners that mostly no longer run.

What to know about these finds:

- `radar_register` already holds one row per stock, screener and day, with the first time seen. That is the event the spec asks for.
- **The time is when a scheduled scan saw the stock,** not the moment it began to qualify.
- **Only 13 finds carry a rules version.** It was added on 23 December. For older finds we cannot prove which rules were running, and the report must say so.
- Passing the gate allows a *preliminary* report only. For 10 and 20-day holds, 42 days contain only about 4 and 2 separate periods.
- A second account has 9 finds. They must never be mixed in.

## 3. Price data

| Need | What we have | Enough? |
|---|---|---|
| Daily, 252+ sessions before a find | Yahoo, 500 sessions (tested on 2 stocks) | Yes, checked per stock |
| 1-minute, 120 sessions before a find | Yahoo, last 8 days (tested) | **No** |
| 5-minute, 120 sessions before a find | Yahoo, last 60 sessions (tested; longer is refused) | **No** |
| After a find, intraday | 5-minute bars saved by Radar for 6,113 stock-days | Yes at 5 minutes, not at 1 minute |
| Before a find, intraday, from Polygon | Connected, but one stock and one day per request. The code notes about 5 requests a minute and 2 years on the free plan | Possible. Your plan's limits are **not verified** |

**Space.** The database uses 225 MB of 500 MB and stops collecting at 460 MB. The full intraday history of about 2,100 stocks would take roughly 650 MB at 5 minutes or 3 GB at 1 minute (estimated from saved bars). It cannot go in the database. The past returns behind each U can: about 15 MB, and U can still be recalculated from them.

**Time.** At 5 requests a minute, 1-minute history for the found stocks is roughly a day of downloading, and several days with controls. This is an estimate, not measured.

## 4. Reuse, extend, new

| Part | Label | Evidence |
|---|---|---|
| Finds: `core/register.mjs`, `radar_register`, `core/finds.mjs` | KEEP | First-seen time, one row per day, own-account tests |
| Rules version: `rulesOf` | KEEP | Kept from the first find; tested |
| Market calendar: `core/calendar.mjs` | EXTEND | Holidays and half days for 2026 and 2027 only; history before 2026 needs earlier years |
| Prices: `providers/yahoo.mjs` | KEEP | Daily history is long enough |
| Prices: `providers/polygon.mjs` | EXTEND | Needs many days per request, and a daily list of the whole market |
| Missing daily bars: `wholeDaily` in `core/outcomes.mjs` | KEEP | Rebuilds sessions Yahoo skips |
| Split handling | EXTEND | Works inside `core/research.mjs`; move to a shared function |
| Costs: `core/costs.mjs` | KEEP | Estimates by price and dollars traded; no real spreads, no borrow fees |
| Stock chart and one-stock page | KEEP | Reuse for looking at a single find |
| Nightly job: `core/scheduler.mjs` | EXTEND | Add one step; must not slow Radar |
| U, percentiles, moves measured in U | NEW | Today's ruler is ATR, a different thing |
| Control group | NEW | Nothing records stocks that were not picked |
| Reference trade, long and short | NEW | The Lab tests your own strategies and stays separate |
| Uncertainty by day and stock, false-discovery control | NEW | Today: averages per day, or per block of days |
| Verdicts for long, short, both | NEW | Today: buy side only |
| `core/research.mjs`, `core/scorecard.mjs`, Research page | KEEP now, REPLACE later | Same question, simpler method. Stays until the new report has proved itself |
| Lab, strategies, Playbooks, Journal | KEEP | Not touched |

## 5. Candidates for retirement (nothing removed)

| Part | Why it is a candidate | Still blocking |
|---|---|---|
| `radar_stock` table | 0 rows | Radar's first load still reads it |
| `core/ingest.mjs` | Only `npm run refresh` uses it | Confirm nobody runs it by hand |
| Current Research page | The new module covers the same question | Parity, a period side by side, your approval |

## 6. Protection we have before changing anything

| Plan requires | Status |
|---|---|
| Find keeps its time and screener | Tested |
| Every builder option trades exactly as before | Tested: 76 recorded strategies |
| Fill, stop, target, partial exit, versions | Tested |
| Daily and intraday tests give fixed results | Tested on fixed prices |
| Journal create, close, reopen, import | Tested |
| Lab on desktop and phone, and test → Playbook → Radar → Journal | Checked in a browser on 23 December, just before this version was merged |
| Accounts cannot see each other's records | Every user table has an owner rule in the live database. App-level tests exist. **Gap:** no automatic test against the real database rules |
| Clock changes (summer and winter time) | **Gap:** needs its own tests |
| Backup before database changes | **Gap:** I have not found or tested a backup |

## 7. Where the two documents disagree

| Topic | Research spec | Build plan | Proposed |
|---|---|---|---|
| Reference stop | 1.0 U | 0.75 U "may be" used | 1.0 U, with the spec's fixed sensitivity table |
| U formula | 1.4826 × MAD around the median of signed returns | Do not freeze before testing | Use the spec's formula, test it first on made-up and real returns |
| Entry after a find before the open | First 1-minute bar, 09:30 | First eligible price | See decision 2 |

## 8. The unseen-days rule

The spec holds back the last 30% of days. Here that is about 13 days, and their results have already been shown in Research, so they are not unseen. Proposal: treat all days so far as development, freeze the method, then count only days after that. Thirty new sessions from 24 December ends on 8 February 2027, and later if the freeze is later. The 20-day results need another month.

## 9. Decisions needed

1. **Intraday prices.** Start with Swing, and settle the Polygon plan and where to keep the files before Intraday. *Recommended.* Or build Intraday now at 5 minutes with a shorter history, marked "Insufficient baseline history".
2. **First entry time.** You asked earlier for no buying before 09:35. The spec says 09:30. *Recommended: keep 09:35* and compare with past moves that also start at 09:35.
3. **Smallest improvement that counts.** It must be fixed before the unseen days. *Recommended: 5 percentage points more strong moves than similar stocks.*
4. **Publishing.** The plan says nothing goes live without separate permission. *Recommended: I open one pull request per phase, and you say yes before each merge.*

## 10. Next, once this is reviewed

1. Missing protection tests (clock changes, account rules) and a tested backup.
2. Calculations only, no screen: U, percentiles, moves, reference trade, uncertainty; tested on made-up data with and without a real advantage.
3. Swing data and controls, in new tables, running quietly beside today's Research.
4. Intraday, when its prices are settled.
5. The report, hidden behind a switch until you approve it.

## 11. Owner's decisions, 23 December 2026

1. Swing first; Intraday stays a separate track with its full history requirement. No data is bought before needs and costs are confirmed. The Polygon plan is free.
2. Found before the open or before 09:35: 09:35 (tightened 24 December 2026). Found later in the market: the next one-minute bar. The same for the stock's past and for the controls.
3. At least 5 percentage points over matched controls, and never enough alone. The 100 / 30 / 30 gate allows a preliminary report only.
4. Controls come from a list as it was that day. Unknown rules stay labelled unknown. Accounts are never mixed.
5. Backup and restore are proven before any database change.
6. One phase per pull request. No merge, activation, destructive change or retirement without the owner's yes.
