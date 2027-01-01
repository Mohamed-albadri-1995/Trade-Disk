// Trade-Disk — the futures side of Radar: the list of markets with the ready-made screeners, and one market looked at closely.
// Prices: the free futures table (10 minutes late) and Yahoo's candles of the very contract that is traded now. Both are for
// personal use only, so nothing of this runs in commercial mode.
import * as tradingview from '../providers/tradingview.mjs';
import * as yahoo from '../providers/yahoo.mjs';
import { getMode } from '../core/sources.mjs';
import { COLUMNS, GROUPS, MARKETS, SCREENERS, card, findsOf, marketOf } from '../core/futuresMarkets.mjs';
import { contractOf, dayOf, hoursOf, levelsOf, marketOpen, openAt, opensNext, shareAt, volumeBy } from '../core/futuresDay.mjs';

const DAY = 86400, kept = new Map();      // an answer is kept for a while, so that several pages and the once-a-minute look share it
async function keep(key, ms, make) {
  const k = kept.get(key); if (k && Date.now() - k.at < ms) return k.value; if (kept.size > 200) kept.clear();
  const value = make(); kept.set(key, { at: Date.now(), value }); try { return await value; } catch (e) { kept.delete(key); throw e; }
}
// how the volume of each market spreads over its day, from two months of half-hour candles, looked up twice a day. The candles of the contract
// itself are used where they are complete, as in the Lab: the continuous history of some markets mixes two contracts. The list waits a
// moment for it; a market whose candles are not there yet says nothing about its volume
const spread = (now, own) => keep('spread', 12 * 3600000, async () => {
  const out = new Map(), t = Math.floor(now / 1000), ask = (s) => (s ? yahoo.chart(s, { from: t - 58 * DAY, to: t, interval: '30m' }).then((r) => r.bars, () => []) : []);
  for (let i = 0; i < MARKETS.length; i += 8) await Promise.all(MARKETS.slice(i, i + 8).map(async (m) => { const [front, one] = await Promise.all([ask(m.yahoo), ask(own.get(m.key))]), by = volumeBy(one.length >= 0.9 * front.length ? one : front); if (by) out.set(m.key, by); }));
  if (!out.size) throw new Error('no candles'); return out;
}).catch(() => new Map());
const soon = (p, ms) => { let id; return Promise.race([p, new Promise((ok) => { id = setTimeout(ok, ms, new Map()); })]).finally(() => clearTimeout(id)); };
// the table is ten minutes late, so its volume belongs to that moment. Between two days the last whole day is shown
const shareNow = (by, m, now) => { const t = now / 1000 - 600; return openAt(t) ? shareAt(by.get(m.key), t) ?? 0 : m.always ? 0 : 1; };
const table = (now = Date.now()) => keep('table', 45000, async () => {
  const [rows, single] = await Promise.all([tradingview.futures({ tickers: MARKETS.map((m) => m.tv), columns: COLUMNS }),
    tradingview.futures({ columns: ['root', 'close', 'volume', 'expiration'], filter: [{ left: 'root', operation: 'in_range', right: MARKETS.map((m) => m.root) }, { left: 'volume', operation: 'greater', right: 0 }], range: [0, 600], sort: { sortBy: 'volume', sortOrder: 'desc' } }).catch(() => [])]), at = new Map(rows.map((r) => [r.s, r])), list = MARKETS.filter((m) => at.has(m.tv)).map((m) => [m, contractOf(m, single, card(m, at.get(m.tv)))]), by = await soon(spread(now, new Map(list.map(([m, c]) => [m.key, c?.yahoo]))), 3000);
  return list.map(([m, contract]) => ({ ...card(m, at.get(m.tv), shareNow(by, m, now)), always: m.always, contract }));
});
const allowed = async (sb) => { if (await getMode(sb) !== 'personal') throw new Error('Futures run in Personal mode: their free prices are for personal use.'); };
// open now, or when it opens again; the list goes by the S&P 500
const clock = (now, m = marketOf('ES')) => { const t = now / 1000, open = marketOpen(m, t); return { open, next: open ? null : opensNext(t, m) }; };

// the markets with their contracts, for the Lab's futures test
export async function contracts(sb) { await allowed(sb); return table(); }

export async function board(sb, { now = Date.now() } = {}) {
  await allowed(sb); const markets = await table(now);
  return { markets, groups: GROUPS, screeners: SCREENERS.map(({ key, name, about }) => ({ key, name, about })), finds: findsOf(markets), late: 10, missing: MARKETS.filter((m) => !markets.some((c) => c.key === m.key)).map((m) => m.key), ...clock(now) };
}

// prices on the contract's own steps (Yahoo's 3580.39990234375 is 3580.4)
const bare = (bars, tick) => { const on = (x) => (tick > 0 && x != null ? +(Math.round(x / tick) * tick).toPrecision(12) : x); return bars.map((b) => [b.t, on(b.o ?? b.c), on(b.h), on(b.l), on(b.c), b.v ?? 0]); };
// short candles of ten days, daily ones of a year, and how far the price goes in each hour (hourly candles of two months)
export async function market(sb, symbol, { now = Date.now() } = {}) {
  await allowed(sb); const m = marketOf(symbol); if (!m) throw new Error('this market is not on the list');
  const c = (await table(now)).find((x) => x.key === m.key); if (!c) throw new Error('no prices for this market right now');
  const from = c.contract?.yahoo || m.yahoo, t = Math.floor(now / 1000), ask = (s, o) => yahoo.chart(s, o).then((r) => r.bars), none = () => [];
  const [five, daily, hours] = await Promise.all([keep(`5 ${from}`, 60000, () => ask(from, { from: t - 10 * DAY, to: t, interval: '5m' })).catch(none), keep(`D ${from}`, 600000, () => ask(from, { range: '1y', interval: '1d' })).catch(none),
    keep(`h ${m.key}`, 6 * 3600000, async () => hoursOf(await ask(m.yahoo, { from: t - 58 * DAY, to: t, interval: '60m' }))).catch(none)]);
  return { card: c, group: GROUPS[m.group], day: m.day, bars: bare(five, c.tick), daily: bare(daily, c.tick), levels: levelsOf(five, m.day), hours, source: from, last: five.length ? five.at(-1).t : null, today: dayOf(t), ...clock(now, m) };
}
