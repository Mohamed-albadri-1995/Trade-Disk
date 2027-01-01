// Trade-Disk — the futures side of Radar: which markets there are, what their numbers say today, and the ready-made
// screeners. Pure: the API layer brings the rows of the free futures table. Stocks and futures never share a list.
// Every move is measured against the market's own normal day (the average distance between high and low of the last 14
// days), so gold and corn can be compared, and every dollar amount is for one contract.
import { pointValue } from './futures.mjs';

export const GROUPS = { index: 'Indexes', energy: 'Energy', metal: 'Metals', rates: 'Interest rates', fx: 'Currencies', farm: 'Farm', crypto: 'Crypto' };
// the busy day session in minutes of the New York day; the rest of the futures day (18:00 to 17:00) is the night
const DAY = { index: [570, 960], energy: [540, 870], metal: [500, 810], rates: [500, 900], fx: [500, 900], farm: [570, 860], crypto: [570, 960] }, OWN = { LE: [570, 845], HE: [570, 845] };   // cattle and hogs stop a quarter of an hour before the grains
// key, name, group, exchange of the standard contract, its micro contract and that one's exchange
const LIST = [
  ['ES', 'S&P 500', 'index', 'CME_MINI', 'MES', 'CME_MINI'], ['NQ', 'Nasdaq 100', 'index', 'CME_MINI', 'MNQ', 'CME_MINI'], ['YM', 'Dow Jones', 'index', 'CBOT_MINI', 'MYM', 'CBOT_MINI'], ['RTY', 'Russell 2000', 'index', 'CME_MINI', 'M2K', 'CME_MINI'],
  ['CL', 'Crude oil', 'energy', 'NYMEX', 'MCL', 'NYMEX'], ['NG', 'Natural gas', 'energy', 'NYMEX', 'MNG', 'NYMEX'], ['RB', 'Gasoline', 'energy', 'NYMEX'], ['HO', 'Heating oil', 'energy', 'NYMEX'],
  ['GC', 'Gold', 'metal', 'COMEX', 'MGC', 'COMEX_MINI'], ['SI', 'Silver', 'metal', 'COMEX', 'SIL', 'COMEX_MINI'], ['HG', 'Copper', 'metal', 'COMEX', 'MHG', 'COMEX_MINI'], ['PL', 'Platinum', 'metal', 'NYMEX'],
  ['ZT', 'US bond 2 years', 'rates', 'CBOT'], ['ZF', 'US bond 5 years', 'rates', 'CBOT'], ['ZN', 'US bond 10 years', 'rates', 'CBOT'], ['ZB', 'US bond 30 years', 'rates', 'CBOT'],
  ['6E', 'Euro', 'fx', 'CME', 'M6E', 'CME'], ['6J', 'Japanese yen', 'fx', 'CME'], ['6B', 'British pound', 'fx', 'CME', 'M6B', 'CME'], ['6A', 'Australian dollar', 'fx', 'CME', 'M6A', 'CME'], ['6C', 'Canadian dollar', 'fx', 'CME'], ['6S', 'Swiss franc', 'fx', 'CME'],
  ['ZC', 'Corn', 'farm', 'CBOT'], ['ZS', 'Soybeans', 'farm', 'CBOT'], ['ZW', 'Wheat', 'farm', 'CBOT'], ['LE', 'Live cattle', 'farm', 'CME'], ['HE', 'Lean hogs', 'farm', 'CME'],
  ['BTC', 'Bitcoin', 'crypto', 'CME', 'MBT', 'CME'], ['ETH', 'Ether', 'crypto', 'CME', 'MET', 'CME'],
];
export const MARKETS = LIST.map(([key, name, group, at, micro, microAt]) => ({ key, name, group, day: OWN[key] || DAY[group], always: group === 'crypto', night: !OWN[key], root: `${at}:${key}`, tv: `${at}:${key}1!`, yahoo: `${key}=F`, point: pointValue(key), micro: micro ? { key: micro, root: `${microAt}:${micro}`, point: pointValue(micro) } : null }));
// 'es' or 'MES' → the market
export const marketOf = (symbol) => { const s = String(symbol || '').toUpperCase(); return MARKETS.find((m) => m.key === s || m.micro?.key === s) || null; };

export const COLUMNS = ['close', 'change_abs', 'change', 'open', 'high', 'low', 'volume', 'average_volume_10d_calc', 'ADR', 'EMA20', 'SMA50', 'SMA200', 'RSI', 'ADX', 'High.1M', 'Low.1M', 'price_52_week_high', 'price_52_week_low', 'close[1]', 'high[1]', 'low[1]', 'open_interest', 'Perf.W', 'Perf.1M', 'minmov', 'pricescale', 'update-time'];
const n = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null), part = (a, b) => (a != null && b > 0 ? a / b : null);

// one row of the futures table → the market's card. A value that is missing stays missing, and what needs it too.
// share: how much of a usual day's volume is done by now (1: the day is over). In the first minutes of a day nothing can be said yet
export function card(m, r, share = 1) {
  const price = n(r.close), change = n(r.change_abs), high = n(r.high), low = n(r.low), normal = n(r.ADR), lines = [n(r.EMA20), n(r.SMA50), n(r.SMA200)], [e, f, t] = lines, whole = price != null && lines.every((x) => x != null);
  const top = n(r['High.1M']), bottom = n(r['Low.1M']), yearTop = n(r.price_52_week_high), yearBottom = n(r.price_52_week_low), before = { high: n(r['high[1]']), low: n(r['low[1]']), close: n(r['close[1]']) }, tick = part(n(r.minmov), n(r.pricescale)), close = (a) => a != null && price != null && normal > 0 && Math.abs(a - price) <= normal / 4;
  return {
    key: m.key, name: m.name, group: m.group, point: m.point, micro: m.micro && { key: m.micro.key, point: m.micro.point }, tick, price, change, pct: n(r.change), open: n(r.open), high, low, before, normal,
    move: part(change, normal), used: high != null && low != null ? part(high - low, normal) : null, volume: n(r.volume), usual: n(r.average_volume_10d_calc), busy: share >= 0.05 ? part(n(r.volume), n(r.average_volume_10d_calc) * share) : null,
    lines: { ema20: e, sma50: f, sma200: t }, trend: !whole ? null : price > e && e > f && f > t ? 'up' : price < e && e < f && f < t ? 'down' : 'mixed', rsi: n(r.RSI), strength: n(r.ADX),
    month: { high: top, low: bottom }, year: { high: yearTop, low: yearBottom }, edge: close(top) ? 'high' : close(bottom) ? 'low' : null, edgeYear: close(yearTop) ? 'high' : close(yearBottom) ? 'low' : null,
    inside: high != null && low != null && before.high != null && before.low != null ? high <= before.high && low >= before.low : null, interest: n(r.open_interest), week: n(r['Perf.W']), lastMonth: n(r['Perf.1M']), at: n(r['update-time']),
  };
}

// The ready-made screeners. Futures are as easy to sell as to buy, so each one looks both ways; `side` says which way a find points.
export const SCREENERS = [
  { key: 'big-move', name: 'Big move', about: 'Moved at least 60% of its normal day since yesterday’s close.', side: (c) => (c.move >= 0.6 ? 'up' : c.move != null && c.move <= -0.6 ? 'down' : null) },
  { key: 'trend', name: 'Strong trend', about: 'Price, 20, 50 and 200-day lines are in order, all up or all down, and the trend strength (ADX) is 20 or more.', side: (c) => (c.strength >= 20 && (c.trend === 'up' || c.trend === 'down') ? c.trend : null) },
  { key: 'edge', name: 'At the month’s edge', about: 'At most a quarter of a normal day away from the highest or lowest price of the month.', side: (c) => ({ high: 'up', low: 'down' })[c.edge] || null },
  { key: 'busy', name: 'Busy', about: 'At least 1.5 times the volume it usually has by this time of the day.', side: (c) => (c.busy >= 1.5 ? (c.change > 0 ? 'up' : 'down') : null) },
  { key: 'inside', name: 'Waiting', about: 'The whole day stayed inside yesterday’s high and low. Often quiet before a move.', side: (c) => (c.inside ? 'flat' : null) },
];
export const findsOf = (cards) => Object.fromEntries(SCREENERS.map((s) => [s.key, cards.filter((c) => s.side(c)).map((c) => ({ key: c.key, side: s.side(c) }))]));
