// Trade-Disk — TradeLab API client. One origin: the Node server serves this app
// and its /api routes. Every request carries the signed-in user's token, so the
// server serves and writes only this account's strategies and backtests.
import { authHeader } from './auth.js';

async function j(path, opts = {}) {
  const auth = await authHeader();
  const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), ...auth } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `${opts?.method || 'GET'} ${path} → ${res.status}`);
  return body;
}
const post = (path, data) => j(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const del = (path) => j(path, { method: 'DELETE' }), e = encodeURIComponent;

export const api = {
  meta: () => j('/api/lab/meta'),
  preview: (symbol, strategy, opts) => post('/api/lab/preview', { symbol, strategy, opts }),
  validate: (strategy, timeframe) => post('/api/lab/validate', { strategy, timeframe }),
  // strategies (per account, a new version on every save)
  strategies: () => j('/api/lab/strategies'),
  strategy: (id) => j(`/api/lab/strategies/${e(id)}`),
  saveStrategy: (doc, id, note) => post('/api/lab/strategies', { doc, id, note }),
  versions: (id) => j(`/api/lab/strategies/${e(id)}/versions`),
  deleteStrategy: (id) => del(`/api/lab/strategies/${e(id)}`),
  restoreStrategy: (id) => post(`/api/lab/strategies/${e(id)}/restore`, {}),
  // tests
  backtest: (spec) => post('/api/lab/backtest', spec),
  runFutures: (spec) => post('/api/lab/futures', spec),
  backtests: () => j('/api/lab/backtests'),
  getBacktest: (id) => j(`/api/lab/backtests/${e(id)}`),
  tradeChart: (id, i) => j(`/api/lab/backtests/${e(id)}/trade/${i}`),
  deleteBacktest: (id) => del(`/api/lab/backtests/${e(id)}`),
  compare: (ids) => j(`/api/lab/compare?ids=${ids.map(e).join(',')}`),
  intradayKey: () => j('/api/intraday/key'),
  saveIntradayKey: (key) => post('/api/intraday/key', { key }),
  intradayScreens: () => j('/api/intraday/screens'),
  runIntraday: (spec) => post('/api/intraday/run', spec),
  // Playbooks
  playbooks: () => j('/api/lab/playbooks'),
  playbook: (id) => j(`/api/lab/playbooks/${e(id)}`),
  createPlaybook: (b) => post('/api/lab/playbooks', b),
  updatePlaybook: (id, b) => post(`/api/lab/playbooks/${e(id)}`, b),
  deletePlaybook: (id) => del(`/api/lab/playbooks/${e(id)}`),
  // the real qp library (Python qp-compute service, via our token-guarded proxy)
  primitives: () => j('/api/lab/primitives'),
  compute: (bars, overlays) => post('/api/lab/compute', { bars, overlays }),
  // register browser (a screener's picks by day) + bars for the qp chart
  registerScreens: () => j('/api/radar/register-screens'),
  registerDays: (screen) => j(`/api/radar/register-days?screen=${e(screen)}`),
  registerDay: (screen, day) => j(`/api/radar/register-day?screen=${e(screen)}&day=${e(day)}`),
  bars: (ticker) => j(`/api/radar/bars/${e(ticker)}`),
  intradayBars: (ticker, day, interval) => j(`/api/radar/intraday-bars?ticker=${e(ticker)}&day=${e(day)}&interval=${e(interval || '1')}`),
};
