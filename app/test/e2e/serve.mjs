// Browser-test harness: the real server and the real Radar code, with an in-memory
// database in place of Supabase, so the app can be driven in a browser without an
// account and without touching the hosted project. Market data (TradingView, Yahoo) is
// live. Usage: node test/e2e/serve.mjs [port]   (build the front end first)
import { start, setClientFactory } from '../../server.mjs';
import { fakeDb } from '../helpers.mjs';

const db = fakeDb({ app_setting: [{ key: 'mode', value: 'personal' }], profile: [{ id: 'e2e-user', role: 'owner' }] });
// made-up outcomes so the Results screen has something to draw (never real results)
const wobble = (i, k) => Math.sin(i * 12.9898 + k * 78.233) * 1.5;
db.rpc = async (name) => ({ error: null, data: name === 'radar_storage_mb' ? 415.5 : name === 'radar_register_index' ? [['now', 'trend-leaders', '2026-12-01', 1], ['now', 'volume-surges', '2026-12-01', 1], ['old', 'big-move', '2026-10-16', 2], ['old', 'gap-volume', '2026-08-04', 1], ['old', 'vwap-reclaim-mirror', '2026-08-04', 1]] : [['trend-leaders', 0.9], ['ma-stack-breakout', 0], ['volume-surges', -1.4]].flatMap(([key, edge], s) =>
  Array.from({ length: 90 }, (_, i) => [`2026-1${i % 2}-${String(1 + (i % 28)).padStart(2, '0')}`, key, 'T' + i, 100, 100 + edge + wobble(i, s), 103, 98, 2, 500, 500.5])) });
setClientFactory(() => db);
start(+process.argv[2] || 8799, { scheduler: false });
