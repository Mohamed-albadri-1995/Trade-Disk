// Trade-Disk — one stock's candles for one day, from the same places a minute test reads: the
// Polygon cache, then the 5-minute prices Radar saves, and for a recent day that is in neither,
// Yahoo. Market hours only. The answer says where the prices came from.
import * as yahoo from '../../providers/yahoo.mjs';
import { closeMinute, parts } from '../calendar.mjs';
export function joinBars(bars, n) {
  if (n === 1) return bars;
  const out = new Map();
  for (const b of bars) { const k = Math.floor(b.t / (n * 300)) * n * 300, x = out.get(k); if (!x) out.set(k, { ...b, t: k }); else { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; x.v = (x.v || 0) + (b.v || 0); } }
  return [...out.values()];
}
const real = (bars) => (bars || []).filter((b) => b.c != null && (b.v > 0 || b.h > b.l));
const clock = (t) => { const p = parts('America/New_York', new Date(t * 1000)); return { day: p.date, min: p.hh * 60 + p.mm }; };
export async function stockDay(sb, ticker, day, tf, { chart = yahoo.chart } = {}) {
  const get = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data?.[0]?.bars; };
  let bars = await get(sb.from('polygon_bars').select('bars').eq('ticker', ticker).eq('day', day).eq('interval', String(tf)).limit(1));
  if (bars?.length) return { bars: bars.filter((b) => clock(b.t).min < closeMinute(day)), provider: 'Polygon' };
  if (+tf === 1) throw new Error('1-minute candles are only kept for days you already tested. Run the 1-minute test first, or look at 5-minute candles');
  bars = real(await get(sb.from('radar_snapshot_label').select('bars').eq('ticker', ticker).eq('day', day).limit(1)));
  let provider = 'Radar’s saved 5-minute prices';
  if (!bars.length) { bars = real((await chart(ticker, { range: '60d', interval: '5m' })).bars).filter((b) => { const c = clock(b.t); return c.day === day && c.min >= 570 && c.min < closeMinute(day); }); provider = 'Yahoo 5-minute prices'; }
  if (!bars.length) throw new Error(`there are no ${tf}-minute prices for ${ticker} on ${day}`);
  return { bars: joinBars(bars, +tf / 5), provider };
}
