# Phase 2: price collector and first early report

Written on 24 December 2026, before any result was calculated. Development and private research only.

## Boundaries

- Nothing here is used by the live app. No database is read or written; the finds come from one private file.
- Prices are licensed for individual use. They are kept in a private folder outside every git checkout (the code refuses anything else) and are never committed.
- The Polygon key is read from a file only its owner can open, sent in a header, and removed from every message.
- Free plan only: at most five requests a minute. If the plan refuses something, the work stops and says so.
- The evaluation method, U and its limits are unchanged (`app/core/evaluation`, draft 5). The method stays a draft, so nothing can be called Good.

## What is collected

| What | Range |
|---|---|
| The whole market, every day: price and volume | 15 Sep 2025 to 23 Dec 2026 |
| Dated stock list for the session before every find, disappeared companies included | 23 Oct to 22 Dec 2026 |
| Splits | same range |
| Sector code and shares outstanding, as known on the first list day the stock matters | every possible control |
| One-minute price and volume, premarket and after hours included | every find and every control: 273 sessions before its first find to 20 after its last |
| Past earnings with their filing dates (SEC) | Growth Pullback finds and controls |

Everything is stored as traded; splits are applied when reading.

## Fixed choices

These fill in what the method leaves open. They may not change after results are seen.

1. **Finds:** one account, first sighting, 26 October to 23 December 2026. The rule version was not recorded, so every find counts as "unknown rules".
2. **Entry price:** the first real trade in the entry minute or the four after it. The real minute is kept. The report counts "in the very minute" and "1 to 4 minutes late" apart. Nothing within five minutes means missing. Past days follow the same rule.
3. **Price, dollars traded, volatility:** close on the list day; average over 20 sessions; standard deviation of daily returns over 20 sessions. At least 15 traded days, or unknown.
4. **Sector:** first two digits of the official SIC code. Unknown is never guessed, so funds and preferred shares have no controls.
5. **Company size:** shares known on that date × price.
6. **After the entry day** the reference trade uses daily bars, as the engine describes; a day that touches both levels counts as the stop.
7. **Costs:** the tool's own estimate by price and dollars traded (`app/core/costs.mjs`), both ways. It is an estimate, not a quote.
8. **Holds that cannot have ended by 23 December** are left out by date alone. A stock that stopped trading during its hold counts as missing.
9. **No early look:** the report step refuses to run until everything planned is collected.

## Known before the first result

- The rules need 10 separate periods. By 23 December there are 21 for a 1-day hold, 7 for 5 days, 4 for 10 and 2 for 20. **So the main 5-day question must read "not enough evidence yet", whatever the numbers look like.**
- Trend Leaders has 59 finds; 100 are needed.
- Shorts are price-only: borrowing is not known.
- All finds come from one two-month market. A promising number is a reason to keep watching, not proof.
- A stock that changed its ticker has a shorter history here and may have no U.
- The screeners' own facts (volume, averages, month high) are recalculated from Polygon prices and can differ a little from TradingView's.
- Some finds are over-the-counter stocks, which are not in the exchange list. They have no controls and count as missing; they are not quietly removed.

## Protections added after review, still before any result

- **Disappeared companies** stay in every dated list they were on, as finds and as possible controls. If one stops trading during a hold, that hold is counted as `stopped-trading`, for finds and controls apart. It has no result, so the report must say that these holds could hide large losses or takeovers.
- **Splits** take effect on their own date. The entry, stop and target are the prices seen on the entry day; a later split converts only the later bars. Premarket volume is in the shares of that day. Matching uses the price as traded on the list day.
- **Exact and late prices** are counted apart for finds and controls. The finds and controls that traded in the very entry minute are also shown on their own, as a description and not as another question.
- **Missing** is told per screener and by reason (`not-on-an-exchange`, `no-price-within-5-minutes`, `not-traded-that-day`, `no-price-after-entry`, `stopped-trading`). It never becomes a trade, a loss or a zero. A result speaks only for the finds that have prices, not for the over-the-counter ones.

## The labels of the report, fixed before any result

| Label | When |
|---|---|
| Not testable with current coverage | more than 10% of the finds have no result |
| Insufficient data | the engine says `insufficient` |
| No demonstrated advantage | the engine says `none` or `unfavorable` |
| Promising | the engine says `preliminary`; it is not proof |

Beside each label: win rate, average return after costs, expectancy in R, worst trade and drawdown, for finds and controls; confidence range, sample size, missing prices by reason.

## Companies that left the exchange, and splits (second review, still before any result)

A trade in a stock that left the exchange stays in the performance figures:

1. The stop or target was met before it left: that trade counts as it was.
2. The cash per share is known from a named source: the trade ends at that cash. Cash without a source is refused.
3. Otherwise it is **unresolved**. The report shows every performance figure three times (win rate, average return, expectancy, worst trade, drawdown): without these trades, with them at the last traded price, and with them as a total loss, and lists each stock so its proceeds can be looked up. A short has no worst case, so its figure stays empty.

`Promising` is not given if counting the unresolved trades as total losses takes the profit away. The engine's own comparison with controls uses completed holds only; its rules are unchanged, so the number of unresolved holds stands beside it.

A stock with no trade on one day of a hold, but trading later, is `no-trade-on-a-held-day`, not a disappearance. Cash dividends are not included.

Splits: a test buys $10,000 at the price as traded, multiplies or divides the number of shares on the split day, and sells at the price as traded. The calculated profit must be the same, for a 2-for-1 split, a 1-for-10 merge and no split, long and short.

## Intraday

The engine's own intraday rules (15, 30, 60 and 120 minutes, and until the close), fed with the stored minutes by `dayResult` in `measure.mjs`. Nothing in the method changed.

- Same finds, same entry minute and same similar stocks as Swing. U comes from the same stock's past days: same time of day, same length.
- Never held overnight. If the day has not enough time left at the entry minute, the find is left out by the clock alone and named as such.
- Asked and corrected apart: adding intraday changes no swing answer (a test checks this).

## Too few similar stocks: a separate check (decided 25 December 2026, before any result)

In the first five sessions only 45% of the finds had 3 similar stocks of their own two-digit industry; the gate needs 80%. The main comparison stays as it is: a find with fewer than 3 is unmatched there.

- For exactly those finds, `matchOther` in `plan.mjs` also looks for similar stocks of other, known industries. Same limits on price, dollar volume, volatility and size, same list of the day before, same exclusion of the screener's other picks. The engine is not changed.
- It is shown on its own page: per find how many stocks of its own and of other industries, the industry of each, the balance of the two groups, and whether they still differ in what the screener looks for.
- It has no label, adds no question, and is never combined with the main percentages. A test checks that the main result is identical with and without it, and the page is refused if a find is in both.

## Is U a fair ruler? (decided 25 December 2026, before any result)

`ruler.mjs` asks this on the collected prices, for all nine holding times, intraday included, bought at 09:35 and at noon. It must be run before `report`, and is read first.

- Only days before the first market list are used. No find, and nothing after a find, is looked at. Moves of one stock never overlap. At most 600 stocks, evenly through the alphabet.
- The numbers to be shown are the method's own `validation`, unchanged: 100 stocks and 500 moves at each minute, at most 10% without U, and 10% to 25% of ordinary moves beyond 1.5 U. The share beyond 2 U is printed beside it.
- A holding time that does not pass can never be called Promising. The check can only take that word away; it changes no number.
- It is weaker than `calibration.mjs`, which stays swing-only and is still the only way to a frozen method. These stocks were collected because a screener picked them, or something like them, later. So passing means nothing was found against U; it does not certify U, nor 1.5 or 2 as the best limits.

**Short past.** The specification prefers 252 past moves for swing and 120 for intraday, and accepts 120 and 60. A U between the minimum and nine tenths of the preferred number is used, as before; the page now counts those finds and names them, and also those whose stock lately moved much more or much less than in its past. Refusing them would change the method and drop young companies.

**Splits and intraday U.** Both prices of an intraday move are of the same day, so a split multiplies both and cancels out. `recheck.py` therefore needs no adjustment there. Tried on the invented market: 195 intraday U with a split inside their past, no change from adjusting.

## The page

`results.mjs report` also writes `report.html` in the private folder: one file that asks the network for nothing. `page.mjs demo <file>` makes the same page with an invented market. The real page is made from licensed prices and stays private, like the folder. The bucket does not copy it; it can be made again.

1. Choose the holding time; intraday and swing stand apart.
2. One card per screener: strong up and strong down, each with the finds, the similar stocks, the difference, its range, the result after costs and the label; then what was seen overall.
3. Tap a percentage: every find behind it (strong up, strong down, normal, then those left out and why), or every find with its similar stocks counted.
4. Tap a find: its similar stocks, and the facts they were matched on.

"Strong" always means up or down; one direction is always named. `view.mjs` counts every percentage again from the stocks on the page and refuses to make it if they do not give the engine's number. What is said overall uses the engine's smallest advantage (5 points) and says "So far" until the label is Promising.

## Keeping the data

`app/tools/prices/bucket.mjs` copies the private folder to a private S3 bucket in its own Railway project, not connected to Trade-Disk.

- Saving only reads the local folder. Nothing is ever deleted from the bucket, and a saved price file is never replaced by a different one.
- The bucket's access never leaves Railway. Two small services (`keeper.mjs`) hold it as Railway references: the saver can write and gives nothing back, the reader has read-only access. They answer nothing at all without the workspace's signature and know only the public half of its key. A request sent again is harmless: refused while remembered, refused after a restart, and a changing file is replaced only if the bucket still holds the version the request names. The bucket decides that itself, in one step with the write (`If-Match` / `If-None-Match`), so of several writers at the same moment only one can win; `contest` tries it on the real bucket.
- `check` compares the number, size and SHA-256 checksum of every file, worked out by the reader from the files in the bucket. `restore` downloads into an empty folder and checks the same.
- `round.mjs` is the only way to collect. It saves first, asks the bucket itself to refuse a write and a delete with the reader's access, and only then starts the collector and the schedule together. When the collector ends, it saves once more and compares every file, the changing ones too, with its copy.
- `watch` is the schedule: it runs beside the collector and saves at the start, every 20 minutes and at the end. A failed save is reported and tried again.
- The bucket has no snapshots or versions, so it must never be the only copy.
