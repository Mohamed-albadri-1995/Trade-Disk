// Trade-Disk — the front door (solo mode): serves the built static app and routes
// /api/… to the service that owns the data. Zero external dependencies (Node
// built-ins only). In hosted mode this routing sits at the edge with the API
// behind it (FRONT-DOOR.md); here it is one process on the box.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, normalize, extname, sep } from 'node:path';
import * as journal from './api/journal.mjs';
import * as radar from './api/radar.mjs';
import * as futures from './api/futures.mjs';
import * as books from './api/playbooks.mjs';
import * as lab from './api/lab.mjs';
import { runFutures } from './api/labFutures.mjs';
import * as qpc from './api/qpcompute.mjs';
import * as data from './api/data.mjs';
import * as intraday from './api/intraday.mjs';
import * as registers from './api/registers.mjs';
import * as evaluation from './api/evaluation.mjs';
import { home } from './api/home.mjs';
import * as sources from './core/sources.mjs';
import { userClient, verifyToken } from './lib/supabase.mjs';
import { startScheduler } from './core/scheduler.mjs';

const PORT = process.env.PORT || 8787;
const WEB = join(import.meta.dirname, 'web');

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

const json = (res, body, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
// the same, compressed for a browser that takes it: 1-minute candles shrink to about a quarter
const packed = (res, body) => {
  const text = JSON.stringify(body), small = /\bgzip\b/.test(res.req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'content-type': 'application/json', ...(small ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : {}) }); res.end(small ? gzipSync(text, { level: 5 }) : text);
};

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// The database client and the login check for a request. The browser test harness swaps both
// (test/e2e/serve.mjs has no login service); the real server never calls the setter.
let makeClient = userClient, checkToken = verifyToken;
const claimed = (token) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub || null; } catch { return null; } };
export const setClientFactory = (fn, check = claimed) => { makeClient = fn; checkToken = check; };

// The signed-in user for this request. Supabase verifies the token before any route runs,
// so a made-up token gets nothing; row-level security then limits every query as well.
async function authCtx(req) {
  const h = req.headers['authorization'] || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  const uid = await checkToken(token);
  return uid ? { sb: makeClient(token), uid } : null;
}

// the API, routed by product
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  const seg = p.split('/').filter(Boolean); // ['api','journal',...]
  try {
    if (p === '/api/health') return json(res, { ok: true, service: 'trade-disk', ts: Date.now() });

    if (p === '/api/home' && m === 'GET') { const ctx = await authCtx(req); return ctx ? json(res, await home(ctx.sb, { uid: ctx.uid })) : json(res, { error: 'unauthorized' }, 401); }

    if (seg[1] === 'journal') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb, uid } = ctx;
      const sub = seg[2];
      if (m === 'GET') {
        if (sub === 'bundle') return json(res, await journal.bundle(sb));
        if (sub === 'trades') return json(res, await journal.trades(sb));
        if (sub === 'accounts') return json(res, await journal.accounts(sb));
        if (sub === 'setups') return json(res, await journal.setups(sb));
        if (sub === 'day-notes') return json(res, await journal.dayNotes(sb));
        if (sub === 'reviews') return json(res, await journal.reviews(sb));
      }
      if (m === 'POST') {
        const body = await readBody(req);
        if (sub === 'trades') return json(res, await journal.addTrade(sb, uid, body), 201);
        if (sub === 'reviews') return json(res, await journal.addReview(sb, uid, body), 201);
        if (sub === 'import') return json(res, await journal.importTrades(sb, uid, body.trades || body), 201);
        if (sub === 'tradovate') { try { return json(res, await journal.importTradovate(sb, uid, body)); } catch (e) { return json(res, { error: e.message }, 400); } }
        if (sub === 'remove-examples') return json(res, await journal.removeExamples(sb, uid));
        if (sub === 'reset' || sub === 'samples') { try { return json(res, await journal[sub === 'reset' ? 'reset' : 'loadSamples'](sb, uid)); } catch (e) { return json(res, { error: e.message }, 400); } }
        if (sub === 'clear') return json(res, await journal.clearWorkspace(sb, uid));
      }
      if (m === 'PATCH' && sub === 'trades' && seg[3]) {
        const r = await journal.updateTrade(sb, decodeURIComponent(seg[3]), await readBody(req));
        return r ? json(res, r) : json(res, { error: 'not found' }, 404);
      }
      if (m === 'PUT' && sub === 'day-notes' && seg[3]) {
        const body = await readBody(req);
        return json(res, await journal.saveDayNote(sb, uid, decodeURIComponent(seg[3]), body.note || ''));
      }
      if (m === 'DELETE' && sub === 'reviews' && seg[3]) return json(res, await journal.deleteReview(sb, decodeURIComponent(seg[3])));
    }

    if (seg[1] === 'radar') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb, uid } = ctx;
      const sub = seg[2];
      if (m === 'GET') {
        if (sub === 'bundle') return json(res, await radar.bundle(sb));
        if (sub === 'stocks') return json(res, await radar.stocks(sb));
        if (sub === 'shortlist') return json(res, await radar.shortlist(sb));
        if (sub === 'shortlist-cards') return json(res, await radar.shortlistCards(sb));
        if (sub === 'classification') return json(res, radar.classification());
        if (sub === 'market') return json(res, await radar.market(sb));
        if (sub === 'groups') return json(res, await radar.groups(sb));
        if (sub === 'screeners') return json(res, radar.screeners());
        if (sub === 'scan' && seg[3]) return json(res, await radar.scan(sb, uid, decodeURIComponent(seg[3]), url.searchParams.get('limit'), { page: true }));
        if (sub === 'register' && seg[3]) return json(res, await radar.register(sb, decodeURIComponent(seg[3]), uid));
        if (sub === 'bars' && seg[3]) return json(res, await radar.bars(sb, decodeURIComponent(seg[3])));
        if (sub === 'futures') return packed(res, seg[3] ? await futures.market(sb, decodeURIComponent(seg[3])) : await futures.board(sb));
        if (sub === 'register-screens') return json(res, await registers.screens(sb));
        if (sub === 'register-days') return json(res, await registers.days(sb, url.searchParams.get('screen')));
        if (sub === 'register-day') return json(res, await registers.day(sb, url.searchParams.get('screen'), url.searchParams.get('day')));
        if (sub === 'register-charts') return packed(res, await registers.charts(sb, Object.fromEntries(url.searchParams), { uid }));
        if (sub === 'intraday-bars') return json(res, await registers.intradayBars(sb, uid, url.searchParams.get('ticker'), url.searchParams.get('day'), url.searchParams.get('interval')));
        if (sub === 'collection') return json(res, await radar.collectStatus(sb));
        if (sub === 'export') return json(res, await radar.exportData(sb, url.searchParams.get('day')));
        if (sub === 'analysis' && seg[3]) return json(res, await radar.analysis(sb, decodeURIComponent(seg[3]), { n: url.searchParams.get('name'), sec: url.searchParams.get('sec'), cap: url.searchParams.get('cap'), capBand: url.searchParams.get('capBand'), tags: (url.searchParams.get('tags') || '').split(',').filter(Boolean) }, uid));
        if (sub === 'configs') return json(res, await radar.screenerConfigs(sb));
      }
      if (m === 'POST' && sub === 'shortlist' && seg[3]) return json(res, await radar.toggleShortlist(sb, uid, decodeURIComponent(seg[3])));
      try {
        if (m === 'POST' && sub === 'preview') return json(res, await radar.previewConditions(sb, await readBody(req)));
        if (m === 'POST' && sub === 'collect' && seg[3]) return json(res, await radar.collectNow(sb, uid, decodeURIComponent(seg[3])));
        if (m === 'POST' && sub === 'labels') return json(res, await radar.labelsNow(sb, uid, url.searchParams.get('day')));
        if (m === 'POST' && sub === 'config') return json(res, await radar.saveScreenerConfig(sb, uid, await readBody(req)), 201);
        if (m === 'POST' && sub === 'schedule' && seg[3]) return json(res, await radar.saveSchedule(sb, uid, decodeURIComponent(seg[3]), await readBody(req)));
        if (m === 'DELETE' && sub === 'config' && seg[3]) return json(res, await radar.deleteScreenerConfig(sb, uid, decodeURIComponent(seg[3])));
      } catch (e) {
        return json(res, { error: String(e && e.message || e) }, 400);
      }
    }

    if (seg[1] === 'lab') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb, uid } = ctx;
      const sub = seg[2];
      if (m === 'GET') {
        if (sub === 'meta') return json(res, lab.meta());
        if (sub === 'strategies' && seg[4] === 'versions') return json(res, url.searchParams.get('a') ? await lab.compareVersions(sb, decodeURIComponent(seg[3]), url.searchParams.get('a'), url.searchParams.get('b')) : await lab.listVersions(sb, decodeURIComponent(seg[3])));
        if (sub === 'strategies' && seg[3]) return json(res, await lab.getStrategy(sb, decodeURIComponent(seg[3])));
        if (sub === 'strategies') return json(res, await lab.listStrategies(sb));
        if (sub === 'compare') return json(res, await lab.compare(sb, (url.searchParams.get('ids') || '').split(',').filter(Boolean)));
        if (sub === 'match') return json(res, await books.match(sb, url.searchParams.get('ticker')));
        if (sub === 'playbooks') return json(res, seg[3] ? await books.get(sb, decodeURIComponent(seg[3])) : await books.list(sb));
        if (sub === 'backtests' && seg[4] === 'trade') return json(res, await lab.tradeChart(sb, decodeURIComponent(seg[3]), seg[5]));
        if (sub === 'backtests' && seg[3]) return json(res, await lab.getBacktest(sb, decodeURIComponent(seg[3])));
        if (sub === 'backtests') return json(res, await lab.listBacktests(sb));
        if (sub === 'replay-screens') return json(res, await lab.replayScreens(sb));
        if (sub === 'replays') return json(res, await lab.listReplays(sb));
        if (sub === 'primitives') return json(res, await qpc.primitives());   // the real qp library catalog
      }
      try {
        if (m === 'POST') {
          const body = await readBody(req);
          if (sub === 'strategies' && seg[4] === 'restore') return json(res, await lab.unarchiveStrategy(sb, decodeURIComponent(seg[3])));
          if (sub === 'playbooks') return json(res, seg[3] ? await books.update(sb, decodeURIComponent(seg[3]), body) : await books.create(sb, uid, body), seg[3] ? 200 : 201);
          if (sub === 'strategies') return json(res, await lab.saveStrategy(sb, uid, body), 201);
          if (sub === 'validate') return json(res, lab.validate(body.strategy, body.timeframe));
          if (sub === 'chart') return json(res, await lab.chartData(body.symbol, body.range, body.overlays));
          if (sub === 'compute') return json(res, await qpc.compute(body.bars, body.overlays));   // qp library on provided bars
          if (sub === 'preview') return json(res, await lab.preview(sb, body.symbol, body.strategy, body.opts || {}));
          if (sub === 'backtest') return json(res, await lab.runBacktestApi(sb, uid, body), 201);
          if (sub === 'futures') return json(res, await runFutures(sb, uid, body), 201);
          if (sub === 'replay') return json(res, await lab.runReplay(sb, uid, body), 201);
        }
        if (m === 'DELETE' && sub === 'strategies' && seg[3]) return json(res, await lab.deleteStrategy(sb, decodeURIComponent(seg[3])));
        if (m === 'DELETE' && sub === 'playbooks' && seg[3]) return json(res, await books.remove(sb, decodeURIComponent(seg[3])));
        if (m === 'DELETE' && sub === 'backtests' && seg[3]) return json(res, await lab.deleteBacktest(sb, decodeURIComponent(seg[3])));
      } catch (e) {
        return json(res, { error: String(e && e.message || e) }, 400);
      }
    }

    // the database viewer — read-only, owner-scoped browse + export of the user's tables
    if (seg[1] === 'data') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb } = ctx;
      const sub = seg[2];
      try {
        if (m === 'GET' && sub === 'tables') return json(res, await data.tables(sb));
        if (m === 'GET' && sub === 'rows' && seg[3]) return json(res, await data.rows(sb, decodeURIComponent(seg[3]), Object.fromEntries(url.searchParams)));
        if (m === 'GET' && sub === 'stock') return json(res, await data.stock(sb, Object.fromEntries(url.searchParams)));
        if (m === 'GET' && sub === 'record' && seg[3]) return json(res, await data.record(sb, decodeURIComponent(seg[3]), url.searchParams.get('key')));
        if (m === 'GET' && sub === 'export' && seg[3]) return json(res, await data.exportTable(sb, decodeURIComponent(seg[3]), url.searchParams.get('format') || 'csv', Object.fromEntries(url.searchParams)));
      } catch (e) {
        return json(res, { error: String(e && e.message || e) }, 400);
      }
    }

    // the intraday screener backtest — run a saved strategy on real 1-minute bars over
    // the stocks a screen actually surfaced (Polygon bars, cache-first; point-in-time).
    if (seg[1] === 'intraday') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb, uid } = ctx;
      const sub = seg[2];
      try {
        if (m === 'GET' && sub === 'key') return json(res, await intraday.keyStatus(sb));
        if (m === 'GET' && sub === 'screens') return json(res, await intraday.screens(sb));
        if (m === 'GET' && sub === 'runs') return json(res, await intraday.listIntraday(sb));
        if (m === 'POST' && sub === 'key') return json(res, await intraday.saveKey(sb, (await readBody(req)).key));
        if (m === 'POST' && sub === 'run') return json(res, await intraday.runIntraday(sb, uid, await readBody(req)), 201);
      } catch (e) {
        return json(res, { error: String(e && e.message || e) }, 400);
      }
    }

    // Radar's Evaluation tab: only the owner, and only where a private service is set up; for everybody else it does not exist
    if (seg[1] === 'evaluation' && m === 'GET') {
      if (seg[2] === 'handover') { const x = await evaluation.handover(url, req.headers); return x ? json(res, x) : json(res, { error: 'not found' }, 404); }
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const x = await evaluation.part(seg.slice(2).join('/'), { uid: ctx.uid, login: req.headers.authorization });
      res.writeHead(x.code, { 'content-type': 'application/json', 'cache-control': 'private, no-store', ...(x.zipped ? { 'content-encoding': 'gzip' } : {}) });
      return res.end(x.body);
    }

    // the dual-mode feed switch (the admin dashboard reads/writes this global config)
    if (seg[1] === 'admin') {
      const ctx = await authCtx(req);
      if (!ctx) return json(res, { error: 'unauthorized' }, 401);
      const { sb } = ctx;
      const sub = seg[2];
      try {
        if (m === 'GET' && sub === 'sources') return json(res, await sources.config(sb));
        if (m === 'POST' && sub === 'mode') return json(res, await sources.setMode(sb, (await readBody(req)).mode));
        if (m === 'POST' && sub === 'group' && seg[3]) return json(res, await sources.setGroup(sb, decodeURIComponent(seg[3]), await readBody(req)));
        if (m === 'POST' && sub === 'key' && seg[3]) { const b = await readBody(req); return json(res, await sources.setKey(sb, decodeURIComponent(seg[3]), b.provider, b.key)); }
        if (m === 'POST' && sub === 'refresh') return json(res, { note: 'Live screeners pull fresh data on each scan — no manual refresh needed.' });
      } catch (e) {
        return json(res, { error: String(e && e.message || e) }, 400); // guard / validation
      }
    }
    return json(res, { error: 'not found', path: p, method: m }, 404);
  } catch (e) {
    return json(res, { error: String(e && e.message || e) }, 500);
  }
}

// Each tool is its own app under app/web/<app>/ and routes client-side within it;
// the Station launcher owns the root. Rebuilding one app never touches another.
const APPS = ['journal', 'radar', 'admin', 'lab'];

async function sendFile(res, file) {
  const body = await readFile(file); // throws if missing
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(body);
}

// static files; a bare directory serves its index.html; unknown non-file paths fall
// back to the owning app's index.html (SPA client routing). The root serves the
// Station launcher once it exists, otherwise it sends users to the Journal.
async function serveStatic(res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); }
  catch { return json(res, { error: 'bad request' }, 400); }   // malformed %-escape

  if (rel === '/') {
    try { return await sendFile(res, join(WEB, 'index.html')); }
    catch { res.writeHead(302, { location: '/journal/' }); return res.end(); }
  }

  if (rel === '/radar/evaluation.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(evaluation.page()); }
  if (/^\/playbooks\/?$/.test(rel)) { res.writeHead(302, { location: '/lab/#/playbooks' }); return res.end(); }

  if (rel.endsWith('/')) rel += 'index.html';
  const path = normalize(join(WEB, rel));
  if (path !== WEB && !path.startsWith(WEB + sep)) return json(res, { error: 'forbidden' }, 403);
  try {
    const s = await stat(path);
    return await sendFile(res, s.isDirectory() ? join(path, 'index.html') : path);
  } catch {
    const seg = rel.split('/').filter(Boolean);
    if (APPS.includes(seg[0])) {
      try { return await sendFile(res, join(WEB, seg[0], 'index.html')); } catch { /* fall through */ }
    }
    try { return await sendFile(res, join(WEB, 'index.html')); }
    catch { return json(res, { error: 'not found', path: rel }, 404); }
  }
}

// No request may take the process down: a throw anywhere (bad URL, a handler bug)
// is answered as an error instead of becoming an unhandled rejection that exits Node.
export function start(port = PORT, { scheduler = true } = {}) {
  return createServer((req, res) => {
  Promise.resolve().then(() => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    return url.pathname.startsWith('/api/') ? api(req, res, url) : serveStatic(res, url);
  }).catch((e) => {
    console.log('[server] request error', req.method, req.url, e && e.message);
    if (!res.headersSent) json(res, { error: 'bad request' }, 400); else res.end();
  });
}).listen(port, () => {
    console.log(`Trade-Disk (solo) on http://localhost:${port}`);
    if (scheduler) startScheduler();   // fire saved scan schedules + collect data during market hours (needs the service-role key)
  });
}

// Start when run directly (`node server.mjs`, `npm start`); stay quiet when imported.
const runDirectly = (() => { try { return realpathSync(process.argv[1] || '') === import.meta.filename; } catch { return false; } })();
if (runDirectly) start();
