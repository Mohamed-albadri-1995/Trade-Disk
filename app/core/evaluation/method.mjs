// Screener Evaluation — the method, in one place and with a version. Every result keeps this
// version and these numbers; changing any of them needs a new version, so an old result can
// always be read as it was made. Swing and Intraday are two separate tracks.
//
// This module is separate from core/research.mjs (the Research page), which stays as it is.
import { deepFreeze } from './fixed.mjs';
import { TESTS } from './tests.mjs';

export const METHOD = deepFreeze({
  version: 'evaluation-1-draft-10',
  status: 'draft',                          // 'draft' or 'frozen'. While it is a draft, no answer can be Good
  frozenOn: null,                           // 'YYYY-MM-DD': only finds after this day count as unseen
  finalCutoff: null,                        // the last day that counts, fixed when freezing (freeze.mjs)
  // every question of a report, fixed in advance (plan.mjs). rules: null = any version; freezing needs one each
  plan: { swing: Object.keys(TESTS).map((screener) => ({ screener, rules: null })), intraday: Object.keys(TESTS).map((screener) => ({ screener, rules: null })) },
  // U and the movement bands have not been checked on real prices from the entry minute. The check
  // in tools/evaluation-calibration.mjs bought at the day's open, so it is exploratory only.
  calibration: { status: 'exploratory', entry: 'daily open, not 09:35' },
  // what recorded prices must show before the method can be frozen (calibration.mjs):
  validation: { stocks: 100, moves: 500, every: 10,   // per holding time and entry minute; one move per stock in `every` sessions at most
    minutes: 2, late: 5,                    // 09:35 and a later minute; each price traded within 5 minutes of it
    listed: 0.9, noU: 0.1,                  // share of the market list that must have prices; most moves without a U
    strong: [0.1, 0.25] },                  // share of moves beyond 1.5 U: outside this, U is no fair ruler
  entry: { openMinute: 575 },               // 09:35 New York: no entry is ever earlier, for finds, past or controls
  tracks: {
    swing: { horizons: [1, 5, 10, 20], unit: 'sessions', lookback: 252, minHistory: 120, recent: 60, primary: 5 },
    intraday: { horizons: [15, 30, 60, 120, 'close'], unit: 'minutes', lookback: 120, minHistory: 60, recent: 20, primary: 60, bucket: 5 },
  },
  regime: { high: 1.5, low: 0.67, minRecent: 15 },
  bands: { meaningful: 1, strong: 1.5, exceptional: 2 },      // in U; they describe size, never proof
  trade: { primary: [1.5, 1], sensitivity: [[1, 1], [1.5, 1], [2, 1]] },   // [target, stop] in U: described, never part of an answer
  controls: { maxAge: 1,                    // sessions: the market list must be from the session just before
    wanted: 5, fewest: 3, minKnown: 0.8, sameSector: true, calipers: { price: Math.log(1.6), dollarVol: Math.log(2.5), volatility: Math.log(1.4), marketCap: Math.log(4) }, required: ['price', 'dollarVol', 'volatility'],
    balance: { good: 0.1, worst: 0.25 },    // average gap between finds and controls, in standard deviations
    contrast: 0.2 },                        // the find must beat its controls on the tested feature in 70% of pairs (or 30%), not 50%
  borrow: { positionUsd: 10000 },           // a short needs proof that this many dollars of shares could be borrowed
  // 5 percentage points over the matched controls: in strong moves, and in the space on that side of the entry. Counted over ALL finds:
  // one that could not be compared counts as no advantage, so 14 points in half of the finds are 7 points
  minLift: 0.05,
  // blocks = separate stretches of time; worth = the same for time, stocks and controls once uneven use is discounted
  // events, days, symbols and blocks are counted on the finds that could be compared; coverage = share of the finds that must have a result
  gate: { events: 100, days: 30, symbols: 30, coverage: 0.9, blocks: 10, worth: 10 },   // allows a PRELIMINARY report only
  stats: { level: 0.95, falseDiscovery: 0.05 },
});
