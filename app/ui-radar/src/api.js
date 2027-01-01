// Trade-Disk — Radar API client. One origin: the Node server serves this app and
// its /api routes. Every request carries the signed-in user's token, so the server
// serves and writes only this account's data.
import { authHeader } from './auth.js';

async function j(path, opts = {}) {
  const auth = await authHeader();
  const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), ...auth } });
  if (!res.ok) throw new Error(`${opts?.method || 'GET'} ${path} → ${res.status}`);
  return res.json();
}

export const api = {
  // The screener universe + the saved shortlist in one read.
  bundle: () => j('/api/radar/bundle'),
  stocks: () => j('/api/radar/stocks'),
  // one part of the screener evaluation; 'current' says which report is the newest. Fails for everybody but the owner
  evaluation: (part) => j(`/api/evaluation/${part}`),
  playbooks: () => j('/api/lab/playbooks'),
  playbookMatch: (ticker) => j(`/api/lab/match?ticker=${encodeURIComponent(ticker)}`),
  shortlist: () => j('/api/radar/shortlist'),
  // The shortlist as full, freshly quoted cards (whichever screener each came from).
  shortlistCards: () => j('/api/radar/shortlist-cards'),
  // The scanner's exact sector / industry / exchange / country names (builder pick-lists).
  classification: () => j('/api/radar/classification'),
  // Toggle a ticker in the shortlist; returns { ticker, saved }.
  toggleShortlist: (ticker) =>
    j(`/api/radar/shortlist/${encodeURIComponent(ticker)}`, { method: 'POST' }),
  // The materialized market_snapshot the Market dashboard renders.
  market: () => j('/api/radar/market'),
  // Industry Group Leadership (O'Neil "L") — may return {computing:true} on first daily read.
  groups: () => j('/api/radar/groups'),
  // The live screeners available, and running one against the active engine.
  screeners: () => j('/api/radar/screeners'),
  // Run a screener (built-in or saved custom) → today's register (sticky daily list).
  scan: (key, limit) => j(`/api/radar/scan/${encodeURIComponent(key)}${limit ? `?limit=${limit}` : ''}`),
  // Today's register for a screener without running a new scan (tab revisit).
  register: (key) => j(`/api/radar/register/${encodeURIComponent(key)}`),
  // the futures side: all markets with the ready-made screeners, and one market looked at closely
  futures: () => j('/api/radar/futures'),
  futuresMarket: (symbol) => j(`/api/radar/futures/${encodeURIComponent(symbol)}`),
  // Daily bars for a symbol (index/ETF) → the Market tab's quick chart popup.
  bars: (ticker) => j(`/api/radar/bars/${encodeURIComponent(ticker)}`),
  // Builder "Run": preview the current conditions live, without touching the register.
  preview: (body) => j('/api/radar/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  // Live per-stock analysis (Yahoo + SEC EDGAR); ctx carries the card's name/sector/cap.
  analysis: (ticker, ctx = {}) => j(`/api/radar/analysis/${encodeURIComponent(ticker)}?${new URLSearchParams(Object.fromEntries(Object.entries(ctx).filter(([, v]) => v != null && v !== '')))}`),
  // Server-persisted screener configs (custom) + built-in scan schedules.
  configs: () => j('/api/radar/configs'),
  saveConfig: (cfg) => j('/api/radar/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cfg) }),
  deleteConfig: (id) => j(`/api/radar/config/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveSchedule: (key, body) => j(`/api/radar/schedule/${encodeURIComponent(key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),

  // ── data collection (the feature store for model-building) ──
  // What the scheduler (or a manual run) has frozen today: snapshot rows, facts, labels, times.
  collectStatus: () => j('/api/radar/collection'),
  // Manually freeze a snapshot for one screener right now (what the scheduler does each window).
  collectNow: (key) => j(`/api/radar/collect/${encodeURIComponent(key)}`, { method: 'POST' }),
  // Compute today's outcome labels now (OHLC + intraday path); normally runs after the close.
  labelsNow: () => j('/api/radar/labels', { method: 'POST' }),
  // A day's collected data (snapshots + market + facts + labels) as JSON, for offline model-building.
  exportData: (day) => j(`/api/radar/export${day ? `?day=${encodeURIComponent(day)}` : ''}`),

  // ── Database viewer (read-only, owner-scoped browse + export) ──
  dataTables: () => j('/api/data/tables'),
  dataRows: (table, f = {}) => j(`/api/data/rows/${encodeURIComponent(table)}?${new URLSearchParams(f)}`),
  dataStock: (f) => j(`/api/data/stock?${new URLSearchParams(f)}`),
  dataRecord: (table, key) => j(`/api/data/record/${encodeURIComponent(table)}?key=${encodeURIComponent(JSON.stringify(key))}`),
  dataExport: (table, format, f = {}) => j(`/api/data/export/${encodeURIComponent(table)}?${new URLSearchParams({ format, ...f })}`),

  // ── History (a screener's finds by day, each with its chart from the moment it was found) ──
  // the real qp library (Python qp-compute, via the token-guarded proxy)
  primitives: () => j('/api/lab/primitives'),
  compute: (bars, overlays) => j('/api/lab/compute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bars, overlays }) }),
  registerScreens: () => j('/api/radar/register-screens'),
  registerDays: (screen) => j(`/api/radar/register-days?screen=${encodeURIComponent(screen)}`),
  registerDay: (screen, day) => j(`/api/radar/register-day?screen=${encodeURIComponent(screen)}&day=${encodeURIComponent(day)}`),
  // the candles of some of a day's stocks, from that day until `follow` market days later; fine: the 1-minute ones; early: those found before the open
  registerCharts: (day, follow, tickers, { fine, early = [] } = {}) => j(`/api/radar/register-charts?day=${encodeURIComponent(day)}&follow=${follow}&tickers=${encodeURIComponent(tickers.join(','))}${fine ? '&fine=1' : ''}${early.length ? `&early=${encodeURIComponent(early.join(','))}` : ''}`),
  intradayBars: (ticker, day, interval) => j(`/api/radar/intraday-bars?ticker=${encodeURIComponent(ticker)}&day=${encodeURIComponent(day)}&interval=${encodeURIComponent(interval || '1')}`),
};
