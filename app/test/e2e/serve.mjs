// Browser-test harness: the real server and the real Radar code, with an in-memory
// database in place of Supabase, so the app can be driven in a browser without an
// account and without touching the hosted project. Market data (TradingView, Yahoo) is
// live. Usage: node test/e2e/serve.mjs [port]   (build the front end first)
import { start, setClientFactory } from '../../server.mjs';
import { fakeDb } from '../helpers.mjs';
import { buildAnalysis } from '../../core/analysis.mjs';

const db = fakeDb({ app_setting: [{ key: 'mode', value: 'personal' }], profile: [{ id: 'e2e-user', role: 'owner' }] });
// made-up outcomes so the Results screen has something to draw (never real results)
const wobble = (i, k) => Math.sin(i * 12.9898 + k * 78.233) * 1.5;
const bars = Array.from({ length: 78 }, (_, i) => ({ t: 1796135400 + i * 300, o: 100 + i / 10, h: 101 + i / 10, l: 99 + i / 10, c: 100.5 + i / 10, v: 1000 * i }));
db.tables.radar_register = Array.from({ length: 60 }, (_, i) => ({ owner_id: 'e2e-user', day: '2026-12-01', screener: 'volume-surges', ticker: 'T' + i, sym: 'NYSE:T' + i, live: true, first_seen: '2026-12-01T14:46:20Z', last_live: '2026-12-01T15:46:20Z', updated_at: '2026-12-01T15:46:20Z',
  card: { t: 'T' + i, n: 'A Company With A Rather Long Name Incorporated', ex: 'NYSE', p: 12.5, c: i % 2 ? -3.2 : 14.75, abs: 1.6, s: 71, r: 12.34, adr: 6.2, cap: '1.5B', sec: 'Pharmaceuticals: Major', tags: ['High RVOL', 'Big Move'], news: true, cs: false, mark: 'T', color: '' } }));
db.tables.radar_snapshot_label = [{ owner_id: 'e2e-user', day: '2026-12-01', ticker: 'T0', open: 100, high: 109, low: 99, close: 108.2, bars, computed_at: '2026-12-01T21:06:00Z' }];
db.tables.radar_snapshot_label.push({ ...db.tables.radar_snapshot_label[0], ticker: 'SPY' });
db.tables.radar_snapshot = Array.from({ length: 12 }, (_, i) => ({ owner_id: 'e2e-user', day: '2026-12-01', screener: 'volume-surges', ticker: 'T0', live: true, taken_at: `2026-12-01T${15 + Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, '0')}:00Z`, card: { ...db.tables.radar_register[0].card, p: 12 + i / 10 } }));
db.tables.radar_snapshot_facts = [{ owner_id: 'e2e-user', day: '2026-12-01', ticker: 'T0', taken_at: '2026-12-01T14:46:20Z', analysis: await buildAnalysis('AAPL', { scan: { sec: 'Phones' } }) }];
db.rpc = async (name) => ({ error: null, data: name === 'radar_storage_mb' ? 415.5 : name === 'radar_register_index' ? [['now', 'trend-leaders', '2026-12-01', 1], ['now', 'volume-surges', '2026-12-01', 1], ['old', 'big-move', '2026-10-16', 2], ['old', 'gap-volume', '2026-08-04', 1], ['old', 'vwap-reclaim-mirror', '2026-08-04', 1]] : [['trend-leaders', 0.9], ['ma-stack-breakout', 0], ['volume-surges', -1.4]].flatMap(([key, edge], s) =>
  Array.from({ length: 90 }, (_, i) => [`2026-1${i % 2}-${String(1 + (i % 28)).padStart(2, '0')}`, key, 'T' + i, 100, 100 + edge + wobble(i, s), 103, 98, 2, 500, 500.5])) });
const weekdays = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2026, 8, 7 + i))).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10));
db.tables.radar_signal_outcome = [['trend-leaders', 1.4], ['volume-surges', -1.5], ['growth-pullback', 0.1]].flatMap(([screener, edge], s) => weekdays.flatMap((day, i) => [0, 1].map((k) => {
  const x = edge + wobble(i * 2 + k, s), hold = (h) => ({ r: x + h / 10, up: 4 + h / 5, dn: -3 - h / 8, du: Math.ceil(h / 2), dd: 1, spy: h / 20, sec: h / 25 });
  return { owner_id: 'e2e-user', day, screener, ticker: `T${i}${k}`, rules: null, through: '2026-12-22', complete: false, o: { e: 50, m: 581, cost: 0.12, atr: 3, d: { r: x, up: Math.max(x, 0) + 2, dn: Math.min(x, 0) - 1, tu: 45, td: 80, spy: 0.1, pu: [5, 45, null], pd: [60, null] }, up: [0.05, 0.4, 2, 6, null], dn: [0.2, 3, null, null], h: Object.fromEntries([1, 5, 10, 20].filter((h) => i + h < weekdays.length).map((h) => ['d' + h, hold(h)])) } };
})));
// the user's own screener, built yesterday, with its first finds (made up)
db.tables.radar_screener = [{ owner_id: 'e2e-user', id: 'mine-1', kind: 'custom', name: 'My First Screener', description: 'Made in the builder', conditions: [{ metric: 'Close', operator: '>', mode: 'value', timeframe: 'Daily', value: '20' }], windows: [{ id: 'w1', session: 'Regular session', start: '09:45', end: '10:00', every: 5 }], timezone: 'America/New_York', sort: 0, updated_at: '2026-11-30T12:00:00Z' },
  { owner_id: 'e2e-user', id: 'volume-surges', kind: 'builtin', name: 'Volume Surges', conditions: [], windows: [{ id: 'w2', session: 'Regular session', start: '09:00', end: '16:00', every: 5 }], timezone: 'America/New_York', sort: 0, updated_at: '2026-11-14T12:00:00Z' }];
db.tables.radar_register.push(...['AAPL', 'MSFT', 'NVDA'].flatMap((ticker) => ['2026-12-01', '2026-12-08'].map((day) => ({ ...db.tables.radar_register[0], screener: 'mine-1', ticker, day, first_seen: `${day}T14:46:20Z`, rules: 'abc' }))));
db.tables.radar_snapshot_label.push(...['AAPL', 'MSFT', 'NVDA'].flatMap((ticker, k) => ['2026-12-01', '2026-12-08'].map((day, d) => ({ owner_id: 'e2e-user', day, ticker, bars: Array.from({ length: 78 }, (_, i) => { const p = 100 + 4 * Math.sin(i / 6 + k + d); return { t: Date.parse(`${day}T14:30:00Z`) / 1000 + i * 300, o: p, h: p + 0.5, l: p - 0.5, c: p + 0.1, v: 1000 }; }) }))));
// one it only matched when Radar was opened, at 13:24: no find of its own times
db.tables.radar_register.push({ ...db.tables.radar_register.at(-1), ticker: 'AMD', day: '2026-12-01', first_seen: '2026-12-01T18:24:41Z', last_live: '2026-12-01T18:24:41Z' });
db.tables.radar_snapshot_label.push({ ...db.tables.radar_snapshot_label.find((r) => r.ticker === 'MSFT' && r.day === '2026-12-01'), ticker: 'AMD' });
const rpc = db.rpc; db.rpc = async (name, a) => { const r = await rpc(name, a); if (name === 'radar_register_index') r.data = [...r.data, ['now', 'mine-1', '2026-12-01', 4], ['now', 'mine-1', '2026-12-08', 3]]; return r; };
setClientFactory(() => db);
start(+process.argv[2] || 8799, { scheduler: false });
