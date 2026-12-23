// Shared summary, comparing tests, big tests in parts, trade charts, Playbooks and matching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './helpers.mjs';
import { BARS } from './fixtures/strategies.mjs';
import { summaryOf } from '../core/lab/summary.mjs';
import { compareRuns } from '../core/lab/compare.mjs';
import { explain, standing, simulate } from '../core/lab/evaluate.mjs';
import { timeframeNotes, warmupOf } from '../core/lab/validate.mjs';
import { rulesOf } from '../core/register.mjs';
import * as lab from '../api/lab.mjs';
import * as books from '../api/playbooks.mjs';
import * as journal from '../api/journal.mjs';

const DAY = 86400, date = (i) => new Date(BARS[i].t * 1000).toISOString().slice(0, 10);
const price = { kind: 'price', source: 'close' }, sma = (length) => ({ kind: 'primitive', name: 'sma', params: { length } });
const strat = (o = {}) => ({ name: 'Cross', side: 'long', fill: 'desk', entry: { logic: 'AND', rules: [{ left: price, op: 'cross_above', right: sma(10) }] }, exit: { logic: 'OR', rules: [{ left: price, op: 'cross_below', right: sma(10) }] }, risk: { sl: { type: 'pct', value: 5 }, targets: [{ fraction: 1, r_multiple: 2 }] }, ...o });
const chart = async () => ({ meta: { shortName: 'Test' }, bars: BARS });
const setup = () => fakeDb({ radar_screener: [{ id: 'mine', kind: 'custom', name: 'My screener' }], radar_register: ['AAA', 'BBB', 'CCC'].map((ticker) => ({ screener: 'mine', ticker, day: date(30), first_seen: `${date(30)}T15:00:00Z`, rules: 'r1' })) });
const spec = (o = {}) => ({ universe: { kind: 'screener', screen: 'mine', start: date(0), end: date(399) }, start: date(0), end: date(399), ...o });

test('summary: same meanings for daily and minute trades; days are the evidence', () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({ symbol: 'S' + (i % 8), side: 'long', entry_ts: 1.79e9 + i * DAY, exit_ts: 1.79e9 + (i + 1) * DAY, ret: i % 3 ? 2 : -1, r: i % 3 ? 1 : -0.5, cost: 0.2, reason: 'exit', bars_held: 1, spy: 0.1 }));
  const s = summaryOf(rows); assert.equal(s.trades, 80); assert.equal(s.days, 80); assert.equal(s.symbols, 8); assert.equal(s.avg, 0.99); assert.equal(s.cost.none, 1.19); assert.equal(s.cost.double, 0.79); assert.equal(s.spy.avg, 0.1); assert.equal(s.verdict.label, 'Worth following'); assert.equal(s.blocks.length, 4);
  const crowd = summaryOf(rows.map((r) => ({ ...r, entry_ts: 1.79e9 }))); assert.equal(crowd.days, 1); assert.equal(crowd.verdict.label, 'Too early to say');
  assert.equal(summaryOf(rows.map((r) => ({ ...r, ret: -r.ret }))).verdict.label, 'Lost money'); assert.equal(summaryOf([]).verdict.label, 'No trades');
  // an old minute run has no timestamps; its open trades were sold at the close
  const old = summaryOf([{ day: '2026-12-01', ticker: 'A', ret: 1, r: 0.5, reason: 'open', entryEt: '09:45', barsHeld: 3 }], { intraday: true }); assert.deepEqual([old.trades, old.open, old.tables.reasons[0].key, old.tables.hours[0].key], [1, 0, 'market close', '09:00']);
  assert.equal(summaryOf([{ ...rows[0], reason: 'open' }]).open, 1);
});
test('comparison: names what differs, and says when it is not fair', () => {
  const run = (o = {}) => ({ screener: { id: 's', versions: ['a'] }, strategy: { hash: 'x' }, timeframe: 'daily', start: '1', end: '2', provider: 'Y', cost: { model: 'auto' }, accounting: { mode: 'unit' }, status: 'completed', entryAssumption: 'desk', ...o });
  assert.deepEqual([compareRuns([run(), run({ strategy: { hash: 'y' } })]).fair, compareRuns([run(), run({ strategy: { hash: 'y' } })]).tried], [true, ['strategy']]);
  assert.match(compareRuns([run(), run({ strategy: { hash: 'y' }, start: '0' })]).warnings[0], /dates/); assert.match(compareRuns([run(), run({ strategy: { hash: 'y' }, screener: { id: 't', versions: [] } })]).warnings[0], /More than one thing/); assert.match(compareRuns([run(), null]).warnings[0], /old test/);
});
test('explain and standing: each condition with its values, a plan only on a new signal', () => {
  const s = strat(), { trades } = simulate(BARS, s), i = BARS.findIndex((b) => b.t === trades[3].signal_ts), t = explain(BARS, s.entry, i);
  assert.equal(t.met, true); assert.equal(t.rules[0].left, BARS[i].c); assert.ok(t.rules[0].left > t.rules[0].right); assert.equal(explain(BARS, s.entry, 3).rules[0].unknown, true);
  const now = standing(BARS.slice(0, i + 1), s); assert.equal(now.state, 'signal'); assert.equal(now.plan.stop, trades[3].stop); assert.equal(standing(BARS.slice(0, i + 2), s).plan, null);
  const on = strat({ entry: { logic: 'AND', rules: [{ left: price, op: 'gt', right: { kind: 'const', value: 1 } }] } }); assert.deepEqual([standing(BARS, on).state, standing(BARS, on).plan], ['already', null]);
  assert.ok(trades.every((x) => x.mfe >= 0 && x.mae <= 0 && x.targets.length === 1));
});
test('a minute strategy whose indicator is longer than the day is called out', () => {
  assert.equal(warmupOf(strat({ entry: { rules: [{ left: price, op: 'gt', right: sma(200) }] } })), 200);
  assert.match(timeframeNotes(strat({ entry: { rules: [{ left: price, op: 'gt', right: sma(200) }] } }), '5')[0].message, /can never signal/); assert.match(timeframeNotes(strat({ entry: { rules: [{ left: price, op: 'gt', right: sma(30) }] } }), '5')[0].message, /12:00/); assert.deepEqual(timeframeNotes(strat(), '5'), []);
});
test('the same screener has one fingerprint, however many rows a scan asks for', () => { const s = { filters: [1], sort: { a: 1 } }; assert.equal(rulesOf({ ...s, limit: 50 }), rulesOf({ ...s, limit: 60 })); assert.notEqual(rulesOf(s), rulesOf({ ...s, filters: [2] })); });

test('a test is kept with its summary; a trade opens on the candles it was tested on', async () => {
  const db = setup(), { id } = await lab.saveStrategy(db, 'u', { doc: strat(), note: 'first' }); assert.equal((await lab.listVersions(db, id))[0].note, 'first');
  const r = await lab.runBacktestApi(db, 'u', spec({ strategy: { ...strat(), id }, accounting: { mode: 'account', startEquity: 10000, riskPct: 1 } }), { getBars: chart, spy: chart });
  const run = await lab.getRun(db, r.id); assert.equal(run.run.strategy.version, 1); assert.ok(run.summary.trades > 10); assert.equal(run.summary.spy.trades, run.summary.trades); assert.deepEqual(run.report.coverage.indicators, { qp: [], js: ['sma'] });
  const e = run.report.equity; assert.ok(e.daily.curve.length > 300); assert.ok(e.daily.maxDrawdown >= e.maxDrawdown - 0.02, 'day by day shows at least the drop between sales'); assert.ok(Math.abs(e.daily.curve.at(-1).equity - (10000 + run.trades.reduce((a, t) => a + t.pnl, 0))) < 1);
  const t = await lab.tradeChart(db, r.id, 0, { chart }); assert.equal(t.changed, false); assert.equal(t.conditions.met, true); assert.equal(t.found.day, date(30)); assert.equal(t.trade.entry_ts, run.trades[0].entry_ts);
  const p = await lab.preview(db, 'aaa', strat(), {}, { chart }); assert.equal(p.trades[0].conditions.met, true); assert.equal(p.timeframe, 'daily');
  assert.equal((await lab.deleteStrategy(db, id)).archived, true); assert.equal(db.tables.lab_strategy_version.length, 1);
});
test('a big test: its parts are read together as one', async () => {
  const db = setup(), one = await lab.runBacktestApi(db, 'u', spec({ strategy: strat() }), { getBars: chart });
  for (const part of [1, 2]) { const r = await lab.runBacktestApi(db, 'u', spec({ strategy: strat() }), { getBars: chart }); const row = db.tables.lab_backtest.find((x) => x.id === r.id); row.id = 'p' + part; row.spec = { ...row.spec, batch: 'b1' }; row.report.run = { ...row.report.run, part, parts: 2 }; }
  const l = await lab.listBacktests(db); assert.equal(l.length, 2); assert.equal(l.find((x) => x.batch).id, 'all:b1');
  const all = await lab.getRun(db, 'all:b1'); assert.equal(all.run.status, 'completed'); assert.equal(all.trades.length, one.trades.length * 2);
  db.tables.lab_backtest = db.tables.lab_backtest.filter((x) => x.id !== 'p2'); assert.equal((await lab.getRun(db, 'all:b1')).run.status, 'partial'); assert.equal(await lab.getRun(db, 'all:nope'), null);
});

test('Playbook: pinned from a saved test, proven only when every check passes, never loses its evidence', async () => {
  const db = setup(), { id: sid } = await lab.saveStrategy(db, 'u', { doc: strat() });
  const loose = await lab.runBacktestApi(db, 'u', spec({ strategy: strat() }), { getBars: chart }); await assert.rejects(books.create(db, 'u', { runId: loose.id }), /save the strategy first/);
  const r = await lab.runBacktestApi(db, 'u', spec({ strategy: { ...strat(), id: sid } }), { getBars: chart }); db.tables.lab_backtest.find((x) => x.id === r.id && x.spec.strategy.id).id = 'good';
  const { id } = await books.create(db, 'u', { runId: 'good', name: 'Mine' }), b = await books.get(db, id);
  assert.equal(b.config.strategy.version, 1); assert.deepEqual(b.config.screener.rules, ['r1']); assert.equal(b.status, 'draft'); assert.equal(b.rulesChanged, false);
  await assert.rejects(books.update(db, id, { status: 'proven' }), /not yet:.*stocks/);
  await lab.saveStrategy(db, 'u', { doc: strat({ side: 'short' }), id: sid }); assert.equal((await books.get(db, id)).config.strategy.doc.side, 'long', 'a new version does not change it');
  assert.equal((await books.update(db, id, { status: 'paper', why: 'watching' })).history.at(-1).why, 'watching');
  await assert.rejects(books.update(db, id, { addRun: loose.id + 'x' }), /does not exist/); await assert.rejects(lab.deleteBacktest(db, 'good'), /based on this test/); await assert.rejects(lab.deleteStrategy(db, sid), /Retire it first/); await assert.rejects(books.remove(db, id), /retire/);
  // easy checks set by the trader → allowed
  const easy = await books.update(db, id, { criteria: { minTrades: 1, minDays: 1, minSymbols: 1, minAverage: 0, maxDropR: 999, checkPeriod: false, consistent: false, doubleCost: false } }); const ok = easy.checks.every((c) => c.ok);
  if (ok) assert.equal((await books.update(db, id, { status: 'proven' })).status, 'proven'); else await assert.rejects(books.update(db, id, { status: 'proven' }), /not yet/);
});
test('matching: a found stock shows its Playbook with the condition on the last finished candle', async () => {
  const at = new Date((BARS[399].t + 8 * 3600) * 1000), db = setup(), { id: sid } = await lab.saveStrategy(db, 'u', { doc: strat() });
  const r = await lab.runBacktestApi(db, 'u', spec({ strategy: { ...strat(), id: sid } }), { getBars: chart }); const { id } = await books.create(db, 'u', { runId: r.id });
  const [m] = await books.match(db, 'aaa', { at, chart }); assert.equal(m, undefined, 'found over a year ago');
  db.tables.radar_register.push({ screener: 'mine', ticker: 'AAA', day: date(395), first_seen: `${date(395)}T15:00:00Z`, rules: 'r2' });
  const [n] = await books.match(db, 'AAA', { at, chart }); assert.equal(n.id, id); assert.ok(['signal', 'already', 'waiting'].includes(n.state)); assert.equal(n.conditions.rules.length, 1); assert.equal(n.rulesChanged, true); assert.equal(n.found.today, false);
  assert.deepEqual(await books.match(db, 'ZZZ', { at, chart }), []);
  await books.update(db, id, { status: 'retired' }); assert.deepEqual(await books.match(db, 'AAA', { at, chart }), []);
});
test('Journal: a trade keeps its Playbook, plan, times and reason; the plan never becomes a price', async () => {
  const db = fakeDb({ trade: [] }), links = { playbook: { id: 'pb', name: 'P' }, strategy: { id: 's', name: 'S', version: 2 }, screener: { id: 'mine', name: 'M' }, event: '2026-12-23|mine|AAA', plan: { at: 1, reference: 100, stop: 95, targets: [{ fraction: 1, price: 110 }] }, junk: 'x'.repeat(9999) }, base = { symbol: 'aaa', side: 'Long', qty: 10, entry: 101, date: '2026-12-23', entryTime: '10:00', links };
  const t = await journal.addTrade(db, 'u', base); assert.equal(t.links.plan.reference, 100); assert.equal(t.links.junk, undefined); assert.equal(t.entry, 101); assert.equal(t.stop, null); assert.equal(t.status, 'Open');
  const c = await journal.updateTrade(db, t.id, { exit: 105, exitDate: '2026-12-24', exitTime: '10:30', exitReason: 'Target' }); assert.equal(c.duration, 1470); assert.equal(c.exitReason, 'Target'); assert.equal(c.links.playbook.id, 'pb');
  assert.equal((await journal.updateTrade(db, t.id, { exit: '' })).exitDate, null, 'opened again');
  await assert.rejects(journal.updateTrade(db, t.id, { exit: 105, exitDate: '2026-12-01' }), /before the entry/); await assert.rejects(journal.addTrade(db, 'u', { ...base, entryTime: '99:99' }), /not valid/);
  assert.equal((await journal.addTrade(db, 'u', { symbol: 'B', qty: 1, entry: 1 })).links, null);
});
