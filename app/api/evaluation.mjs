// Trade-Disk — the Evaluation tab in Radar. Its results are made from licensed prices, so they live in a private service of their own
// (tools/prices/keeper.mjs) and never in this database. This server only passes a request on, with the owner's own login on it, which that
// service checks again. For everybody else, and when nothing is set up, the tab does not exist.
//   EVALUATION_URL     address of the private service
//   EVALUATION_OWNER   user id of the owner
//   EVALUATION_WORKER  public halves of the nightly program's keys (core/sealed.mjs): it may ask for the owner's finds and for the price key
import { readFileSync } from 'node:fs';
import { allRows } from '../lib/pages.mjs';
import { admin } from '../lib/supabase.mjs';
import { serverPolygonKey } from '../core/polygonKey.mjs';
import { ownTime } from '../core/finds.mjs';
import { rulesOf } from '../core/register.mjs';
import { isSigned, seal } from '../core/sealed.mjs';
import { customSpec } from './radar.mjs';

const PART = /^(current|\d{4}-\d\d-\d\d(-\d{1,3})?\/(summary|[a-z0-9]{1,8}_\d{1,4}))$/;
// the page itself holds no results: they are asked for one by one
export const page = () => readFileSync(new URL('../tools/prices/page.html', import.meta.url), 'utf8').replace('/*DATA*/', '');

// → { code, body, zipped } for one part of the report
export async function part(path, { uid, login }, { env = process.env, fetch = globalThis.fetch } = {}) {
  const none = { code: 404, body: '{"error":"not found"}' }; if (!env.EVALUATION_URL || !env.EVALUATION_OWNER || uid !== env.EVALUATION_OWNER || !PART.test(path)) return none;
  const r = await fetch(`${env.EVALUATION_URL.replace(/\/$/, '')}/page/${path}`, { headers: { authorization: login }, redirect: 'error', signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (r?.status === 404) return none; if (!r?.ok) return { code: 502, body: '{"error":"The evaluation service did not answer. Try again in a moment."}' }; return { code: 200, body: Buffer.from(await r.arrayBuffer()), zipped: true };
}

// For the nightly program only: what the owner's screeners found since a day, each at its own times (core/finds.mjs), the screeners the owner built,
// and the price key, locked for the program
export async function handover(url, headers, { env = process.env, db = admin, now = Date.now() } = {}) {
  const since = url.searchParams.get('since') || ''; if (!env.EVALUATION_WORKER || !env.EVALUATION_OWNER || !db || !isSigned(env.EVALUATION_WORKER, 'GET', url.pathname + url.search, headers, now)) return null; if (!/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error('since which day?');
  const mine = (t, what) => db.from(t).select(what).eq('owner_id', env.EVALUATION_OWNER), finds = await allRows(() => mine('radar_register', 'day,screener,ticker,first_seen,last_live,rules').gte('day', since).order('day').order('screener').order('ticker')), { data, error } = await mine('radar_screener', 'id,kind,name,conditions,windows,timezone'); if (error) throw new Error(error.message);
  const times = new Map(data.map((s) => [s.id, s])), screeners = data.filter((s) => s.kind === 'custom').map((s) => ({ id: s.id, name: s.name, rules: rulesOf(customSpec(s)) })), own = finds.map((f) => [f, ownTime(times.get(f.screener), f.first_seen, f.last_live || f.first_seen)]).filter(([, at]) => at != null), key = await serverPolygonKey({ adminClient: db, env });
  return { since, finds: own.map(([f, at]) => [f.day, f.screener, f.ticker, new Date(at).toISOString(), f.rules ?? null]), screeners, key: key ? seal(env.EVALUATION_WORKER, key) : null };
}
