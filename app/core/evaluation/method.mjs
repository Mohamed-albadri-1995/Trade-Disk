// Screener Evaluation — the method, in one place and with a version. Every result keeps this
// version and these numbers; changing any of them needs a new version, so an old result can
// always be read as it was made. Swing and Intraday are two separate tracks.
//
// This module is separate from core/research.mjs (the Research page), which stays as it is.
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };
export const METHOD = deepFreeze({
  version: 'evaluation-1-draft',            // "draft" until the owner freezes it; nothing can be validated before that
  frozenOn: null,                           // 'YYYY-MM-DD': only finds after this day count as unseen
  entry: { openMinute: 575 },               // 09:35 New York, for anything found before the open or after the close
  tracks: {
    swing: { horizons: [1, 5, 10, 20], unit: 'sessions', lookback: 252, minHistory: 120, recent: 60, primary: 5 },
    intraday: { horizons: [15, 30, 60, 120, 'close'], unit: 'minutes', lookback: 120, minHistory: 60, recent: 20, primary: 60, bucket: 5 },
  },
  regime: { high: 1.5, low: 0.67, minRecent: 15 },
  bands: { meaningful: 1, strong: 1.5, exceptional: 2 },      // in U; they describe size, never proof
  trade: { primary: [1.5, 1], sensitivity: [[1, 1], [1.5, 1], [2, 1]] },   // [target, stop] in U
  controls: { wanted: 5, minCoverage: 0.8, calipers: { price: Math.log(1.6), dollarVol: Math.log(2.5), volatility: Math.log(1.4), marketCap: Math.log(4) }, required: ['price', 'dollarVol', 'volatility'] },
  minLift: 0.05,                            // 5 percentage points over the matched controls
  gate: { events: 100, days: 30, symbols: 30, coverage: 0.9, blocks: 10 },   // allows a PRELIMINARY report only
  stats: { resamples: 2000, level: 0.95, falseDiscovery: 0.05, seed: 20261223 },
});
