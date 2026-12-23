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
setClientFactory(() => db);
start(+process.argv[2] || 8799, { scheduler: false });
