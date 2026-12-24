// Screener Evaluation — what each built-in screener is testing, rule by rule (core/screeners.mjs).
//   features     what makes a stock interesting to it. Never matched on, always reported.
//     main: true   the idea itself. If finds and controls do not differ in it, there is no answer.
//     main: false  a supporting rule. If it does not differ, the answer cannot be credited to it.
//   eligibility  which stocks may take part at all (price, normal volume, size): no idea in it, so
//                the controls may be alike in it.
// value: 'number' = the size itself; 'met' = 1 when all its rules hold, else 0. Both are measured at
// the find's moment, for the find and for its controls. A test checks that every rule of every
// built-in screener is listed here once, so changing a screener forces this list to be looked at.
// A screener you built yourself has to be described the same way before it can be evaluated.
import { deepFreeze } from './fixed.mjs';

const f = (key, name, main, value, rules) => ({ key, name, main, value, rules });
export const TESTS = deepFreeze({
  'trend-leaders': { drop: [], features: [
    f('trend', 'Uptrend on the day, week and month', true, 'met', ['close egreater SMA5', 'close egreater VWAP', 'close|1W greater VWAP|1W', 'close|1M greater VWAP|1M']),
    f('relativeVolume', 'Volume today against a normal day', true, 'number', ['relative_volume_10d_calc greater 1.5']),
    f('trendNow', 'Uptrend in the last minutes', false, 'met', ['EMA50|1 greater EMA120|1', 'close|1 egreater EMA50|1', 'VWAP egreater SMA75|5']),
    f('volumeNow', 'Volume in the last 5 minutes against normal', false, 'number', ['relative_volume_intraday|5 greater 3'])],
  eligibility: ['close egreater 20', 'close egreater 1', 'average_volume_90d_calc greater 1000000'] },
  'premarket-movers': { drop: [], features: [
    f('premarketVolume', 'Shares traded before the open', true, 'number', ['premarket_volume greater 1500000']),
    f('relativeVolume', 'Volume against a normal day', false, 'number', ['relative_volume_10d_calc greater 3'])],
  eligibility: ['close egreater 0.5', 'close egreater 1', 'average_volume_10d_calc greater 2000000'] },
  'volume-surges': { drop: [], features: [
    f('relativeVolume', 'Volume today against a normal day', true, 'number', ['relative_volume_10d_calc greater 10'])],
  eligibility: ['close egreater 2', 'average_volume_10d_calc greater 2000000'] },
  'ma-stack-breakout': { drop: [], features: [
    f('monthHigh', 'Price at or above its 1-month high', true, 'met', ['close egreater High.1M']),
    f('stackNow', '1-minute averages in rising order', true, 'met', ['SMA5|1 greater EMA9|1', 'EMA9|1 greater EMA13|1', 'EMA13|1 greater EMA20|1'])],
  eligibility: ['close egreater 1', 'average_volume_10d_calc greater 500000'] },
  'growth-pullback': { drop: [], features: [
    f('earningsGrowth', 'Earnings up 25% or more, quarter and year', true, 'met', ['earnings_per_share_diluted_yoy_growth_fq egreater 25', 'earnings_per_share_diluted_yoy_growth_fy egreater 25']),
    f('pullback', 'Pulled back below the 20-day average, still above the 50-day', true, 'met', ['close eless EMA20', 'close egreater SMA50']),
    f('sixMonths', 'Gain over 6 months', false, 'number', ['Perf.6M greater 30'])],
  eligibility: ['market_cap_basic greater 300000000'] },
});
