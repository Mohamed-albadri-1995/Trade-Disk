// Trade-Disk — how the futures side of Radar says things: prices on a contract's own steps, dollars for one contract,
// longer candles, the average price of the day and the ladder of price levels. Plain JS, tested under Node.
import { dayOf } from '../../core/futuresDay.mjs';

const MINUS = '−', sign = (x) => (x > 0 ? '+' : x < 0 ? MINUS : ''), has = (x) => typeof x === 'number' && Number.isFinite(x);
// how many decimals a step needs: 0.25 → 2, 0.0000005 → 7
export const digits = (tick) => { for (let d = 0; d < 10; d++) { const v = tick * 10 ** d; if (Math.round(v) >= 1 && Math.abs(v - Math.round(v)) < 1e-6) return d; } return 2; };
// c: the market's card. US bonds are written in 32nds: 104.859375 → 104'27.5
export function priceText(x, c, signed = false) {
  if (!has(x)) return '—'; const v = Math.abs(c.tick > 0 ? Math.round(x / c.tick) * c.tick : x), s = signed ? sign(x) : x < 0 ? MINUS : '';
  if (c.group !== 'rates') return s + v.toLocaleString('en-US', { minimumFractionDigits: digits(c.tick), maximumFractionDigits: digits(c.tick) });
  const all = Math.round(v * 256), part = (all % 256) / 8; return `${s}${Math.floor(all / 256)}'${String(Math.floor(part)).padStart(2, '0')}${part % 1 ? String(part % 1).slice(1) : ''}`;
}
export const dollars = (x, signed = false) => { if (!has(x)) return '—'; const v = Math.abs(x), d = v < 20 && v % 1 ? 2 : 0; return `${signed ? sign(x) : x < 0 ? MINUS : ''}$${v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`; };
export const percent = (x) => (has(x) ? `${sign(x)}${Math.abs(x).toFixed(2)}%` : '—');
export const times = (x) => (has(x) ? `${Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0)}×` : '—');
// the contract the dollars are for: the micro one where there is one, if that is chosen
export const sized = (c, size) => (size === 'micro' && c.micro ? { ...c.micro, kind: 'micro' } : { key: c.key, point: c.point, kind: 'standard' });
// the same moment on the clock of whoever looks: 18:00 in New York → '02:00'; nothing when that clock is New York's own
export function yourClock(t) { const d = new Date(t * 1000), at = (timeZone) => d.toLocaleString('en-GB', { ...(timeZone ? { timeZone } : {}), weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }); return at() === at('America/New_York') ? null : at().replace(',', ''); }
export const clockText = (min) => `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;

// what a card can say about a market in two or three words each
export function tagsOf(c) {
  const t = []; if (c.trend === 'up') t.push(['up', 'Trend up']); if (c.trend === 'down') t.push(['down', 'Trend down']);
  const edge = c.edgeYear ? [c.edgeYear, 'year'] : c.edge ? [c.edge, 'month'] : null; if (edge) t.push([edge[0] === 'high' ? 'up' : 'down', `At the ${edge[1]}’s ${edge[0]}`]);
  if (c.busy >= 1.5) t.push(['busy', `Busy ${times(c.busy)}`]); if (c.inside) t.push(['flat', 'Waiting']); return t;
}

// 5-minute candles [t, o, h, l, c, v] → longer ones. New York's clock differs from the world's by whole hours, so the pieces fit
export function longer(bars, minutes) {
  const out = []; for (const [t, o, h, l, c, v] of bars) { const at = Math.floor(t / (minutes * 60)) * minutes * 60, x = out.at(-1); if (x?.t === at) { x.h = Math.max(x.h, h); x.l = Math.min(x.l, l); x.c = c; x.v += v; } else out.push({ t: at, o, h, l, c, v }); } return out;
}
// the average price paid so far that day (VWAP), a new line from 18:00 on, for every candle
export function averageLine(bars) { let day = null, sum = 0, n = 0; return bars.map((b) => { const d = dayOf(b.t); if (d !== day) { const first = day != null; day = d; sum = n = 0; if (first) { sum = ((b.h + b.l + b.c) / 3) * b.v; n = b.v; return null; } } sum += ((b.h + b.l + b.c) / 3) * b.v; n += b.v; return n > 0 ? sum / n : null; }); }
export const meanLine = (bars, k) => { let s = 0; return bars.map((b, i) => { s += b.c - (i >= k ? bars[i - k].c : 0); return i >= k - 1 ? s / k : null; }); };
export const quickLine = (bars, k) => { let e = null; return bars.map((b) => { e = e == null ? b.c : e + (b.c - e) * (2 / (k + 1)); return e; }); };

// how many of the candles belong to the newest day: what a chart opens on
export const ofLastDay = (bars) => { const d = bars.length ? dayOf(bars.at(-1).t) : null; return bars.filter((b) => dayOf(b.t) === d).length; };
// 'Low of the day', 'Low of the week' → 'Low of the day and week'
const joined = (names) => { const out = []; for (const w of ['High of the ', 'Low of the ']) { const l = names.filter((x) => x.startsWith(w)).map((x) => x.slice(w.length)); if (l.length) out.push(w + (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0])); } return [...out, ...names.filter((x) => !/^(High|Low) of the /.test(x))].join(', '); };
// Every level near the price, highest first, with the price itself in its place. Levels at the same price share a line; what is
// more than five normal days away is left out, and so is what lies beyond the eight nearest on each side
export function ladder(c, l) {
  const all = [['High of the year', c.year.high], ['High of the month', c.month.high], ['High of the week', l?.week?.high], ['Day before: high', c.before.high], ['High of the day', c.high], ['Night: high', l?.night?.high], ['First half hour: high', l?.first?.high], ['Average price of the day', l?.average], ['Day before: close', c.before.close], ['20-day line', c.lines.ema20], ['50-day line', c.lines.sma50], ['200-day line', c.lines.sma200],
    ['First half hour: low', l?.first?.low], ['Night: low', l?.night?.low], ['Low of the day', c.low], ['Day before: low', c.before.low], ['Low of the week', l?.week?.low], ['Low of the month', c.month.low], ['Low of the year', c.year.low]].filter(([, p]) => has(p) && (!(c.normal > 0) || Math.abs(p - c.price) <= 5 * c.normal)).map(([name, p]) => [name, c.tick > 0 ? Math.round(p / c.tick) * c.tick : p]);
  const rows = []; for (const [name, price] of all) { const same = rows.find((r) => Math.abs(r.price - price) < (c.tick || 1e-9) / 2); if (same) same.names.push(name); else rows.push({ names: [name], price, away: price - c.price }); }
  rows.sort((a, b) => b.price - a.price); const say = (r) => ({ ...r, name: joined(r.names) });
  return [...rows.filter((r) => r.away > 0).slice(-8).map(say), { now: true, price: c.price, away: 0 }, ...rows.filter((r) => r.away <= 0).slice(0, 8).map(say)];
}
