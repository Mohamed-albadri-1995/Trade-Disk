// Trade-Disk — Playbooks API: create from a finished test, change status under the trader's own
// checks, and tell Radar which Playbooks apply to a stock and whether the entry condition is met.
import * as yahoo from '../providers/yahoo.mjs';
import { STATUSES, CRITERIA, criteriaOf, checklist, mismatch } from '../core/lab/playbook.mjs';
import { warmupOf } from '../core/lab/validate.mjs';
import { standing } from '../core/lab/evaluate.mjs';
import { qpPrims } from '../core/lab/qpprims.mjs';
import { dailyWindow } from '../core/lab/eligibility.mjs';
import { findsOf } from '../core/finds.mjs';
import { finished } from '../core/outcomes.mjs';
import { parts, closeMinute } from '../core/calendar.mjs';
import { joinBars } from '../core/lab/prices.mjs';
import { getRun } from './lab.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const T = 'lab_playbook', now = () => new Date().toISOString();
const row = async (sb, id) => { const r = chk(await sb.from(T).select('*').eq('id', id).limit(1))[0]; if (!r) throw new Error('this Playbook does not exist any more'); return r; };
const slim = (r) => ({ id: r.id, name: r.name, description: r.description, status: r.status, config: { ...r.config, strategy: { ...r.config.strategy, doc: undefined } }, runs: r.runs || [], updated_at: r.updated_at, evidence: r.config.evidence || null });

export const options = () => ({ statuses: STATUSES, criteria: CRITERIA });
export const list = async (sb) => chk(await sb.from(T).select('*').order('updated_at', { ascending: false })).map(slim);

async function evidence(sb, r) {
  const out = [];
  for (const id of r.runs || []) { const x = await getRun(sb, id).catch(() => null); out.push(x ? { id, name: x.name, created_at: x.created_at, run: x.run, summary: { ...x.summary, tables: undefined } } : { id, missing: true }); }
  return out;
}
export async function get(sb, id) {
  const r = await row(sb, id), ev = await evidence(sb, r), best = ev.find((x) => !x.missing), latest = (await findsOf(sb, r.config.screener.id, { start: new Date(Date.now() - 14 * 86400e3).toISOString().slice(0, 10) })).findLast((f) => f.rules);
  const trades = chk(await sb.from('trade').select('id,symbol,date,side,status,net,r,links').eq('links->playbook->>id', id).order('date', { ascending: false }).limit(50));
  return { ...r, criteria: criteriaOf(r.criteria), evidence: ev, checks: checklist(r.criteria, best?.summary, best?.run), trades: trades.map((t) => ({ id: t.id, symbol: t.symbol, date: t.date, side: t.side, status: t.status, net: t.net, r: t.r })), rulesChanged: changed(r.config.screener.rules, latest?.rules) };
}
// true only when both are known and differ: finds before 23 Dec 2026 have no fingerprint
const changed = (pinned, current) => !!(pinned?.length && current && !pinned.includes(current));

export async function create(sb, uid, { runId, name, description }) {
  const x = await getRun(sb, String(runId || '')); if (!x?.run) throw new Error('start from a finished test that recorded what it tested');
  const { run, strategy } = x; if (!run.screener) throw new Error('a Playbook needs a screener: this test used stocks you chose yourself');
  if (!run.strategy.id || !run.strategy.version) throw new Error('save the strategy first and run the test again: a Playbook keeps one exact saved version');
  if (!x.summary?.trades) throw new Error('this test made no trades, so there is nothing to support a Playbook');
  const id = 'pb-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const config = { screener: { id: run.screener.id, name: run.screener.name, rules: run.screener.versions || [] }, strategy: { ...run.strategy, doc: strategy }, timeframe: run.timeframe, eligibility: run.eligibility, entryAssumption: run.entryAssumption, evidence: brief(x) };
  chk(await sb.from(T).insert({ owner_id: uid, id, name: String(name || `${run.screener.name} + ${run.strategy.name}`).slice(0, 120), description: String(description || '').slice(0, 2000), status: 'draft', config, runs: [x.id], criteria: criteriaOf(), history: [{ at: now(), status: 'draft', why: `Created from the test “${x.name}”` }], created_at: now(), updated_at: now() }));
  return { id };
}
const brief = (x) => ({ run: x.id, at: x.created_at, trades: x.summary.trades, days: x.summary.days, avg: x.summary.avg, verdict: x.summary.verdict?.label });

export async function update(sb, id, body = {}) {
  const r = await row(sb, id), patch = { updated_at: now() };
  if (body.name !== undefined) { if (!String(body.name).trim()) throw new Error('a Playbook needs a name'); patch.name = String(body.name).trim().slice(0, 120); }
  if (body.description !== undefined) patch.description = String(body.description).slice(0, 2000);
  if (body.criteria) patch.criteria = criteriaOf(body.criteria);
  if (body.addRun) {
    const x = await getRun(sb, String(body.addRun)), no = mismatch(r.config, x?.run); if (!x) throw new Error('that test does not exist any more'); if (no) throw new Error(no);
    patch.runs = [x.id, ...(r.runs || []).filter((k) => k !== x.id)]; patch.config = { ...r.config, evidence: brief(x), screener: { ...r.config.screener, rules: [...new Set([...(r.config.screener.rules || []), ...(x.run.screener.versions || [])])] } };
    patch.history = [...(r.history || []), { at: now(), status: r.status, why: `Added the test “${x.name}”` }];
  }
  if (body.status && body.status !== r.status) {
    if (!STATUSES.some((s) => s.id === body.status)) throw new Error('unknown status');
    if (body.status === 'proven') { const ev = (await evidence(sb, r)).find((x) => !x.missing), no = checklist(patch.criteria || r.criteria, ev?.summary, ev?.run).filter((c) => !c.ok); if (no.length) throw new Error(`not yet: ${no.map((c) => `${c.label.toLowerCase()} (now ${c.have})`).join('; ')}`); }
    patch.status = body.status; patch.history = [...(patch.history || r.history || []), { at: now(), status: body.status, why: String(body.why || '').slice(0, 500) }];
  }
  chk(await sb.from(T).update(patch).eq('id', id)); return get(sb, id);
}
export async function remove(sb, id) {
  const r = await row(sb, id); if (!['draft', 'retired'].includes(r.status)) throw new Error('retire this Playbook before deleting it');
  chk(await sb.from(T).delete().eq('id', id)); return { id, deleted: true };
}

// The Playbooks for one stock: found by the Playbook's screener recently enough to still count,
// with every entry condition and its values on the last FINISHED candle.
export async function match(sb, ticker, { at = new Date(), chart = yahoo.chart } = {}) {
  const t = String(ticker || '').trim().toUpperCase(); if (!t) throw new Error('a symbol is required');
  const books = chk(await sb.from(T).select('*')).filter((b) => b.status !== 'retired'); if (!books.length) return [];
  const et = parts('America/New_York', at), today = et.date, from = new Date(at.getTime() - 130 * 86400e3).toISOString().slice(0, 10), bars = {}, out = [];
  const load = (tf) => (bars[tf] ||= tf === 'daily' ? chart(t, { range: '1y', interval: '1d' }).then((r) => finished(r.bars, at)) : chart(t, { range: '5d', interval: '5m' }).then((r) => { const m = +String(tf).replace('m', ''), end = at.getTime() / 1000; return joinBars((r.bars || []).filter((b) => { const c = parts('America/New_York', new Date(b.t * 1000)); return b.c != null && c.date === today && c.hh * 60 + c.mm >= 570 && c.hh * 60 + c.mm < closeMinute(today); }), m / 5).filter((b) => b.t + m * 60 <= end); }));
  for (const b of books) {
    const c = b.config, finds = (await findsOf(sb, c.screener.id, { start: from, ticker: t })); if (!finds.length) continue;
    const last = finds.at(-1), daily = c.timeframe === 'daily', item = { id: b.id, name: b.name, status: b.status, screener: c.screener.name, screenerId: c.screener.id, strategy: { id: c.strategy.id, name: c.strategy.name, version: c.strategy.version, side: c.strategy.side }, timeframe: c.timeframe, found: { day: last.day, min: last.min, times: finds.length, today: last.day === today }, evidence: c.evidence, rulesChanged: changed(c.screener.rules, last.rules) };
    out.push(item);
    if (c.timeframe === '1m') { item.state = 'unavailable'; item.why = 'This Playbook uses 1-minute candles, which are not available live here.'; continue; }
    if (!daily && last.day !== today) { item.state = 'expired'; item.why = 'This Playbook only counts on the day the stock is found.'; continue; }
    try {
      const list = await load(c.timeframe); if (!list.length) { item.state = 'unavailable'; item.why = daily ? 'No daily prices for this stock.' : 'No finished candle yet today.'; continue; }
      const n = list.length;
      if (daily && !dailyWindow(list, finds, c.eligibility)?.canEnter(n, n - 1) && last.day <= list[n - 1].day) { item.state = 'expired'; item.why = 'It was found too long ago for this Playbook.'; continue; }
      const s = standing(list, c.strategy.doc, { prims: await qpPrims(list, c.strategy.doc) });
      Object.assign(item, { state: s.state, asOf: s.at, plan: s.plan, conditions: s.tree }); const need = warmupOf(c.strategy.doc); if (n < need) item.why = `Its longest indicator needs ${need} candles and there are ${n} so far.`;
    } catch (e) { item.state = 'unavailable'; item.why = String(e.message || e); }
  }
  const rank = { signal: 0, already: 1, waiting: 2, unavailable: 3, expired: 4 }; return out.sort((a, b) => (rank[a.state] ?? 9) - (rank[b.state] ?? 9));
}
export const usesStrategy = async (sb, id) => chk(await sb.from(T).select('id,name,config')).filter((b) => b.config?.strategy?.id === id);
