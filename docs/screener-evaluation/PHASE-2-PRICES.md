# Phase 2: price collector and first early report

Written on 24 December 2026, before any result was calculated. Development and private research only.

## Boundaries

- The live app uses nothing of this until its server is told the address of the private service (see *The Evaluation tab*). No result and no price is ever written to its database.
- Prices are licensed for individual use. They are kept in a private folder outside every git checkout (the code refuses anything else) and are never committed.
- The Polygon key is read from a file only its owner can open, sent in a header, and removed from every message.
- Free plan only: at most five requests a minute. If the plan refuses something, the work stops and says so.
- U and its limits are unchanged. The method (`app/core/evaluation`) is draft 10. The owner approved number 4, a stricter rule for Promising (draft 6) and the extra protection against luck (draft 7) on 26 December 2026 (see *Number 4* below), and what counts for a find that cannot be compared (draft 8) on 30 December 2026 (see *Finds that cannot be compared*). All of it before any result. It stays a draft, so nothing can be called Good.

## What is collected

| What | Range |
|---|---|
| The whole market, every day: price and volume | 15 Sep 2025 to 23 Dec 2026 |
| Dated stock list for the session before every find, disappeared companies included | 23 Oct to 22 Dec 2026 |
| Splits | same range |
| Cash paid to holders, five cents a share or more | same range |
| Sector code and shares outstanding, as known on the first list day the stock matters | every possible control |
| Sector code from the SEC, for companies without one at Polygon | their record of 30 Dec 2026 |
| One-minute price and volume, premarket and after hours included | every find and every control, under every name it had: 273 sessions before its first find to 20 after its last |
| Past earnings with their filing dates (SEC) | Growth Pullback finds and controls |

Everything is stored as traded; splits and large payouts are applied when reading.

## Fixed choices

These fill in what the method leaves open. They may not change after results are seen.

1. **Finds:** one account, first sighting, 26 October to 23 December 2026. The rule version was not recorded, so every find counts as "unknown rules".
2. **Entry price:** the first real trade in the entry minute or the four after it. The real minute is kept. The report counts "in the very minute" and "1 to 4 minutes late" apart. Nothing within five minutes means missing. Past days follow the same rule.
3. **Price, dollars traded, volatility:** close on the list day; average over 20 sessions; standard deviation of daily returns over 20 sessions. At least 15 traded days, or unknown.
4. **Sector:** first two digits of the official SIC code. Unknown is never guessed, so funds and preferred shares have no controls. Polygon has no code for 1,125 of the companies looked at, mostly foreign ones, and 1,024 finds had no similar stocks only because of that. The code comes from the SEC in the first place, and its own record has one for 1,061 of the 1,125 (the others are investment funds). `industries.mjs` asks there, and the answer is used only where Polygon has none. Where both have a code they name the same industry (257 of 260 companies compared). It is the record of 30 December 2026, not of the day of the find; these codes rarely change. Decided on 30 December 2026, before any result.
5. **Company size:** shares known on that date × price.
   The rule leaves out the stock itself, not its company: 10 of 12,334 similar stocks are another kind of share of the same company (JPMorgan, Alphabet, Liberty Global). The method is fixed and stays; it is too few to matter.
6. **After the entry day** whole days are used. The entry day itself counts from the entry minute on, and ends with its official close.
7. **Costs:** the tool's own estimate by price and dollars traded (`app/core/costs.mjs`), both ways. It is an estimate, not a quote.
8. **Holds that cannot have ended by 23 December** are left out by date alone. A stock that stopped trading during its hold has no result; what it gave is told apart (below).
9. **No early look:** the report step refuses to run until everything planned is collected. One exception, on 26 December: the calculation was tried on the four screeners whose prices were complete. It printed only how many numbers differ between the two calculators; no result was read, and the files are deleted afterwards.

## Known before the first result

- The rules need 10 separate periods. By 23 December there are 21 for a 1-day hold, 7 for 5 days, 4 for 10 and 2 for 20. **So the main 5-day question must read "not enough evidence yet", whatever the numbers look like.**
- Trend Leaders has 59 finds; 100 are needed.
- The check of U does not pass for any holding time as it stood then, because it asked too early (see *Is U a fair ruler?*). **So no screener could be called Promising in the first report.** The correction was approved the day after (draft 10).
- Shorts are price-only: borrowing is not known.
- All finds come from one two-month market. A promising number is a reason to keep watching, not proof.
- A stock that changed its ticker keeps its past (see *Names, payouts and takeovers*). A company that came out of a cash shell starts at that day, and has no U at first.
- The screeners' own facts (volume, averages, month high) are recalculated from Polygon prices and can differ a little from TradingView's.
- Some finds are over-the-counter stocks, which are not in the exchange list. They have no controls and rarely a price at the time of the find. Since draft 9 they are not judged; every card says how many were left out.

## Protections added after review, still before any result

- **Disappeared companies** stay in every dated list they were on, as finds and as possible controls. If one stops trading during a hold, that hold is counted as `stopped-trading`, for finds and controls apart. It has no result, so the report must say that these holds could hide large losses or takeovers.
- **Splits** take effect on their own date. The entry is the price seen on the entry day; a later split converts only the later bars. Premarket volume is in the shares of that day. Matching uses the price as traded on the list day.
- **Exact and late prices** are counted apart for finds and controls. The finds and controls that traded in the very entry minute are also shown on their own, as a description and not as another question.
- **Missing** is told per screener and by reason (`not-on-an-exchange`, `no-price-within-5-minutes`, `not-traded-that-day`, `no-price-after-entry`, `stopped-trading`). It never becomes a trade or a loss, and the percentages leave it out; for the label it counts as no advantage since draft 8. A result speaks only for the finds that have prices, not for the over-the-counter ones.

## The labels of the report, fixed before any result

| Label | When |
|---|---|
| Not testable with current coverage | more than 10% of the finds have no result |
| Insufficient data | the engine says `insufficient` |
| No demonstrated advantage | the engine says `none` or `unfavorable` |
| Promising | the engine says `preliminary`; it is not proof |

Beside each label: what the finds gave when held to the end, after costs, how many finds that counts, how many have no known end, and the reasons in words.

## Companies that left the exchange, and splits (second review, still before any result)

A find in a stock that left the exchange stays in the figures:

1. What a share became is known from a named source, cash or shares of the buyer: the hold ends at that value. A value without a source is refused.
2. Otherwise it is **unresolved**. The report gives every figure three times (win rate, average, worst, drawdown): without these holds, with them at the last traded price, and with them as a total loss (only what was already paid out is kept), and lists each stock so its proceeds can be looked up. A short has no worst case, so its figure stays empty.

`Promising` is not given if counting the unresolved holds as total losses takes the profit away. The engine's own comparison with controls uses completed holds only; its rules are unchanged, so the number of unresolved holds stands beside it.

A stock with no trade on one day of a hold, but trading later, is `no-trade-on-a-held-day`, not a disappearance. Ordinary dividends are not included; payouts of 5% of the price or more are (below).

Splits: a test buys $10,000 at the price as traded, multiplies or divides the number of shares on the split day, and sells at the price as traded. The calculated profit must be the same, for a 2-for-1 split, a 1-for-10 merge and no split, long and short.

## Names, payouts and takeovers (26 December 2026, before any result)

Price files know tickers, not companies. In these 15 months many companies changed their ticker, some tickers were given to another company, and some companies paid out half their price in one morning. Without care a payout counts as a crash, and a renamed stock as one without a past. The facts are public and stand in `app/tools/prices/events.json`, one line each. They hold no prices.

| Kind | Lines | What the calculation does |
|---|---:|---|
| `names` a new ticker | 149 | The same share goes on: its past, its splits and its volume. It is called by its name on the entry day, and counts as one stock in the statistics. |
| `shells` a cash shell became a company | 8 | Who held the shell holds the company. The quiet past of the shell is not the company's: no U until it has its own. |
| `reused` a ticker went to another share | 10 | The new share has no past before that day. |
| `payouts` 5% of the price or more, in cash or in shares of a part that was split off | 30 | The holder has the share **and** what it received, at its first price that morning; it is not put back into the stock. In the past of U it is no movement. |
| `notSplits`, `splits` | 12 | Polygon notes some split-offs as odd splits (1,000 for 1,061) and misses one real split. |
| `ends` bought by another company | 19 | The hold ends at what one share became: the cash, and the buyer's shares at their price on the last day of the hold. |

- **How each line was checked.** A change of name needs a price that goes on, and one of these: the company's own record at the SEC names the former name (C), the exchange list gives the same company number or share code (L), TradingView's averages contain the old prices (F), a published list of ticker changes (S), or the company's own news (N). A payout must explain the fall that morning: 28 of 30 do within 5.5% of the price; the other two are very small companies that no screener picked. One of them (RBNE) paid $0.10 on a share of $0.12, as its quarterly report confirms, and the price fell by less. A takeover must be close to the last price: all are within 4.2%.
- **The code refuses a line that does not fit the prices**: an old ticker that still trades, a new one without a price, a payout above the price, a price after the end, or anything without a source.
- **What stays unresolved** is named in the report. Known now: trust units that no longer trade (ARI), stocks suspended or halted at the end (MGN, CNEY), a takeover with a part that depends on later results (SSTI), and small companies that left the exchange without known terms.
- **Cash payouts are read from Polygon's own list too**, because lines written by hand would miss some. A payout counts when it is in dollars, when all of that day together is at least 5% of the last price, and when the opening price shows it (the last price less the payout, within 15%). The same line twice, or one that stands in `events.json` already, counts once. A large payout that is not clear, for example on the day of a split, is not counted but named in the report (`doubtful`).
- Smaller payouts are ordinary dividends. They are not counted, for finds and similar stocks alike. Share dividends that Polygon keeps as small splits stay as they are.
- `plan.mjs` asks for the minutes of every name. A file is written once; what is needed of another time goes into a second file beside it.

## Number 4 and what Promising needs (approved 26 December 2026, before any result)

Strong moves alone cannot name a side: a screener that only finds wilder stocks has more strong moves up **and** more strong moves down. The owner also did not want a stop or a target built into a screener test. So draft 6 and 7 changed three things. U and its limits did not change.

**Number 4, the space above the entry.** For every find, over the whole hold: how far the highest point is above the entry, and how far the lowest point is below it (both as logarithms).

`space above = highest ÷ (highest + lowest)`

50% means both sides are equal. A wilder stock goes further both ways, so its share stays the same. It is compared with the same number of the similar stocks, with the same kind of range as number 3. A side wins only if the range leaves out zero and the difference is at least 5 points.

**Promising needs all of this, on the same side:**

1. more strong moves than similar stocks (number 3), surely and by at least 5 points;
2. more space on that side than similar stocks (number 4), surely and by at least 5 points;
3. above zero after costs when simply held to the end.

**Held to the end** has no stop and no target: bought at the entry, sold at the end of the holding time, after costs. It counts every find with a known entry and end, also those without similar stocks. The old test trade with a stop and a target is still described in the tables and decides nothing.

**The same protection against luck for number 4** (draft 7, found while testing; confirmed by the owner). For a screener that only finds wilder stocks, number 3 is surely true, so the direction is the real question, and it is asked 40 times. Its own range is not enough then. Now the less certain of the two findings must also survive the correction for every question asked. The same made-up reports with both rules (40 questions each, about 800 finds a screener; `tools/evaluation-null-check.mjs`):

| Reports with a false Promising | Draft 6 | Draft 7 |
|---|---:|---:|
| All five screeners only find wilder stocks, no direction | 21 of 100 | 3 of 100 |
| No difference at all | 0 of 130 | 0 of 130 |

| A real advantage in strong moves, held 5 days: called Promising | Draft 6 | Draft 7 |
|---|---:|---:|
| 3.9 points | 1.5% | 0% |
| 8.5 points | 42.5% | 18.5% |
| 17.3 points | 99% | 96% |
| 24.3 points | 99.5% | 99.5% |

So a real advantage of middle size needs more finds before it is called Promising. Until then the page says "So far", and that it could still be luck.

"At least 5 points", "10 separate stretches" and "70% of the pairs" are compared exactly: the last digit of a long sum no longer decides.

## Finds that cannot be compared (draft 8, approved 30 December 2026, before any result)

Until draft 7 a screener needed enough similar stocks for 80% of its finds. That number was the developer's choice, not the owner's, and the finds alone showed that no screener reaches it, now or later, because many finds are of small industries:

| Screener | Finds | With enough similar stocks |
|---|---:|---:|
| Trend Leaders | 59 | 39 (66%) |
| MA Stack Breakout | 5,122 | 2,572 (50%) |
| Growth Pullback | 576 | 288 (50%) |
| Premarket Movers | 306 | 81 (26%) |
| Volume Surges | 265 | 65 (25%) |

Every answer would have been "Insufficient data" forever, whatever the prices say. Now the finds that can be compared are judged as before, and **every other find counts as no advantage**:

`over all finds = difference of the compared finds × compared ÷ all finds`

- This must still be at least 5 points, for the strong moves (number 3) and for the space above the entry (number 4). 14 points in half of the finds are 7 points: enough. 8 points in half of them are 4: not enough.
- "All finds" are those whose hold is over. One without a result (no trade, no longer on an exchange) counts as no advantage too.
- The 100 finds, 30 days, 30 stocks and 10 separate periods are counted on the compared finds only.
- "No demonstrated advantage" still needs evidence from the compared finds. If only the counting over all finds takes them below 5 points, the label is "Insufficient data", with that reason.
- U and its limits, the ranges, the correction for many questions and the result after costs (always over all finds) did not change. Stocks of other industries never fill the gap.
- The page shows the sum under each difference, and under *Finds left out* how many count as 0.

Tried on made-up reports (40 questions each) in which many stocks have no known industry:

| Reports with a false Promising | 45% of the finds compared | 17% compared |
|---|---:|---:|
| No difference at all | 0 of 100 | – |
| All five screeners only find wilder stocks, no direction | 1 of 100 | 0 of 100 |

| A real advantage in strong moves, held 5 days: called Promising | All compared | 45% compared | 17% compared |
|---|---:|---:|---:|
| about 8.5 points | 18.5% | 4% | – |
| about 24 points | 99.5% | 93% | 11% |

So a screener whose finds can rarely be compared needs many more finds, or a much larger advantage, before it is called Promising.

## Only stocks on a US exchange (draft 9, approved 30 December 2026, before any result)

A stock without a single exchange price in the whole period trades over the counter only. Such a stock is not in the list of the day before, so it has no similar stocks, and it hardly trades. Of Growth Pullback's 119 such finds, 103 have no trade within five minutes of the find: WUXIF trades in about 1 of the 390 minutes of a normal day. No other source can fill that. For 41 of the 119 the live tool had saved Yahoo's five-minute prices: they have a price at that time in 11 cases, and the source used here has one in all 11 too.

Counted as missing, these finds alone kept Growth Pullback above the limit of 10% without a result:

| Screener | Finds | Not on a US exchange | Judged |
|---|---:|---:|---:|
| MA Stack Breakout | 5,122 | 141 | 4,981 |
| Growth Pullback | 576 | 119 | 457 |
| Premarket Movers | 306 | 0 | 306 |
| Volume Surges | 265 | 5 | 260 |
| Trend Leaders | 59 | 1 | 58 |

- These finds are no trade, no loss, no zero and nothing missing. The card says how many were left out, and the list of left out finds names each one.
- **An answer speaks only for stocks on a US exchange.**
- A stock that left an exchange during the period is not one of them: it stays in, with its missing prices and unresolved ends.
- The limit of 10% itself did not change. Growth Pullback has a result for 90.7% to 91.5% of the judged finds when held for a part of the day, and for 89.1% to 90.8% when held for days.

## Intraday

The engine's own intraday rules (15, 30, 60 and 120 minutes, and until the close), fed with the stored minutes by `dayResult` in `measure.mjs`. Nothing in the method changed.

- Same finds, same entry minute and same similar stocks as Swing. U comes from the same stock's past days: same time of day, same length.
- Never held overnight. If the day has not enough time left at the entry minute, the find is left out by the clock alone and named as such.
- Asked and corrected apart: adding intraday changes no swing answer (a test checks this).

## Too few similar stocks: a separate check (decided 25 December 2026, before any result)

In the first five sessions only 45% of the finds had 3 similar stocks of their own two-digit industry. The main comparison stays as it is: a find with fewer than 3 is unmatched there.

- For exactly those finds, `matchOther` in `plan.mjs` also looks for similar stocks of other, known industries. Same limits on price, dollar volume, volatility and size, same list of the day before, same exclusion of the screener's other picks. The engine is not changed.
- It is shown on its own page: per find how many stocks of its own and of other industries, the industry of each, the balance of the two groups, and whether they still differ in what the screener looks for.
- It has no label, adds no question, and is never combined with the main percentages. A test checks that the main result is identical with and without it, and the page is refused if a find is in both.

## Is U a fair ruler? (decided 25 December 2026, before any result)

`ruler.mjs` asks this on the collected prices, for all nine holding times, intraday included, bought at 09:35 and at noon. It must be run before `report`, and is read first.

- Only days before the first market list are used. No find, and nothing after a find, is looked at. Moves of one stock never overlap. At most 1,500 stocks, evenly through the alphabet (600 until 31 December 2026, see below).
- The numbers to be shown are the method's own `validation`, unchanged: 100 stocks and 500 moves at each minute, at most 10% without U, and 10% to 25% of ordinary moves beyond 1.5 U. The share beyond 2 U is printed beside it.
- A holding time that does not pass can never be called Promising. The check can only take that word away; it changes no number.
- It is weaker than `calibration.mjs`, which stays swing-only and is still the only way to a frozen method. These stocks were collected because a screener picked them, or something like them, later. So passing means nothing was found against U; it does not certify U, nor 1.5 or 2 as the best limits.

**What it says on the complete real prices (30 December 2026, before any screener result was seen).** Ordinary moves were strong in 16.6% to 19.7% of the cases, inside the limits, at both minutes and for all nine holding times. But U was missing for more than 10% of them everywhere, so by the approved rule **no holding time passes, and the first report cannot call any screener Promising.**

**Why U is missing so often.** The check asks too early. It begins 60 sessions (intraday) or about 130 sessions (5 days) after the first stored day, but the minute files begin 7 or more sessions later and need as many days again before a U can exist. On the first day asked 100% of the stocks had no U, the largest ones too; from the 9th day asked on it was under 10%, and on the last days 2% to 4% (60 minutes) and 5% to 7% (5 days). For MA Stack Breakout's own finds U is missing in about 0.5% (intraday) to 3% (days). So this says something about the days the check picks, and nothing against U.

**Corrected in draft 10 (approved by the owner on 31 December 2026, after the first report).** The correction was written down and saved before any result was opened, so no result could shape it. Ask a day only if the stock's own minute files reach back at least nine tenths of the preferred past (227 of 252 moves, 108 of 120 days; the method's own line for a short past). A stock that is young or rarely trades would still count as without U. No limit would change. In counts:

| Held | Before: without U (09:35 / noon) | Strong moves | Passes | Since draft 10: without U | Strong moves | Passes |
|---|---:|---:|---|---:|---:|---|
| 15 minutes | 11.5% / 11.9% | 19.7% / 17.4% | no, U often missing | 2.2% / 2.8% | 17.5% / 18.0% | yes |
| 30 minutes | 11.5% / 11.9% | 18.9% / 19.5% | no, U often missing | 2.2% / 2.8% | 16.8% / 17.4% | yes |
| 60 minutes | 11.5% / 12.2% | 17.1% / 18.3% | no, U often missing | 2.2% / 2.8% | 15.8% / 16.7% | yes |
| 120 minutes | 11.5% / 12.7% | 17.0% / 17.8% | no, U often missing | 2.2% / 2.9% | 16.4% / 17.1% | yes |
| until the close | 11.5% / 11.9% | 17.8% / 18.3% | no, U often missing | 2.2% / 2.8% | 15.5% / 16.2% | yes |
| 1 day | 21.1% / 21.0% | 17.6% / 17.5% | no, U often missing | 4.5% / 5.3% | 13.3% / 14.8% | yes |
| 5 days | 19.5% / 19.4% | 17.8% / 17.9% | no, U often missing | 3.9% / 4.9% | 13.7% / 13.0% | yes |
| 10 days | 23.0% / 22.5% | 17.0% / 16.6% | no, U often missing | 3.8% / 4.1% | 15.3% / 14.4% | yes |
| 20 days | 31.0% / 30.2% | 18.1% / 17.4% | no, U often missing | 4.7% / 3.7% | 12.2% / 11.7% | no, too few moves (301) |

The second calculator agreed on two invented markets (387,570 numbers, 0 different) and on the real prices, and three mistakes planted in the correction were all found. With at most 600 stocks there are too few moves of 20 days either way.

**More stocks since 31 December 2026.** The check looks only at days before the first market list, so waiting never gives it more moves; only more stocks do. A hold of 20 days has one move for every second stock. The number of stocks was a limit on computing time, not a rule of the method, and is 1,500 now. Rules and limits are the same. All nine holding times pass:

| Held | Moves (09:35 / noon) | Without U | Strong moves |
|---|---:|---:|---:|
| 15 minutes | 21,001 / 20,795 | 2.3% / 2.9% | 17.7% / 17.6% |
| 30 minutes | 21,001 / 20,795 | 2.3% / 2.9% | 16.6% / 17.1% |
| 60 minutes | 21,001 / 20,795 | 2.3% / 2.9% | 16.5% / 16.9% |
| 120 minutes | 21,001 / 20,795 | 2.3% / 2.9% | 16.1% / 17.1% |
| until the close | 21,001 / 20,795 | 2.3% / 2.9% | 15.6% / 16.0% |
| 1 day | 5,326 / 5,337 | 4.8% / 5.4% | 12.8% / 13.8% |
| 5 days | 4,385 / 4,356 | 4.9% / 5.6% | 13.3% / 13.1% |
| 10 days | 3,094 / 3,090 | 4.5% / 5.1% | 16.1% / 15.9% |
| 20 days | 791 / 789 | 4.2% / 4.3% | 12.4% / 13.0% |

This was changed after the first report was opened. It changes no label of that report; from now on a hold of 20 days can be judged like the others.

**Short past.** The specification prefers 252 past moves for swing and 120 for intraday, and accepts 120 and 60. A U between the minimum and nine tenths of the preferred number is used, as before; the page now counts those finds and names them, and also those whose stock lately moved much more or much less than in its past. Refusing them would change the method and drop young companies.

**Splits and intraday U.** Both prices of an intraday move are of the same day, so a split multiplies both and cancels out. `recheck.py` therefore needs no adjustment there. Tried on the invented market: 195 intraday U with a split inside their past, no change from adjusting.

## Do the two kinds of price files agree? (26 December 2026, before any result)

The day files and the minute files of all 1,986 stocks stored so far were compared, without looking at any find.

- On 583,268 stock-days the highest price is the same to 0.01% on 99.5%, the lowest on 99.3%. No minute goes more than 0.05% outside its day.
- **A day file now and then holds a trade that no minute shows**, for example a lowest price of $100 on a day whose every minute was above $120. A day's highest and lowest price therefore count only as far as its minutes, or its official close, show them too.
- **On a day a stock is not in the day file it traded over the counter only.** Its minutes that day are no exchange prices and are not used, neither for the entry nor for U.
- **On the complete archive (30 December 2026):** 4,197 minute files with 340 million minutes, 1,144,620 stock-days in both. The first price is the same to 0.01% on 99.98%, the highest on 99.47%, the lowest on 99.28%.
- The official close comes from the closing auction and can differ from the last minute. It is a real price: it ends the entry day, and it is the end of every swing hold. An intraday hold until the close ends at the last minute's price, for the find and for its past alike.

## Do other market records say the same? (27 December 2026, before any result)

**Day prices against TradingView** (its figures of 24 December, for the 3,497 shares used here that it still lists):

- Every close of the last 200 days, worked back out of its averages: the same to 0.1% for 3,463 shares, splits and new names included.
- The highest and the lowest price of a year: the same to 0.1% for 3,437 shares.
- 28 shares have a stretch of closes that differs. For 27 the cause is known:

| Cause | Shares |
|---|---|
| Traded over the counter for a time. TradingView counts those days, here they are no exchange prices | BKYI, CDT, CRIS, GCTK, NXXT, PSQH, SCKT, SITC, STEM |
| TradingView applied a split twice after a change of name (checked against the prices as traded) | SLTE, MTRI, XGPU |
| It takes a split-off out of the past in its own way. With our way the difference is 0.5% to 2.8% | ANAB, HON, LILA, LILAK, MOD, MSGK, REZI |
| It takes a split-off out of the past, but not a dividend of 5.4% three months earlier | HAFN |
| Share dividends of 1% to 4%, which it does not take out of the past | FER, PHG |
| Warrants given to the holders, worth 2.1% of the price: below our limit of 5%, so not counted here | SKYD |
| It has no price for 5 November. Without that day all averages are the same | SUN, SUNC |
| Its own prices are off | POM, SCLX |
| Not explained: its 50-day average is 0.4% off, the others less | TXCP |

New companies often have an older highest or lowest price at TradingView, from another market or from before the listing.

**Minute prices against Yahoo** (the five-minute prices the live Radar saved on the evening of each day; 5,887 stock-days, compared again on the complete archive on 30 December):

- 446,533 stretches of five minutes are in both. The last price of a stretch is the same to 0.1% in 98.3%, to 0.5% in 99.7% and to 2% in 99.98%.
- Of 5,848 entries, 5,825 (99.6%) lie between Yahoo's lowest and highest price of those five minutes. The others are a little outside, two of them because Yahoo later took a share dividend out of its prices (FER).
- 80 entries have no trade within five minutes here. They stay missing.

**Jumps without a reason.** In 1,102,698 nights of the 3,534 shares, 97 times a price opened more than 28% lower or 40% higher without at least four times the usual trading, which could be a split or a payout that nobody noted. 63 of them lie inside the closes that TradingView confirms. The other 34 were looked at one by one: the price went on falling, had just jumped, or fell by no clean ratio, so none looks like a split. The largest fall, MGN on 26 March 2026 (to a tenth of the price overnight), is a crash that also led to a lawsuit.

## Is it calculated correctly?

Three separate checks cover the whole way, from the raw files to the screen.

1. **`recheck.py`** works out every number again from the raw price files. It shares no code with the tool: other language, other formulas, for example for the ranges. It covers when a find could be bought, the similar stocks and their facts, U, the moves, highest and lowest points, what the screeners look for (volume, trend, month high, pullback, earnings from the SEC filings), all percentages and ranges, holding to the end, the correction for many questions, the labels with their reasons, and the check of U.
2. **`screen.mjs` and `screen.py`** open the page as a phone would, tap every percentage, open the lists to the end, and compare every number, word, colour and triangle with the data inside the page. It found one rounding slip on 30 December 2026: an exact half (7.25%) was shown as 7.2%. Now the page rounds as in school, 7.3%.
3. **Planted mistakes** show that the checks can fail: 81 in the calculation (prices from before the entry, forgotten splits or costs, a hold one day too long, the wrong similar stocks, a payout counted twice or as a loss, a new name taken for another stock, luck counted for one question only, …) and 13 in the drawing. All 94 were found. The second calculator, or the tool itself, found 78 of the 81. The other three change nothing in the made-up markets; the project's own tests catch them.

| Compared | Things | Different |
|---|---:|---:|
| Invented raw market with splits, vanished stocks, over-the-counter days, stray trades and half days | 155,735 | 0 |
| Two invented raw markets full of new names, cash shells, split-offs, payouts and takeovers | 405,296 | 0 |
| Four invented raw markets in which a third of the companies have no industry at Polygon | 764,051 | 0 |
| 40 invented markets of every character, in many of them up to 80% of the finds without similar stocks: labels, reasons, headlines | 31,374 | 0 |
| **Real prices**, the four screeners whose prices were complete (1,206 finds, 1,693 stocks), before names and payouts were added; results not looked at | 395,348 | 0 |
| The screen, on the same real prices | 47,930 | 0 |
| The screen, on six of these invented markets | 204,605 | 0 |
| The screen, on the demo | 148,161 | 0 |
| **The first report, on the complete real prices** | 3,070,664 | 0 |
| The screen, on the first report (1,046 pages) | 282,389 | 0 |

For the four screeners only the number of differences was printed; no result of any screener was read. The first report was checked in the same way before it was given to the owner. What such checks cannot show: a rule that both calculators follow and that is wrong in itself, or a wrong price from the source. That is why other market records are compared too (above).

## The first report (30 December 2026)

Made from the restored archive with draft 9 and the check of U as first approved, exactly as they stood before any result was opened. The report and its results are private: they are with the owner and not in this public repository.

**Made again on 31 December 2026 with draft 10**, which holds the two corrections described above and below. Everything was measured again from the prices, worked out by the second calculator (3,070,664 numbers, 0 different) and compared with what the screen shows (1,046 pages, 282,389 things, 0 different). Not one number of the first report changed, only labels.

## The screeners' facts were measured 15 minutes too late (found after the first report was opened, corrected in draft 10)

The Radar's free data feed is 15 minutes late (`delayed_streaming_900`; its header says so). Until draft 9, what a screener looks for (`features` in `measure.mjs`) was measured at the minute the Radar showed the find. That is 15 minutes after the prices the screener had judged. Slow facts hardly change in that time, a pattern of one-minute averages does:

| Minutes before the Radar showed the find | 1-minute averages in rising order | Price at or above its 1-month high |
|---:|---:|---:|
| 0 | 58.0% | 80.7% |
| 5 | 71.4% | 82.1% |
| 10 | 95.3% | 84.7% |
| 14 | 99.7% | 90.7% |
| 15 | 98.5% | 92.7% |
| 16 | 95.0% | 83.9% |
| 20 | 80.7% | 63.2% |

(4,449 finds of MA Stack Breakout between 09:50 and 15:59. The screener asks for both, so both should be near 100% at the right minute.)

- **What it touches:** one condition for giving an answer, that finds and similar stocks differ in what the screener looks for. No price, entry, U, move, percentage, range or result after costs uses these facts. The entry is right as it is: nobody can buy before the Radar shows the find.
- **Corrected in draft 10 (approved by the owner on 31 December 2026).** These facts are measured, for the find and its similar stocks, at the minute the feed's prices belong to: the feed's own 900 seconds earlier (`FEED_LATE` in `finds.mjs`), not the minute that happens to fit best. Limits and conditions stay as they were. On an invented market the second calculator agrees (194,507 numbers, 0 different) and finds the mistake when it is put back: no delay, twice the delay, or the wrong way.
- Unlike the correction of the check of U, this one was found after the result had been opened. That is why it was told and asked, and not simply repaired.

## The page

`results.mjs checks` comes first. It tells how good the data is in counts only (finds with a price, exact and late minutes, a U, similar stocks, holds without a known end, and every reason for something missing), and leaves no report behind.

`results.mjs report` also writes `report.html` in the private folder: one file that asks the network for nothing. `page.mjs demo <file>` makes the same page with an invented market. The real page is made from licensed prices and stays private, like the folder. The bucket does not copy it; it can be made again.

1. Choose the holding time; intraday and swing stand apart.
2. One card per screener: strong up and strong down (numbers 1 to 3: the finds, the similar stocks, the difference and its range), the space above the entry (number 4, two triangles), then what was seen overall, and for buying and short selling apart what holding to the end gave after costs, the label and the reasons.
3. Tap a percentage: every find behind it (strong up, strong down, normal, then those left out and why), or every find with its similar stocks counted.
4. Tap a triangle: how far every find went above and below its entry, and the calculation.
5. Tap a find: its similar stocks, and the facts they were matched on.

"Strong" always means up or down; one direction is always named. `view.mjs` counts every percentage again from the stocks on the page and refuses to make it if they do not give the engine's number. What is said overall uses the engine's smallest advantage (5 points) and says "So far" until the label is Promising.

## Updates by itself (31 December 2026)

After every trading day `update.mjs` does the whole work again, in the same order as the first report. In the private project `worker.mjs` runs it every night.

1. **The day:** the whole market's prices, the dated stock list, new splits and payouts, and what the screeners found.
2. **Names** (`names.mjs`): until 23 December every change of name was looked up by hand. Now it is taken from public records: the share codes in the dated lists, the company's own record at the SEC, and Polygon's record of ticker changes. As before, a line is used only if the prices fit it. In doubt nothing is joined, and that is told. Tried on the 44 changes found by hand: 39 the same, 5 not joined, none wrong.
3. **Company facts** for new stocks. Old facts are asked again after 30 days for a find's own, after 90 for the others, at most 100 a night.
4. **Similar stocks** for the new finds: picked once, by the unchanged rule, and never again. What is reported later (Polygon told one split two months after it happened) corrects the prices of every stock, old days too, but not the choice. The night of the choice is kept with the find (`known`), and the second calculator chooses with what was known then.
5. **Minutes.** A hold is asked for on the day it ends, so after 0, 1, 5, 10 and 20 sessions.
6. **Every number is worked out anew** from the prices as recorded, old finds included. So a split or a name that becomes known later puts right what it touches, and nothing old is mixed with something new. The check of U belongs to the time before the first find; it is made again only when the method is new.
7. **A new report** appears only if nothing planned is missing. Until then the last one stays, and after a failure the page says that it is not the newest.

- **Numbers daily, verdict monthly.** Looking for a yes every day finds one by luck sooner or later. The words (label, reasons, headline, which side wins) are taken once, after a month's last trading day, stored, and shown unchanged until the next one (`monthly.mjs`). A new method needs a new verdict at once.
- **Screeners the owner builds** come in by themselves, one for each version of their rules: changed rules are another screener that starts from nothing. Since 31 December 2026 (#35) the tool sees to this itself, by the owner's rule: changed rules or times are saved as a new screener without finds, the old one stays as it was, and an own screener adds finds at its own times only, not when the page happens to be open. Only one thing is known about what they look for: they picked the find that day, and not the similar stocks. A deleted one is not shown but stays in the count of questions, because otherwise the survivors would look better than they are.
- **Only finds from a screener's own times count** (owner's rule of 31 December 2026). Finds of other rules or other times are other data and never go in one list. Opening the Radar page also runs a look, and until then it saved what matched at that moment, for example at 13:20 for a screener that looks at 08:15. Since #36 such matches are shown and not saved, and those saved before are left out: `ownTime` in `core/finds.mjs` decides it for the History tab, the Lab and the hand-over to the nightly program alike. A stock that was seen before the screener's first look of the day, and was still there when it looked, counts from that look on. The trial archive was corrected once with the same rule. No entry minute and no similar stock changed.
- **It may stop at any moment.** The next update does what is left first. On an invented market an update that was stopped again and again ends with exactly the same numbers as one that ran through.
- **What cannot be had.** A fact, an old name or a stock's minutes that failed on three different days, while the market's own files could be had, is written down as missing with the reason. Otherwise one dead stock would stop every later report. A day of the whole market is never given up.
- **Both checks know all this.** `recheck.py` holds today's numbers against the raw files, today's answer against the engine's, and the words on the page against the stored verdict. On an invented market with two own screeners, one of them deleted: 176,311 numbers, 0 different, with a fresh verdict and with one of the month before; `screen.py`: 28,319 things on the screen, 0 different. Two changed words were both found.

**In the private project** (`worker.mjs`, `Dockerfile`):

- It brings the archive from the bucket to an empty disk and checks every file against the list of what was saved. The minutes, nearly the whole archive, come only when the calculation needs them. It saves what is new every 20 minutes and at the end, in the bucket and in a second one. A saved price file is never replaced; the name of the newest report is written last. With nothing new it ends at once.
- It gets the owner's finds from the tool's own server, not from the database. The request is signed with a key that the program makes at its first start; its private half never leaves the bucket, under a name that no service gives out. The answer holds the finds, the owner's screeners and the price key, locked so that only this program can open it.
- The tool uses the same price key for charts and strategy tests, and the free plan gives five requests a minute. The program takes four, and after "too many requests" asks nothing for a whole minute. A usual night needs about 1,800 requests, seven to eight hours.
- To do every year: the market's holidays in `app/core/calendar.mjs` end with 2028 (from the exchange's own page, nyse.com/markets/hours-calendars, 31 December 2026).

## The Evaluation tab

The approved page, unchanged, as a tab in Radar. Results made from licensed prices may not be shown to others, so the tab exists for one account only.

- `app/api/evaluation.mjs` passes a request on to the private service with the owner's own login, and the service (`keeper.mjs`, the reader) checks that login again with Supabase. It gives out the parts of a report and nothing else: no price files, no plan, no keys. For every other account, and as long as nothing is set up, the server answers "not found" and the tab is not there.
- `EVALUATION_URL` (the service), `EVALUATION_OWNER` (the account) and `EVALUATION_WORKER` (public halves of the nightly program's keys) are set on the tool's server; `OWNER`, `LOGIN_URL` and `LOGIN_KEY` on the reader.
- The page itself holds no numbers. It asks for a small summary first and for the stocks behind a card only when it is opened.
- It has its own address inside the tool (`/radar/evaluation.html`) and is shown in a frame of the same site, so that the approved page stays one file for the tool, for the demo and for sending.

## The History tab instead of Research (31 December 2026)

Asked for by the owner: open a screener, pick a day, and see every stock it found with its chart from the moment it appeared, until the end of that day or 1, 5, 10 or 20 market days later. **Live since 31 December 2026**, approved by the owner, through pull requests of its own (#33, #34); nothing else of this phase is live. Whether a screener is any good is now the Evaluation's question alone, so the old Research pages (Overview, Same day, Held longer) are gone. The nightly records behind them stay (`radar_signal_outcome`); the results in the list come from there.

- **One list holds one kind of find** (#36). What only matched when Radar was opened at another time stands below the finds under "Not its finds". The old desk looked at other times, so its record has entries of its own, such as "Trend Leaders (old desk)".
- **One reference point for every chart: the day and the time the stock was found.** The mark says both, what came before is paler, and no view shows anything after the chosen time, the daily one neither. In the old tab the daily chart ran until today, and a 1-minute chart that could not be loaded left nothing else to look at.
- **No price key needed for recent days.** The list uses the 5-minute prices Radar saves every day, and Yahoo's for the days after and for 1-minute candles of the last four weeks.
- **The candles can be chosen** (live since 31 December 2026, #34): 1, 5, 15, 30 minutes or 1 hour until the end of the day and for one day, 15 minutes to a day for 5 days, 30 minutes to a day for 10 and 20. The choice is the same in the list and in the large chart, which also has the daily chart. The server sends short candles and the page puts the longer ones together, so a change is instant.
- **Older days.** Yahoo keeps 1-minute candles for 30 days and those under an hour for 60. Such days open with 1-hour candles at once. The shorter ones are made of Polygon's 1-minute prices: five questions a minute on the free plan, so a chart that has to wait says so and comes by itself. Each day that was fetched is kept in `polygon_bars`, the cache the Lab uses, and never asked for again.
- **A stock found before the open** has its candles from half an hour before that moment on, and the large 1-minute chart shows the whole morning, shaded. These prices are never the first price: that one counts from 09:35 on, as in the results.
- **Prices are those of the day of the find,** also when the stock was split since. The days end on the official closing price, as the results do.
- **Checked on 11 November and 29 December 2026:** 192 results of 53 finds were worked out a second time from the candles behind the charts. 186 ended the same to within 0.06 points, two were 0.07 off, and four, all of one stock that was split since, up to 0.8. The highest and lowest point can differ a little more, because the candle of the find can begin before it.
- **Checked again for every size of candle,** the first price after the find included: 654 results until the end of the day (101 finds) were at most 0.02 points off, and every first price was the same. One day later 540 of 631 were within 0.06; the other 14 stocks have an official daily high or low that is in no short candle. The page shows the saved result wherever there is one.
- Code: `app/api/registers.mjs` (`day`, `charts`), `app/ui-radar/src/history.jsx`, `findview.js`, `bigchart.jsx`; tests in `app/test/history.test.mjs`.

## Keeping the data

**The complete archive was restored and compared on 30 December 2026.** The collection ended at 20:41 UTC with 21,838 files; with the company earnings and the finds it is 22,561 files and 3,718,757,669 bytes. Everything was downloaded from the bucket into an empty folder and compared with the original by a separate script, by name, size and SHA-256: 22,561 files in both, 0 different, none missing. All results are calculated from that restored copy.

`app/tools/prices/bucket.mjs` copies the private folder to a private S3 bucket in its own Railway project, not connected to Trade-Disk.

- Saving only reads the local folder. Nothing is ever deleted from the bucket, and a saved price file is never replaced by a different one.
- The bucket's access never leaves Railway. Two small services (`keeper.mjs`) hold it as Railway references: the saver can write and gives nothing back, the reader has read-only access. They answer nothing at all without the workspace's signature and know only the public half of its key. A request sent again is harmless: refused while remembered, refused after a restart, and a changing file is replaced only if the bucket still holds the version the request names. The bucket decides that itself, in one step with the write (`If-Match` / `If-None-Match`), so of several writers at the same moment only one can win; `contest` tries it on the real bucket.
- `check` compares the number, size and SHA-256 checksum of every file, worked out by the reader from the files in the bucket. `restore` downloads into an empty folder and checks the same.
- `round.mjs` is the only way to collect. It saves first, asks the bucket itself to refuse a write and a delete with the reader's access, and only then starts the collector and the schedule together. When the collector ends, it saves once more and compares every file, the changing ones too, with its copy.
- The services know every kind of file by name (`NAME` in `keeper.mjs`) and refuse any other. The private folder asks the same list before it writes. On 27 December the payout lists were a new kind that the saver did not know: it refused them, and the collection stood still until 30 December. Nothing was lost; a kind that is forgotten there now fails the tests at once.
- `watch` is the schedule: it runs beside the collector and saves at the start, every 20 minutes and at the end. A failed save is reported and tried again.
- The bucket has no snapshots or versions, so it must never be the only copy.
