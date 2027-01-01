// Trade-Disk — one futures market looked at closely: which contract is traded now, its days, its price levels and its
// hours. Pure. A futures day runs from 18:00 in the evening before to 17:00, New York time; what is traded on a weekend
// or a holiday belongs to the next market day, as at the exchange.
import { MARKET_HOLIDAYS, parts } from './calendar.mjs';

const next = (d) => new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10), weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const off = (d) => weekday(d) % 6 === 0 || MARKET_HOLIDAYS.has(d), seen = new Map();
// the New York clock of a moment in seconds; each hour is asked once
export function newYork(t) {
  const h = Math.floor(t / 3600); let p = seen.get(h);
  if (!p) { const x = parts('America/New_York', new Date(h * 3600000)); p = { day: x.date, min: x.hh * 60 }; if (seen.size > 20000) seen.clear(); seen.set(h, p); }
  return { day: p.day, min: p.min + Math.floor((t % 3600) / 60) };
}
export function dayOf(t) { const { day, min } = newYork(t); let d = min >= 1020 ? next(day) : day; while (off(d)) d = next(d); return d; }

// Is anything traded right now, and if not, when does it open again? New Year, Good Friday and Christmas are closed; on other holidays
// the market closes early. Crypto never closes and is not asked.
const closedAllDay = (d) => MARKET_HOLIDAYS.has(d) && (/-01-01$|-12-2[456]$/.test(d) || (weekday(d) === 5 && /-0[34]-/.test(d)));
export function openAt(t) {
  const { day, min } = newYork(t), w = weekday(day); if (w === 6 || (min >= 1020 && min < 1080)) return false;
  const eve = min >= 1080; return eve ? w !== 5 && !closedAllDay(next(day)) : w !== 0 && !closedAllDay(day);
}
export function opensNext(t) { let x = Math.ceil(t / 1800) * 1800; for (let i = 0; i < 48 * 8 && !openAt(x); i++) x += 1800; return x; }

const MONTHS = 'FGHJKMNQUVXZ', NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], YAHOO = { CME: 'CME', CME_MINI: 'CME', CBOT: 'CBT', CBOT_MINI: 'CBT', NYMEX: 'NYM', COMEX: 'CMX' };
// The contract behind the market's price: rows are the single contracts of the table ({ s: 'CME_MINI:ESH2027', root, close, volume, expiration }).
// It is the one with the same price and the same volume. moved: another one is traded more by now (the change to the next contract)
export function contractOf(m, rows, card) {
  const list = rows.filter((r) => r.root === m.root && r.expiration).sort((a, b) => (b.volume || 0) - (a.volume || 0)), one = list.find((r) => r.close === card.price && r.volume === card.volume) || list[0]; if (!one) return null;
  const say = (r) => { const [, at, letter, year] = /^(\w+):.+([FGHJKMNQUVXZ])(\d{4})$/.exec(r.s) || []; return letter ? { letter: `${letter}${year.slice(3)}`, month: `${NAMES[MONTHS.indexOf(letter)]} ${year}`, last: String(r.expiration).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), yahoo: `${m.key}${letter}${year.slice(2)}.${YAHOO[at]}` } : null; };
  return { ...say(one), moved: list[0] !== one && list[0].volume > one.volume ? say(list[0]) : null };
}

const top = (b) => b.reduce((a, x) => Math.max(a, x.h), -Infinity), bottom = (b) => b.reduce((a, x) => Math.min(a, x.l), Infinity), pair = (b) => (b.length ? { high: top(b), low: bottom(b) } : null);
// The levels of the newest futures day in the 5-minute candles. Only what those candles hold: no night yet, no first half hour yet → null
export function levelsOf(bars, [from, to]) {
  if (!bars.length) return null; const day = dayOf(bars.at(-1).t), list = bars.filter((b) => dayOf(b.t) === day), at = (b) => { const x = newYork(b.t); return x.day === day ? x.min : x.min - 1440; }, inside = (a, z) => list.filter((b) => { const k = at(b); return k >= a && k < z; });
  const open = inside(from, from + 30), last = at(list.at(-1)), all = list.reduce((a, b) => [a[0] + ((b.h + b.l + b.c) / 3) * (b.v || 0), a[1] + (b.v || 0)], [0, 0]), monday = (d) => { let x = d; while (weekday(x) !== 1) x = new Date(Date.parse(`${x}T12:00:00Z`) - 86400000).toISOString().slice(0, 10); return x; };
  return { day, night: pair(inside(-Infinity, from)), first: last >= from + 25 ? pair(open) : null, day_: pair(inside(from, to)), average: all[1] > 0 ? all[0] / all[1] : null, week: pair(bars.filter((b) => dayOf(b.t) >= monday(day))) };
}

// How far the price moves in each hour of the day, on average: hourly candles → [{ hour, move, days }]. An hour seen on fewer than ten days is left out
export function hoursOf(bars) {
  const by = new Map(); for (const b of bars) { if (!(b.v > 0 || b.h > b.l)) continue; const h = Math.floor(newYork(b.t).min / 60), x = by.get(h) || [0, 0]; by.set(h, [x[0] + b.h - b.l, x[1] + 1]); }
  return [...Array(24).keys()].map((i) => (i + 18) % 24).filter((h) => by.get(h)?.[1] >= 10).map((h) => ({ hour: h, move: by.get(h)[0] / by.get(h)[1], days: by.get(h)[1] }));
}
