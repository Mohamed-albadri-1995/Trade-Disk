# Screener Evaluation: phase 1 results

Protection tests and the calculation engine. No screen, no live data and no database change. No live screener has been evaluated yet.

*This is the record of phase 1 (revision 6). Phase 2 changed what Promising needs: a side must also win the space around the entry, and the test trade with a stop and a target no longer decides. See "Number 4" in [PHASE-2-PRICES.md](PHASE-2-PRICES.md).*

## 1. In short

**Revision 6, after the owner's fifth review. Draft: nothing here is frozen or validated on the market.**

- All 242 tests pass: the 182 from before, unchanged, and 60 new ones. All five screens build.
- The corrections of the fifth review are done (section 3). Everything from the earlier reviews still holds.
- The engine is separate, in `app/core/evaluation/`. No page, route or nightly job uses it.
- **No live screener has been evaluated, and no answer can be Good while the method is a draft.** "Good" is this engine's word for proven.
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

## 3. What the reviews changed

**Fifth review**

| Weakness you found | Now |
|---|---|
| The word "validated" was enough to freeze the method | Freezing needs the recorded prices. U is recalculated from them every time, with the numbers being frozen. A status word is ignored |
| `evaluate()` accepted a method made by the caller | It accepts only finds. The method comes from one file in the repository, `release.mjs`, which is empty today. If a release does not match its seal, the engine stops with an error |
| The direction list and the screener definitions could be changed while running | Both are locked, with everything inside them. So are the method and the plan |

I found and closed two more openings of the same kind:

- The caller also gave "today's date", so the final look could be faked early. The engine now reads the clock itself.
- A screener of your own could be described differently at the moment of asking. Its description is now part of the frozen plan.

**What the price evidence must show.** These are preliminary engineering limits. **The owner has not approved them**, and they are not market validation:

| Check | Limit |
|---|---|
| Entry minutes | 09:35 and at least one later minute. Each price carries its own time, within 5 minutes. A 09:30 opening price is refused |
| Stocks | At least 100, from a market list dated before the moves, with prices for at least 90% of that list. So survivors alone are refused |
| Moves | At least 500 for each holding time and entry minute, never overlapping |
| Fit of U | Between 10% and 25% of moves beyond 1.5 U, and at most 10% without a U |

I chose the 10% to 25% range after seeing the exploratory 17% to 19%, so it is not an independent test. It only catches a ruler that is clearly wrong. The limits must be decided before the real 09:35 prices are looked at.

The prices in the tests are made up. They prove that the check works, not that U is right on the real market. The real release file is empty, so the engine stays a draft and cannot say Good.

**What the engine cannot know**

- Whether recorded prices are true, or whether a freezing date is honest. Both are in the repository, so they can be reviewed in a pull request.
- It protects against wrong use, not against someone who edits the code itself.
- Intraday has no calibration yet, so Intraday cannot be frozen.

**Fourth review**

| Weakness you found | Now |
|---|---|
| One screener judged by hand could get Good, by claiming how many questions were asked | Only the full report, `evaluate()`, can say Good. It checks the plan and counts the questions itself, and accepts no number from outside. The hand tool, `decide()`, can never say Good, whatever it is given |
| Up to 10% of short trades could be missing, and escape the borrowing check | **Every** find must have a result, a short trade and proven borrowing. One missing among 1,600 blocks a Good short, and the report counts why |

The short rule is strict on purpose: a halted stock, or one that could not be borrowed, is just the one that matters. It means a Good short will be rare. For longs, up to 10% missing results are still allowed, and the report counts them.

**Third review**

| Weakness you found | Now |
|---|---|
| A report with only some screeners got an easier correction | The full list of questions is a fixed plan. It must hold all five built-in screeners, every holding time and both directions: 40 questions for Swing. A report that leaves one out is refused, and so is one with an unplanned extra. A screener without finds goes in empty and still counts |
| Missing features on the unseen days could hide behind the days before | Every main feature must be measured and different on the unseen days alone too, or there is no Good |
| A list dated on a Sunday counted as one session old | The list must be dated on a trading day, and that day must be the session just before |

I found and closed four related holes:

- Missing price, volume, volatility or sector facts, and missing trades, could hide in the unseen days in the same way.
- The plan itself cannot be cut down. It is frozen together with the method, with the rule version of each screener.
- A find made by other rules than its group says is refused.
- Swing and Intraday are now corrected separately, so running one with or without the other changes nothing.

One limit: while the method is a draft, the engine cannot know that an *older rule version* of a screener was left out. That can only affect a preliminary answer. Once frozen, only the planned version is accepted.

**Second review**

| You asked | Now |
|---|---|
| Same market list for a find and its controls | One dated list per comparison. The find's own facts are read from it too, so they cannot come from another day. The comparison checks this again and refuses a mix |
| Stale controls | The list must be from the session just before, and its age is shown in the report. An older list gives no controls. A single stock with another date in it is left out and counted |
| Diagnostics on the matched finds only | Balance, reuse and feature difference use only finds with at least 3 valid controls that have a result: the same finds as the performance comparison. A test checks the numbers are equal. Finds with fewer are still counted |
| Proven borrowing | Section 5 |
| Defining features | Section 4 |
| Final cutoff | The last day that counts is fixed when the method is frozen. Finds after it are never used. No Good before the longest hold after that day has ended. Changing the cutoff, or any other number, breaks a seal and blocks Good |
| Still a draft | Yes. Today's method cannot even be frozen, because U is not validated |

The seal shows that a number was changed. It cannot stop someone with access to the code from freezing again, but that would be visible in the project history.

## 4. Controls, and what each screener tests

- **Similar** means: same known sector, and close in price, dollars traded, volatility and company size, all from the list of the session before.
- **Fewer than 3 similar stocks:** the find counts as unmatched. It is never filled up with poor ones.
- **Groups that are not alike** (more than 0.25 standard deviations apart) block the answer.
- **Matching on what a screener tests is refused.** The report checks that finds and controls still differ in it.

| Screener | Main idea: every part must differ, or there is no answer | Supporting: reported only |
|---|---|---|
| Trend Leaders | Uptrend on the day, week and month; volume today against normal | Uptrend in the last minutes; volume in the last 5 minutes |
| Pre-Market Movers | Shares traded before the open | Volume against normal |
| Volume Surges | Volume today against normal | None |
| MA Stack Breakout | Price at its 1-month high; 1-minute averages in rising order | None |
| Growth Pullback | Earnings up 25% or more; below the 20-day average but above the 50-day | Gain over 6 months |

- If a supporting part does not differ, the report says the result cannot be credited to it.
- Price, normal volume and company size limits only decide who may take part. They are not the idea.
- A test checks that every rule of every built-in screener is in this list, so changing a screener forces the list to be updated.
- **The result is for the whole screener.** It does not prove that each rule helps. That would need a separate test per rule.

## 5. Shorts: borrowing proven by records

Each record holds the stock, the day, the time it was looked up, the shares available, the yearly fee and the source. A short trade is verified only if:

- there is a record of **that stock**, made **that day**, **before the entry**, with enough shares for a $10,000 position;
- there is a record for **every later day it was held**, for the fee. The highest fee of the day is charged.

A flag that says "verified" is ignored. The final answer checks the records again by itself, and **one unproven find is enough to block Good**. Leaving out the difficult ones does not help: a missing trade or result counts as unproven.

**We have no source for these records today.** Until we do, every short stays a price-only simulation. The later days need a record, but not a number of free shares, because the shares are already borrowed by then. The risk that a lender calls them back is not modelled.

## 6. Can luck look like an advantage?

I built made-up markets where the screeners know nothing, and ran the complete process: 5 screeners × 4 holding times × 2 directions = 40 questions per report. They include wild and quiet periods, sector moves, stocks found again and again, overlapping holds and shared controls. In the harder one, each screener's finds also move together.

**260 reports, 10,400 questions, true advantage zero.** Repeated on revision 6 (code of commit `bbdcd78`) with the same result. False alarms per question at the usual 95% level, which allows 5%:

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
- Every planned screener and holding time must be included, and unanswered questions still count as asked.
- An answer also needs at least 10 separate time stretches, find stocks and control stocks after uneven use is discounted.

**What it can see.** With about 800 finds over 110 sessions, 5-session holds, harder market:

| True advantage over controls | Seen (preliminary) |
|---:|---:|
| 3.9 points | 1.5% |
| 8.5 points | 43.5% |
| 17.3 points | 99% |

So a small real advantage will often stay "not enough proof yet". That is the price of not being fooled. Since draft 7 the direction must be proven too, so a middle-sized advantage is seen later: the newer numbers are in [PHASE-2-PRICES.md](PHASE-2-PRICES.md).

**Reading the report every day until something turns up** is another way to be fooled. Since revision 3 the engine enforces one final look for Good. A preliminary answer can still be seen early, so it must never be read as proof.

**Other checks**
- Separate Python code recalculated 320 statistics from their definitions. All match.
- I broke revision 6 in 123 ways. The tests caught all of them, and the unbroken copy passed.

## 7. Does U behave? EXPLORATORY ONLY

**These numbers use each day's opening price, not 09:35. They must not be used to freeze or validate U or the 1 / 1.5 / 2 U levels.** 40 stocks chosen by hand that all still exist, 2 years:

| Held | Moves | 1.5 U or more | Up | Down | 2 U or more |
|---|---:|---:|---:|---:|---:|
| 1 session | 8,778 | 18.8% | 9% | 9.8% | 9.3% |
| 5 sessions | 1,738 | 18.1% | 9.3% | 8.7% | 8.3% |
| 10 sessions | 858 | 16.6% | 7.8% | 8.7% | 8.7% |
| 20 sessions | 418 | 19.1% | 7.4% | 11.7% | 10.5% |

- Real stocks make big moves more often than a bell curve (13.4% and 4.6%), so U must never be read as a probability.
- The rate differs a lot between stocks, which is why controls are needed.
- To do: repeat this from the right minute, on a list that includes stocks that have disappeared, once phase 2 has the prices. Until then the method cannot be frozen.

## 8. The engine

| File | What it does |
|---|---|
| `method.mjs` | Every number of the method, its version and its draft status |
| `time.mjs` | Entry, never before 09:35; repeated finds become one; unknown rules labelled; accounts never mixed |
| `movement.mjs` | U, percentiles, where the price ended, how far it went |
| `trade.mjs` | What a find gave when held to the end, after stated costs. The reference trade (target 1.5 U, stop 1 U) is described and decides nothing since draft 6 |
| `controls.mjs` | Similar stocks from one dated market list, and the matching report |
| `tests.mjs` | What each built-in screener tests, rule by rule |
| `borrow.mjs` | Whether a short could really have been borrowed |
| `plan.mjs` | The complete list of questions every report must contain |
| `calibration.mjs` | Measures U on recorded prices from the real entry minute |
| `freeze.mjs` | Freezing the method with its plan, evidence and final cutoff |
| `release.mjs`, `trusted.mjs` | The one frozen method, empty today, and its full check |
| `fixed.mjs` | Locks the definitions |
| `stats.mjs` | Ranges that account for repeats, overlap and many questions |
| `report.mjs` | The three separate tables |
| `verdict.mjs` | The answer for each direction, holding time and track |

## 9. The correction: Swing needs minute prices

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

## 10. Settings

**Confirmed by the owner:** main answer at 5 sessions for Swing and 60 minutes for Intraday; at least 5 points over matched controls.

**Mine, still draft:**

| Choice | Value |
|---|---|
| Separate periods, besides 100 / 30 / 30 | 10. A 5-session hold needs about 60 market days, and as many again between the freeze and the final cutoff |
| "Similar stock" | Same known sector, price within 1.6×, dollars traded within 2.5×, volatility within 1.4×, company size within 4× when known |
| Controls per find | 3 to 5 |
| Oldest market list allowed | 1 session |
| Position size for the borrow check | $10,000 |
| Found in the last minute of the day | 09:35 next session |

A screener you build yourself needs one extra line saying what it tests, and must be added to the plan before the method is frozen.

## 11. What merging would do

Merging to `main` makes Railway publish automatically. The only running code that changes is the market calendar, which gains the 2024 and 2025 holidays. Nobody will see a difference.

**To undo:** revert the pull request. There is no data to put back.

## 12. Condition for phase 2

`evaluate()` trusts the finds it is given: their results, controls and trades. When it is connected, the server must build these itself from recorded data. Finds, results, controls, trades or borrow records sent by a browser or any other client must never be accepted. This needs its own tests in phase 2.

## 13. Files

- **New:** `app/core/evaluation/*`, `app/tools/backup.mjs`, `app/tools/evaluation-calibration.mjs`, `app/tools/evaluation-null-check.mjs`, `app/test/database.test.mjs`, `app/test/evaluation.test.mjs`, `app/test/evaluation-null.test.mjs`, `app/test/evaluation-null.mjs`, `app/test/evaluation-evidence.test.mjs`, `app/test/evaluation-release.mjs`, `app/test/postgres.mjs`, `app/test/fixtures/live-shape.json` (structure only, no data), `app/db/supabase/radar-history.sql`, `docs/screener-evaluation/*`
- **Changed:** `app/core/calendar.mjs` (past holidays), `app/db/supabase/schema.sql` (the lost line)
- **Removed:** nothing
