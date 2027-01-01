// Trade-Disk — testing a strategy on futures: fetch the candles of each market, run the test (core/lab/futures.mjs), save it
// beside the stock tests as its own kind. Free prices for personal use, so only in Personal mode.
import * as yahoo from '../providers/yahoo.mjs';
import { contracts } from './futures.mjs';
import { GROUPS, MARKETS, marketOf } from '../core/futuresMarkets.mjs';
import { dayOf, newYork } from '../core/futuresDay.mjs';
import { joinContracts, levelSeries, testMarket, turnAround } from '../core/lab/futures.mjs';
import { checkStrategy } from '../core/lab/validate.mjs';
import { explain, primKey } from '../core/lab/evaluate.mjs';
import { runRecord, strategyRef } from '../core/lab/run.mjs';
import { summaryOf } from '../core/lab/summary.mjs';
import { FUTURES_TEMPLATES } from '../core/lab/templates.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; }, DAY = 86400, BACK = 58;
export const FEES = { micro: 0.95, standard: 2.9 };      // one contract, one way, all fees together; about what Tradovate's free plan costs. The user can change it
// crypto has no day of its own and its free candles are a patchwork, so it is not offered here
const TESTED = MARKETS.filter((m) => m.group !== 'crypto');
export const futuresMeta = () => ({
  markets: TESTED.map((m) => ({ key: m.key, name: m.name, group: m.group, day: m.day, point: m.point, micro: m.micro ? { key: m.micro.key, point: m.micro.point } : null })), groups: Object.fromEntries(Object.entries(GROUPS).filter(([k]) => k !== 'crypto')),
  fees: FEES, days: BACK, templates: FUTURES_TEMPLATES.map(({ id, name, side, about, doc }) => ({ id, name, side, about, doc })),
});
// the same strategy the other way round, for the page to show; null when that is impossible
export const turned = (doc) => (doc?.entry ? turnAround(doc) : null);

// 5-minute candles of a market on the price of the contract that is traded now
async function candles(m, c, now, chart) {
  const step = (x) => (c.tick ? +(Math.round(x / c.tick) * c.tick).toPrecision(12) : x), t = Math.floor(now / 1000), ask = async (s) => (await chart(s, { from: t - BACK * DAY, to: t, interval: '5m' })).bars.filter((b) => b.h > b.l || b.v > 0).map((b) => ({ t: b.t, o: step(b.o ?? b.c), h: step(b.h), l: step(b.l), c: step(b.c), v: b.v ?? 0 }));
  const [front, own] = await Promise.all([ask(m.yahoo), c.contract ? ask(c.contract.yahoo).catch(() => []) : []]); return joinContracts(front, own, c.tick);
}
const minutesOf = (x) => { const [, h, m] = /^(\d\d?):(\d\d)$/.exec(String(x || '').trim()) || []; return h == null ? null : +h * 60 + +m; };
const optionsOf = (spec, m, c) => { const micro = spec.size !== 'standard' && m.micro; return { minutes: +spec.interval, hours: spec.hours, window: spec.window, fill: spec.fill, both: spec.both, slip: spec.slip, tick: c.tick, point: micro ? m.micro.point : m.point, fee: micro ? spec.fees.micro : spec.fees.standard, until: spec.until }; };
// the newest day that is over and whose candles have arrived (they come about half an hour late): a day session ends at 16:00 at the
// latest, a whole futures day at 17:00
export function lastWhole(now, hours = 'day') { const t = now / 1000 - 45 * 60, day = dayOf(t), x = newYork(t); if (x.day === day && x.min >= (hours === 'day' ? 16 : 17) * 60) return day; let p = t; while (dayOf(p) === day || dayOf(p) > dayOf(t)) p -= 6 * 3600; return dayOf(p); }

export async function runFutures(sb, uid, body, deps = {}) {
  const now = deps.now ?? Date.now(), chart = deps.chart || yahoo.chart, keys = [...new Set((body.markets || []).map((k) => marketOf(k)?.key).filter((k) => TESTED.some((m) => m.key === k)))]; if (!keys.length) throw new Error('pick at least one market');
  const doc = { ...body.strategy, market: 'futures' }, v = checkStrategy(doc); if (!v.ok) throw new Error('invalid strategy: ' + v.errors.join('; '));
  const pos = (x, d) => (x === '' || x == null || !Number.isFinite(+x) || +x < 0 ? d : +x), win = [minutesOf(body.from), minutesOf(body.to)], hours = ['day', 'full', 'hold'].includes(body.hours) ? body.hours : 'day', whole = lastWhole(now, hours), direction = ['both', 'turned'].includes(body.direction) ? body.direction : 'built';
  const other = direction === 'built' ? null : turnAround(doc); if (direction !== 'built' && !other) throw new Error('this strategy cannot be turned around: it compares a price with a fixed number');
  const spec = {
    kind: 'futures', markets: keys, strategy: direction === 'turned' ? other : doc, both: direction === 'both', direction, interval: ['5', '15', '30'].includes(String(body.interval)) ? String(body.interval) : '5', hours,
    window: win[0] != null && win[1] != null && win[1] > win[0] ? win : null, fill: body.fill === 'close' ? 'close' : 'next_open', size: body.size === 'standard' ? 'standard' : 'micro', fees: { micro: pos(body.fees?.micro, FEES.micro), standard: pos(body.fees?.standard, FEES.standard) }, slip: pos(body.slip, 1), until: whole,
    start: /^\d{4}-\d\d-\d\d$/.test(body.start || '') ? body.start : null, end: /^\d{4}-\d\d-\d\d$/.test(body.end || '') && body.end < whole ? body.end : whole,
  };
  const cards = await (deps.contracts || contracts)(sb), markets = [], trades = []; let alreadyTrue = 0;
  for (let i = 0; i < keys.length; i += 4) await Promise.all(keys.slice(i, i + 4).map(async (k) => {
    const m = marketOf(k), c = cards.find((x) => x.key === k), row = { key: k, name: m.name, contract: c?.contract?.month || null, size: spec.size !== 'standard' && m.micro ? m.micro.key : m.key }; markets.push(row);
    try {
      if (!c) throw new Error('no price right now'); const j = await candles(m, c, now, chart); if (j.patchy) throw new Error('its free prices have too many gaps right now');
      const r = testMarket(m, j.bars, spec.strategy, optionsOf(spec, m, c)), inside = r.trades.filter((t) => (!spec.start || t.day >= spec.start) && t.day <= spec.end), days = [...new Set(r.at.map((x) => x.day))].filter((d) => (!spec.start || d >= spec.start) && d <= spec.end);
      Object.assign(row, { from: days[0] || null, to: days.at(-1) || null, days: days.length, trades: inside.length, changes: j.changes.map((x) => dayOf(x.t)), tick: c.tick }); alreadyTrue += r.alreadyTrue; trades.push(...inside);
    } catch (e) { row.error = String(e.message || e).slice(0, 160); }
  }));
  const good = markets.filter((m) => !m.error); if (!good.length) throw new Error(`no prices for ${keys.join(', ')}: ${markets[0].error}`);
  markets.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)); trades.sort((a, b) => a.entry_ts - b.entry_ts || (a.symbol < b.symbol ? -1 : 1));
  const run = { ...runRecord({ universe: { kind: 'futures', symbols: keys.length, list: keys }, strategy: await strategyRef(sb, spec.strategy), timeframe: `${spec.interval}m`, start: spec.start || good.map((m) => m.from).sort()[0], end: spec.end, provider: 'Yahoo 5-minute candles of the contract traded now', fill: spec.fill, cost: { model: 'contract', fees: spec.fees, slip: spec.slip }, accounting: { mode: 'contract', size: spec.size }, part: 1, parts: 1, complete: good.length === markets.length }), market: 'futures', hours: spec.hours, window: spec.window, direction: spec.direction };
  const name = doc.name || 'Futures test', report = { run, coverage: { markets, alreadyTrue }, summary: summaryOf(trades, { intraday: spec.hours !== 'hold', unit: '$' }) }, id = 'ft-' + now.toString(36) + Math.random().toString(36).slice(2, 5);
  chk(await sb.from('lab_backtest').insert({ owner_id: uid, id, name, status: 'done', spec, report, trades })); return { id, status: 'done', report, trades };
}

// One trade of a finished test on its candles: the futures day it happened on, with the night before and the levels it used.
const LINES = [['night_range.high', 'Night: high'], ['night_range.low', 'Night: low'], ['first_range.high.30', 'First 30 min: high'], ['first_range.low.30', 'First 30 min: low'], ['yesterday.high', 'Yesterday: high'], ['yesterday.low', 'Yesterday: low']];
export async function futuresTrade(sb, run, t, deps = {}) {
  const spec = run.spec, m = marketOf(t.symbol), now = deps.now ?? Date.now(), c = (await (deps.contracts || contracts)(sb)).find((x) => x.key === m.key); if (!c) throw new Error('no price for this market right now');
  const j = await candles(m, c, now, deps.chart || yahoo.chart), o = optionsOf(spec, m, c), r = testMarket(m, j.bars, spec.strategy, o), same = r.trades.find((x) => x.entry_ts === t.entry_ts && x.side === t.side), doc = t.side === (spec.strategy.side || 'long') ? spec.strategy : turnAround(spec.strategy);
  const keep = r.bars.map((b, i) => i).filter((i) => r.at[i].day === t.day), a = keep[0], z = keep.at(-1), bars = a == null ? [] : r.bars.slice(a, z + 1), lv = levelSeries(j.bars, m.day), used = JSON.stringify([doc.entry, doc.exit, doc.risk]), i = j.bars.findIndex((b) => b.t >= t.entry_ts), levels = [];
  for (const [k, label] of LINES) { const [name, sub] = k.split('.'); if (used.includes(`"${name}"`) && Number.isFinite(lv[k]?.[i])) levels.push({ label, price: lv[k][i], sub }); }
  const at = r.bars.findIndex((b) => b.t === t.signal_ts), overlays = {}; for (const [k, v] of r.prims) { const s = JSON.parse(k); if (a != null && !['atr', 'first_range', 'night_range', 'yesterday'].includes(s.name)) overlays[k === primKey({ name: 'vwap' }) ? 'vwap' : `${s.name}_${JSON.stringify(s.params)}`] = v.slice(a, z + 1).map((x) => (Number.isFinite(x) ? +x.toPrecision(10) : null)); }
  return { symbol: m.key, name: m.name, contract: c.contract?.month || null, timeframe: spec.interval, day: t.day, session: m.day, tick: c.tick, group: m.group, provider: run.report?.run?.provider, bars, overlays, levels, trade: t, conditions: at >= 0 && same ? explain(r.bars, doc.entry, at, { prims: r.prims, digits: 8 }) : null, targets: t.targets || [], changed: !same || Math.abs(same.ret - t.ret) > 0.02 * Math.abs(t.ret) + 1, point: o.point };
}
