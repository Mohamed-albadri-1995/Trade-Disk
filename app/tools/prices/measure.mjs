// Price research — one stock at a time: what it cost at the entry minute, its own ruler U, what
// happened next, and the facts the screeners look for. The rules are the evaluation's own; this
// file only feeds them stored prices.
//
// A price at a minute = the open of the first bar that traded in that minute or in the four after it
// (METHOD.validation.late). `late` says how many minutes it waited; 0 = traded in that very minute.
// Nothing within five minutes → the price is missing and stays missing. Past days follow the same rule.
//
// The two kinds of files must agree. A day on which a stock is not in the day file it traded over the counter only: its
// minutes that day are no exchange prices and are not used. And a day file now and then holds a trade that no minute shows
// (a lowest price of $100 on a day whose every minute was above $120): a day's highest or lowest price counts only as far
// as its minutes, or its official close, show it too.
//
// A stock is one share, followed through its names (market.mjs). Its past is told with splits and payouts taken out. A hold
// counts what the holder has in hand: the share, plus what every share received on the way (a payout, a part split off), at
// its price that morning. Nothing is put back into the stock.
import { closeMinute } from '../../core/calendar.mjs';
import { sideBps } from '../../core/costs.mjs';
import { METHOD } from '../../core/evaluation/method.mjs';
import { baseline, intradayWindows, outcome, swingWindows } from '../../core/evaluation/movement.mjs';
import { entryBar, secondsAt } from '../../core/evaluation/time.mjs';
import { heldTrade } from '../../core/evaluation/trade.mjs';
import { safe, unpack } from './store.mjs';

const LATE = METHOD.validation.late, H = METHOD.tracks.swing.horizons, OPEN = 570, FORTH = Math.max(...H), BACK = METHOD.tracks.swing.lookback + FORTH + 1, sum = (a) => a.reduce((x, y) => x + y, 0), avg = (a) => (a.length ? sum(a) / a.length : null);
// the sessions one entry needs: its past, and after it the longest hold that is over by now. A hold that still runs needs nothing yet
export const reach = (i, n) => [Math.max(0, i - BACK), i + Math.max(0, ...H.filter((h) => i + h < n))];
export const COSTS = 'estimated spread and slippage by price and dollars traded (core/costs.mjs), not a quote';

// bars of one share on today's scale, cut into sessions; m = the New York minute. first, last: the entries it is opened for.
// Every name it had in the time they need must have been collected
export function openStock(store, market, t, first = market.sessions.length - 1, last = first) {
  const n = market.sessions.length, s = market.share(t, first), days = new Map(market.sessions.map((d) => [d, []])), lo = reach(first, n)[0], hi = reach(last, n)[1];
  for (const [name, from, to] of s.parts) {
    const a = Math.max(lo, from), z = Math.min(hi, to), had = market.minutes(name).sort((x, y) => (x.from < y.from ? -1 : 1)); if (!had.length && (name === t || Array.from({ length: Math.max(0, z - a + 1) }, (_, k) => a + k).some((k) => market.bar(name, k)))) throw new Error(`${name}: minutes are not collected`); if (!had.length) continue;
    if (a <= z && (had[0].from > market.sessions[a] || had.at(-1).to < market.sessions[z])) throw new Error(`${name}: minutes are collected from ${had[0].from} to ${had.at(-1).to} only`);
    const all = had.flatMap((x) => x.parts.flatMap((p) => unpack(store.read(`parts/${x.file || safe(name)}/${p}`)))); let i = 0;
    for (let k = from; k <= to; k++) {
      const d = market.sessions[k], zero = secondsAt(d, 0), f = s.scale(d), c = s.count(d), bars = days.get(d); while (i < all.length && all[i].t < zero) i++;
      for (; i < all.length && all[i].t < zero + 86400; i++) { const b = all[i]; if (b.o > 0 && b.v > 0) bars.push({ t: b.t, m: (b.t - zero) / 60, o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f, v: b.v / c }); }
    }
  }
  const daily = market.sessions.map((day, k) => {
    const b = market.bar(s.name(k), k), f = s.scale(day); if (!(b && b.c > 0 && b.v > 0)) { days.set(day, []); return { day, close: null }; }
    const close = b.c * f, seen = days.get(day).filter((x) => x.m >= OPEN && x.m < closeMinute(day)), known = seen.length > 0;
    return { day, o: b.o * f, h: known ? Math.min(b.h * f, Math.max(close, ...seen.map((x) => x.h))) : b.h * f, l: known ? Math.max(b.l * f, Math.min(close, ...seen.map((x) => x.l))) : b.l * f, close };
  });
  // regular hours only, like every entry: at 14:00 a half day is over, and its after-hours price is no price for that minute
  const priceAt = (day, minute) => days.get(day)?.find((b) => b.m >= minute && b.m < minute + LATE && b.m < closeMinute(day))?.o ?? null;
  return { t, share: s, days, daily, priceAt, listed: daily.some((d) => d.close > 0), from: lo, scale: s.scale };
}

// what one share of a company that was bought had become by session j: the cash, and the shares received instead at their
// close of that day (at their first opening price if they could not be sold yet). null = not known
function became(market, end, j) {
  if (!end || !(end.k < j)) return null; let v = end.cash;
  for (const [t, n] of end.shares || []) { const k = end.start, at = Math.max(j, k), r = k < market.sessions.length ? market.share(t, k) : null, b = r && at < market.sessions.length ? market.bar(r.name(at), at) : null, p = at > j ? b?.o : b?.c; if (!(p > 0)) return null; v += n * (p * r.count(market.sessions[at]) / r.count(market.sessions[k]) + r.got(market.sessions[k], market.sessions[at])); }
  return v;
}

// What holding to the end gave, after costs. No stop and no target. When the last day of the hold has no price, only what is known counts:
//   the company was bought, and what a share became is known, with its source → the hold ends at that value (paid)
//   anything else → unresolved: never dropped. `atLast` ends it at the last traded price, `worst` loses all that was not in hand yet
function ending({ side, price, steps, costs, at, last, paid, hand }) {
  const t = heldTrade({ side, entry: price, steps, costs, at }); if (t.status !== 'ok' || last) return t;
  const d = side === 'short' ? -1 : 1, gross = (p) => d * (p - price) / price, net = (p) => gross(p) - t.costPct / 100;
  if (paid != null) return { ...t, exit: 'proceeds', price: paid.value, gross: gross(paid.value), net: net(paid.value), proceedsSource: paid.source };
  return { status: 'unresolved', side, entry: price, lastDay: steps.at(-1).day, costPct: t.costPct, atLast: t.net, worst: d > 0 ? net(hand) : null };        // a short has no worst case: its loss has no limit
}

// how many past moves are behind U; short = enough to be used (minHistory), but under nine tenths of what is wanted
const pastOf = (base) => ({ n: base.n, short: base.status === 'short-history' });
export function result(stock, market, entry, { dollarVol }) {
  // on the scale of the entry day: the entry is the price seen that day. A later split changes the later bars, never the entry; a later payout is in hand
  const scale = stock.scale(entry.session), s = stock.share, inHand = (day) => { const f = 1 / (s.count(entry.session) * s.keep(day)), got = s.got(entry.session, day); return (x) => x * f + got; }, seenAs = (b) => ({ ...b, o: b.o / scale, h: b.h / scale, l: b.l / scale, c: b.c / scale }), e = market.index.get(entry.session), bars = (stock.days.get(entry.session) || []).filter((b) => b.m < closeMinute(entry.session)).map(seenAs), first = entryBar(bars, entry), out = { entry: null, horizons: {} };
  const usable = first && first.late < LATE; if (usable) out.entry = { price: first.bar.o, late: first.late };
  const missing = !stock.listed ? 'not-on-an-exchange' : !stock.daily[e]?.close ? 'not-traded-that-day' : !first ? 'no-price-after-entry' : 'no-price-within-5-minutes';
  for (const h of H) {
    if (e + h >= market.sessions.length) { out.horizons[h] = { due: false }; continue; }
    const base = baseline(swingWindows(stock.daily, h, entry, stock.priceAt), { track: 'swing', before: entry.session }), later = stock.daily.slice(e + 1, e + h + 1), complete = usable && later.every((d) => d.close > 0);
    if (!usable) { out.horizons[h] = { due: true, outcome: { status: missing } }; continue; }
    // from the entry on: the minutes of the entry day and its official close, then every later day whole
    const end = stock.daily[e].close / scale, steps = [...bars.slice(first.i).map((b) => ({ o: b.o, h: b.h, l: b.l, c: b.c, at: 0, day: entry.session })), { o: end, h: end, l: end, c: end, at: 0, day: entry.session }, ...later.map((d, k) => ({ ...d, k })).filter((d) => d.close > 0).map(({ k, ...d }) => { const now = inHand(d.day); return { o: now(d.o), h: now(d.h), l: now(d.l), c: now(d.close), at: k + 1, day: d.day }; })], price = first.bar.o;
    const costs = { roundTripPct: 2 * sideBps({ price, dollarVol }) / 100, source: COSTS, borrow: { records: [] } }, gone = !stock.daily.slice(e + h).some((d) => d.close > 0), hand = s.got(entry.session, market.sessions[e + h]), value = became(market, s.end, e + h), paid = value == null ? null : { value: value * s.count(s.end.last) / s.count(entry.session) + s.got(entry.session, s.end.last), source: s.end.source };
    const hold = (side) => ending({ side, price, steps, costs, last: later.at(-1).close > 0, at: { symbol: stock.t, session: entry.session, minute: entry.minute }, paid, hand });
    out.horizons[h] = { due: true, regime: base.regime, past: pastOf(base), outcome: complete ? outcome({ entry: price, steps, complete, base }) : { status: gone ? 'stopped-trading' : 'no-trade-on-a-held-day' }, holds: { long: hold('long'), short: hold('short') } };
  }
  return out;
}

// The same find held for minutes, or until the close of its own day: never overnight, and never mixed with
// the holds of days. Its U comes from the same stock's past days: same time of day, same length, one day each.
// due: false = the day had not enough time left; that is known from the clock alone, not from the price.
const DAY = METHOD.tracks.intraday, firstAt = (b, m) => { let lo = 0, hi = b.length; while (lo < hi) { const k = (lo + hi) >> 1; if (b[k].m < m) lo = k + 1; else hi = k; } return lo; };
export function dayResult(stock, market, entry, { dollarVol }) {
  const scale = stock.scale(entry.session), close = closeMinute(entry.session), e = market.index.get(entry.session), out = {}, bars = (stock.days.get(entry.session) || []).filter((b) => b.m < close).map((b) => ({ ...b, o: b.o / scale, h: b.h / scale, l: b.l / scale, c: b.c / scale })), first = entryBar(bars, entry);
  const missing = !stock.listed ? 'not-on-an-exchange' : !stock.daily[e]?.close ? 'not-traded-that-day' : !first ? 'no-price-after-entry' : first.late >= LATE ? 'no-price-within-5-minutes' : null;
  for (const h of DAY.horizons) {
    if (h !== 'close' && entry.minute + h > close) { out[h] = { due: false }; continue; }
    if (missing) { out[h] = { due: true, outcome: { status: missing } }; continue; }
    const stop = h === 'close' ? close : first.bar.m + h; if (stop > close) { out[h] = { due: true, outcome: { status: 'horizon-incomplete' } }; continue; }
    const past = market.sessions.slice(0, e).map((day) => { const end = closeMinute(day), all = stock.days.get(day) || [], to = Math.min(end, h === 'close' ? end : entry.minute + DAY.bucket + h); return { day, close: end, bars: all.slice(firstAt(all, entry.minute), firstAt(all, to)) }; });
    const base = baseline(intradayWindows(past.map((d) => ({ ...d, bars: d.bars.map((b) => ({ ...b, t: b.m })) })), h, entry, (m) => m), { track: 'intraday', before: entry.session }), price = first.bar.o, steps = bars.slice(first.i).filter((b) => b.m < stop).map((b) => ({ o: b.o, h: b.h, l: b.l, c: b.c, at: b.m - first.bar.m, day: entry.session }));
    const costs = { roundTripPct: 2 * sideBps({ price, dollarVol }) / 100, source: COSTS, borrow: { records: [] } }, hold = (side) => heldTrade({ side, entry: price, steps, costs, at: { symbol: stock.t, session: entry.session, minute: entry.minute } });
    out[h] = { due: true, regime: base.regime, past: pastOf(base), outcome: outcome({ entry: price, steps, complete: true, base }), holds: { long: hold('long'), short: hold('short') } };
  }
  return out;
}

const sma = (a, n) => (a.length >= n ? avg(a.slice(-n)) : null), ema = (a, n) => { if (a.length < 3 * n) return null; const k = 2 / (n + 1); let x = avg(a.slice(0, n)); for (const v of a.slice(n)) x += k * (v - x); return x; };
const vwap = (b) => { const v = sum(b.map((x) => x.v)); return v > 0 ? sum(b.map((x) => x.v * (x.h + x.l + x.c) / 3)) / v : null; }, met = (...c) => (c.some((x) => x == null) ? null : c.every(Boolean) ? 1 : 0), over = (a, b, same = false) => (a == null || b == null ? null : same ? a >= b : a > b);

// The screeners' facts at the moment of the find, from bars that had ended by then. Before the open,
// the day's own figures are those of the last session, as on the screener's page. null = not known.
export function features(stock, market, seen, growth = null) {
  const { day, min } = seen, i = market.sessions.findIndex((d) => d >= day), today = market.sessions[i] === day, live = today && min >= OPEN, regular = (k) => (stock.days.get(market.sessions[k]) || []).filter((b) => b.m >= OPEN && b.m < closeMinute(market.sessions[k]));
  const past = i < 0 ? market.sessions.length : i, k = live ? past : past - 1; if (k < 130) return {};
  const cache = new Map(), reg = (j) => { if (!cache.has(j)) cache.set(j, regular(j)); return cache.get(j); }, now = live ? reg(k).filter((b) => b.m + 1 <= min) : reg(k), volume = (j) => sum(reg(j).map((b) => b.v)), price = now.at(-1)?.c ?? null;
  if (price == null) return {};
  const before = stock.daily.slice(0, k).map((d) => d.close), closes = [...before.slice(-126).filter((x) => x > 0), price], minutes = []; for (let j = k; j >= 0 && minutes.length < 400; j--) minutes.unshift(...(j === k ? now : reg(j)).map((b) => b.c));
  const same = Array.from({ length: 10 }, (_, j) => volume(k - 1 - j)), until = live ? min : 1e9, soFar = Array.from({ length: 10 }, (_, j) => sum(reg(k - 1 - j).filter((b) => b.m + 1 <= until).map((b) => b.v))), v = sum(now.map((b) => b.v)), rel = (a) => (avg(a) > 0 ? v / avg(a) : null);
  const highs = stock.daily.slice(k - 21, k).map((d) => d.h).filter((x) => x > 0), monday = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); }, D = market.sessions[k], from = (test) => { const b = []; for (let j = k - 1; j >= 0 && test(market.sessions[j]); j--) b.unshift(...reg(j)); return [...b, ...now]; };
  const V = vwap(now), five = []; for (let j = minutes.length - 1; j >= 0 && five.length < 75; j -= 5) five.unshift(minutes[j]);
  const pre = today ? stock.days.get(day).filter((b) => b.m < OPEN && b.m + 1 <= min) : [], half = stock.daily[k - 126]?.close;
  return {
    relativeVolume: rel(same), volumeNow: rel(soFar), premarketVolume: today ? sum(pre.map((b) => b.v)) * stock.share.count(day) : null,
    monthHigh: highs.length >= 15 ? met(price >= Math.max(...highs)) : null, stackNow: met(over(sma(minutes, 5), ema(minutes, 9)), over(ema(minutes, 9), ema(minutes, 13)), over(ema(minutes, 13), ema(minutes, 20))),
    trend: met(over(price, sma(closes, 5), true), over(price, V, true), over(price, vwap(from((d) => monday(d) === monday(D)))), over(price, vwap(from((d) => d.slice(0, 7) === D.slice(0, 7))))),
    trendNow: met(over(ema(minutes, 50), ema(minutes, 120)), over(price, ema(minutes, 50), true), over(V, sma(five, 75), true)),
    pullback: met(over(ema(closes, 20), price, true), over(price, sma(closes, 50), true)), sixMonths: half > 0 ? price / half - 1 : null, earningsGrowth: growth,
  };
}
