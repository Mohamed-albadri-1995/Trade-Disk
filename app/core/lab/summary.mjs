// Trade-Disk — one summary for every kind of test, worked out from the stored trades, so a
// daily and a minute test (and an old one) can be read and compared with the same meanings.
// Every trade counts once at the same size, after costs. This is not an account result.
import { checkPeriod } from './report.mjs';

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const day = (ts) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// one shape for a daily and a minute trade row
export const plain = (t) => ({
  symbol: t.symbol || t.ticker, side: t.side, ts: t.entry_ts ?? Date.parse(`${t.day}T14:30:00Z`) / 1000, day: t.day || day(t.entry_ts), out: t.exit_ts ?? null, clock: t.entryEt || null,
  ret: +t.ret, r: t.r ?? null, cost: t.cost ?? 0, reason: t.reason, held: t.bars_held ?? t.barsHeld ?? null, mfe: t.mfe ?? null, mae: t.mae ?? null, spy: t.spy ?? null,
});
function maxDrop(vals) { let s = 0, top = 0, d = 0; for (const v of vals) { s += v; top = Math.max(top, s); d = Math.max(d, top - s); } return d; }
const table = (list, key) => { const m = new Map(); for (const t of list) { const k = key(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); } return [...m].map(([k, l]) => ({ key: k, trades: l.length, avg: r2(mean(l.map((t) => t.ret))), total: r2(l.reduce((a, t) => a + t.ret, 0)), winRate: Math.round(100 * l.filter((t) => t.ret > 0).length / l.length) })); };

// unit '$': the trades carry dollars for one contract instead of percent (futures)
export function summaryOf(rows, { intraday = false, unit = '%' } = {}) {
  const all = (rows || []).map(plain).sort((a, b) => a.ts - b.ts);
  // in a minute test an open position is sold at the close: a finished trade
  const open = intraday ? [] : all.filter((t) => t.reason === 'open'), list = intraday ? all : all.filter((t) => t.reason !== 'open'), n = list.length;
  const base = { ...(unit === '$' ? { unit } : {}), basis: unit === '$' ? 'Every trade with one contract, after costs. Not an account result.' : 'Every trade at the same size, after costs. Not an account result.', trades: n, open: open.length, openAvg: r2(mean(open.map((t) => t.ret))) };
  if (!n) return { ...base, days: 0, symbols: 0, verdict: { label: 'No trades', why: ['The strategy never bought anything in this test.'] } };
  const rets = list.map((t) => t.ret), rs = list.filter((t) => t.r != null).map((t) => t.r), avg = mean(rets), cost = mean(list.map((t) => t.cost));
  const win = list.filter((t) => t.ret > 0), loss = list.filter((t) => t.ret < 0), up = win.reduce((a, t) => a + t.ret, 0), down = -loss.reduce((a, t) => a + t.ret, 0);
  // days, not trades, are the independent evidence: ten trades on one wild morning are one event
  const byDay = table(list, (t) => t.day).map((d) => d.total / d.trades), dm = mean(byDay), sd = byDay.length > 1 ? Math.sqrt(byDay.reduce((a, x) => a + (x - dm) ** 2, 0) / (byDay.length - 1)) : null, dayT = sd ? dm / (sd / Math.sqrt(byDay.length)) : null;
  const t0 = list[0].ts, span = Math.max(1, list.at(-1).ts - t0), blocks = [0, 1, 2, 3].map((k) => { const l = list.filter((t) => Math.min(3, Math.floor(4 * (t.ts - t0) / span)) === k); return { from: day(t0 + span * k / 4), to: day(t0 + span * (k + 1) / 4), trades: l.length, avg: r2(mean(l.map((t) => t.ret))) }; });
  const symbols = table(list, (t) => t.symbol).sort((a, b) => b.total - a.total), check = checkPeriod(list, (t) => t.ts, (t) => t.ret), withSpy = list.filter((t) => t.spy != null);
  const topK = Math.max(1, Math.round(n * 0.05)), rest = [...rets].sort((a, b) => b - a).slice(topK);
  const out = {
    ...base, days: byDay.length, symbols: symbols.length, from: list[0].day, to: list.at(-1).day,
    winRate: r2(100 * win.length / n), avg: r2(avg), median: r2(median(rets)), avgR: rs.length ? r2(mean(rs)) : null, totalR: rs.length ? r2(rs.reduce((a, b) => a + b, 0)) : null,
    profitFactor: down > 0 ? r2(up / down) : null, avgWin: r2(mean(win.map((t) => t.ret))), avgLoss: r2(mean(loss.map((t) => t.ret))), best: r2(Math.max(...rets)), worst: r2(Math.min(...rets)),
    drop: r2(maxDrop(rets)), dropR: rs.length === n ? r2(maxDrop(rs)) : null, dayT: r2(dayT), held: r2(mean(list.filter((t) => t.held != null).map((t) => t.held))),
    cost: { avg: r2(cost), none: r2(avg + cost), double: r2(avg - cost), triple: r2(avg - 2 * cost) },
    spy: withSpy.length ? { trades: withSpy.length, avg: r2(mean(withSpy.map((t) => t.spy))), beat: r2(mean(withSpy.map((t) => t.ret - t.spy))) } : null,
    withoutBest: rest.length ? { removed: topK, avg: r2(mean(rest)) } : null, blocks, check,
    move: list.some((t) => t.mfe != null) ? { winnersWent: r2(median(win.filter((t) => t.mae != null).map((t) => t.mae))), losersWent: r2(median(loss.filter((t) => t.mfe != null).map((t) => t.mfe))), bestSeen: r2(median(list.filter((t) => t.mfe != null).map((t) => t.mfe))) } : null,
    tables: { symbols: symbols.length > 40 ? [...symbols.slice(0, 20), ...symbols.slice(-20)] : symbols, months: table(list, (t) => t.day.slice(0, 7)), weekdays: table(list, (t) => WD[new Date(t.day + 'T12:00:00Z').getUTCDay()]).sort((a, b) => WD.indexOf(a.key) - WD.indexOf(b.key)), hours: intraday ? table(list.filter((t) => t.clock), (t) => t.clock.slice(0, 2) + ':00').sort((a, b) => (a.key < b.key ? -1 : 1)) : [], reasons: table(list, (t) => (intraday && t.reason === 'open' ? 'market close' : t.reason)) },
  };
  return { ...out, verdict: verdictOf(out) };
}

// Plain words, never "proven": one test cannot prove anything.
function verdictOf(s) {
  const why = [];
  if (s.trades < 30) why.push(`Only ${s.trades} trade${s.trades === 1 ? '' : 's'}. Wait for at least 30.`);
  if (s.days < 20) why.push(`Trades on only ${s.days} day${s.days === 1 ? '' : 's'}. Wait for at least 20.`);
  if (why.length) return { label: 'Too early to say', tone: 'wait', why };
  if (s.avg <= 0) return { label: 'Lost money', tone: 'bad', why: [`An average of ${s.unit === '$' ? `${s.avg < 0 ? '−' : ''}$${Math.abs(s.avg).toFixed(2)}` : `${s.avg}%`} a trade after costs.`] };
  if (s.check?.verdict === 'failed') why.push('It made money at first but not in the last part of the period.');
  if (s.dayT == null || s.dayT < 2) why.push('The gain is small compared with how much days differ. It could be luck.');
  if (s.cost.double <= 0) why.push('It stops making money if trading costs are twice the estimate.');
  if (s.withoutBest && s.withoutBest.avg <= 0) why.push(`Without its best ${s.withoutBest.removed} trade${s.withoutBest.removed === 1 ? '' : 's'}, it loses.`);
  if (s.blocks.filter((b) => b.trades && b.avg > 0).length < 3) why.push('It made money in fewer than 3 of the 4 parts of the period.');
  return why.length ? { label: 'Made money, but weak', tone: 'mixed', why } : { label: 'Worth following', tone: 'good', why: ['It made money after costs, in most parts of the period, and in the last part. Watch it on new days before you trust it.'] };
}
