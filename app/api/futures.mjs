// Trade-Disk — the futures side of Radar: the list of markets with the ready-made screeners, and one market looked at closely.
// Prices: the free futures table (10 minutes late) and Yahoo's candles of the very contract that is traded now. Both are for
// personal use only, so nothing of this runs in commercial mode.
import * as tradingview from '../providers/tradingview.mjs';
import * as yahoo from '../providers/yahoo.mjs';
import { getMode } from '../core/sources.mjs';
import { COLUMNS, GROUPS, MARKETS, SCREENERS, card, findsOf, marketOf } from '../core/futuresMarkets.mjs';
import { contractOf, dayOf, hoursOf, levelsOf, openAt, opensNext } from '../core/futuresDay.mjs';

const kept = new Map();      // an answer is kept for a while, so that several pages and the once-a-minute look share it
async function keep(key, ms, make) {
  const k = kept.get(key); if (k && Date.now() - k.at < ms) return k.value; if (kept.size > 200) kept.clear();
  const value = make(); kept.set(key, { at: Date.now(), value }); try { return await value; } catch (e) { kept.delete(key); throw e; }
}
const table = () => keep('table', 45000, async () => {
  const [rows, single] = await Promise.all([tradingview.futures({ tickers: MARKETS.map((m) => m.tv), columns: COLUMNS }),
    tradingview.futures({ columns: ['root', 'close', 'volume', 'expiration'], filter: [{ left: 'root', operation: 'in_range', right: MARKETS.map((m) => m.root) }, { left: 'volume', operation: 'greater', right: 0 }], range: [0, 600], sort: { sortBy: 'volume', sortOrder: 'desc' } }).catch(() => [])]), by = new Map(rows.map((r) => [r.s, r]));
  return MARKETS.filter((m) => by.has(m.tv)).map((m) => { const c = card(m, by.get(m.tv)); return { ...c, contract: contractOf(m, single, c) }; });
});
const allowed = async (sb) => { if (await getMode(sb) !== 'personal') throw new Error('Futures run in Personal mode: their free prices are for personal use.'); };
const clock = (now) => { const t = now / 1000, open = openAt(t); return { open, next: open ? null : opensNext(t) }; };

// the markets with their contracts, for the Lab's futures test
export async function contracts(sb) { await allowed(sb); return table(); }

export async function board(sb, { now = Date.now() } = {}) {
  await allowed(sb); const markets = await table();
  return { markets, groups: GROUPS, screeners: SCREENERS.map(({ key, name, about }) => ({ key, name, about })), finds: findsOf(markets), late: 10, missing: MARKETS.filter((m) => !markets.some((c) => c.key === m.key)).map((m) => m.key), ...clock(now) };
}

// prices on the contract's own steps (Yahoo's 3580.39990234375 is 3580.4)
const bare = (bars, tick) => { const on = (x) => (tick > 0 && x != null ? +(Math.round(x / tick) * tick).toPrecision(10) : x); return bars.map((b) => [b.t, on(b.o ?? b.c), on(b.h), on(b.l), on(b.c), b.v ?? 0]); }, DAY = 86400;
// short candles of ten days, daily ones of a year, and how far the price goes in each hour (hourly candles of two months)
export async function market(sb, symbol, { now = Date.now() } = {}) {
  await allowed(sb); const m = marketOf(symbol); if (!m) throw new Error('this market is not on the list');
  const c = (await table()).find((x) => x.key === m.key); if (!c) throw new Error('no prices for this market right now');
  const from = c.contract?.yahoo || m.yahoo, t = Math.floor(now / 1000), ask = (s, o) => yahoo.chart(s, o).then((r) => r.bars), none = () => [];
  const [five, daily, hours] = await Promise.all([keep(`5 ${from}`, 60000, () => ask(from, { from: t - 10 * DAY, to: t, interval: '5m' })).catch(none), keep(`D ${from}`, 600000, () => ask(from, { range: '1y', interval: '1d' })).catch(none),
    keep(`h ${m.key}`, 6 * 3600000, async () => hoursOf(await ask(m.yahoo, { from: t - 58 * DAY, to: t, interval: '60m' }))).catch(none)]);
  return { card: c, group: GROUPS[m.group], day: m.day, bars: bare(five, c.tick), daily: bare(daily, c.tick), levels: levelsOf(five, m.day), hours, source: from, last: five.length ? five.at(-1).t : null, today: dayOf(t), ...clock(now) };
}
