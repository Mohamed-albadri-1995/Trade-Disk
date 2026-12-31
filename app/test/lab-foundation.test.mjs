// The Lab's foundations: the builder's parity cases, checks before a run, how long a found
// stock can be bought, the record of a run, and testing on a screener the user built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CASES, BARS, traded, OPS } from './fixtures/strategies.mjs';
import { fakeDb, stubFetch, tvRow } from './helpers.mjs';
import { checkStrategy, diffDocs, OPERATORS } from '../core/lab/validate.mjs';
import { simulate } from '../core/lab/evaluate.mjs';
import { dailyWindow, policyOf } from '../core/lab/eligibility.mjs';
import { rulesHash, shownFill } from '../core/lab/run.mjs';
import { findsOf } from '../core/finds.mjs';
import { runScreener } from '../core/register.mjs';
import * as lab from '../api/lab.mjs';
import { runIntraday, screens, joinBars } from '../api/intraday.mjs';

const golden = JSON.parse(readFileSync(new URL('./fixtures/golden.json', import.meta.url)));
const DAY = 86400, date = (i) => new Date((BARS[i].t) * 1000).toISOString().slice(0, 10);
const price = { kind: 'price', source: 'close' }, over = (v) => ({ left: price, op: 'gt', right: { kind: 'const', value: v } });
const strat = (o = {}) => ({ name: 's', side: 'long', fill: 'desk', entry: { logic: 'AND', rules: [over(100)] }, exit: { logic: 'OR', rules: [] }, risk: { sl: { type: 'pct', value: 5 } }, ...o });

test('parity: every builder option is valid, survives saving, and trades exactly as recorded', async () => {
  assert.deepEqual([...OPS].sort(), [...OPERATORS].sort()); assert.equal(Object.keys(golden).length, CASES.length);
  const db = fakeDb();
  for (const doc of CASES) {
    const v = checkStrategy(doc); assert.deepEqual(v.errors, [], doc.name);
    const { id } = await lab.saveStrategy(db, 'u', { doc, id: 'x' }), back = JSON.parse(JSON.stringify(await lab.getStrategy(db, id)));
    assert.deepEqual(traded(back.doc || back), golden[doc.name], doc.name);
  }
});
test('checks: each problem points at its field', () => {
  const at = (o) => checkStrategy(strat(o)).problems.filter((p) => p.level === 'error').map((p) => p.path);
  const sma = (length) => ({ left: price, op: 'gt', right: { kind: 'primitive', name: 'sma', params: { length } } });
  assert.deepEqual(at({ entry: { logic: 'AND', rules: [] } }), ['entry']);
  assert.deepEqual(at({ entry: { logic: 'AND', rules: [over(1), sma(0)] } }), ['entry.rules.1.right.params.length']);
  assert.deepEqual(at({ entry: { logic: 'AND', rules: [{ logic: 'OR', rules: [sma(2.5)] }] } }), ['entry.rules.0.rules.0.right.params.length']);
  assert.deepEqual(at({ entry: { logic: 'ATLEAST', k: 3, rules: [over(1), over(2)] } }), ['entry.k']);
  assert.deepEqual(at({ entry: { logic: 'AND', rules: [over('')] } }), ['entry.rules.0.right.value']);
  assert.deepEqual(at({ risk: { targets: [{ fraction: 0.7, r_multiple: 1 }, { fraction: 0.7, r_multiple: 2 }] } }), ['risk.targets.0', 'risk.targets.1', 'risk.targets']);
  assert.ok(checkStrategy(strat({ risk: {} })).problems.some((p) => p.level === 'warning')); assert.equal(checkStrategy(strat({ entry: { rules: [] } }), { draft: true }).ok, true);
});
test('how long a found stock can be bought', () => {
  const b = BARS.slice(0, 40), find = (i, min = 5) => ({ day: date(i), min });
  const open = (finds, rule) => { const w = dailyWindow(b, finds, rule); return b.map((_, i) => i).filter((i) => i > 0 && w.canEnter(i, i - 1)); };
  assert.deepEqual(open([find(35)], {}), [36, 37, 38, 39], 'watch: any time after');
  assert.deepEqual(open([find(10)], { policy: 'event', days: 3 }), [11, 12, 13]);
  assert.deepEqual(open([find(10), find(11), find(12)], { policy: 'event', days: 2 }), [11, 12], 'staying on the list is one event');
  assert.deepEqual(open([find(10), find(20)], { policy: 'event', days: 2 }), [11, 12, 21, 22], 'coming back is a new one');
  assert.deepEqual(open([find(10), find(11), find(12)], { policy: 'refresh', days: 2 }), [11, 12, 13, 14]);
  const w = dailyWindow(b, [find(10, 400)], {}); assert.equal(w.canEnter(10, 10), false, 'found after the close: that close is gone'); assert.equal(w.findFor(11, 10).min, 400);
  assert.deepEqual(policyOf({ policy: 'event', days: 900 }), { policy: 'event', days: 60, alreadyTrue: 'skip' }); assert.equal(dailyWindow(b, null, {}), null);
});
test('a condition already true when the stock is found: counted, and bought only if asked', () => {
  const b = Array.from({ length: 80 }, (_, i) => ({ t: BARS[0].t + i * DAY, o: 110, h: 111, l: 109, c: 110, v: 1 })), canEnter = (e) => e >= 50;
  const no = simulate(b, strat(), { canEnter }), yes = simulate(b, strat(), { canEnter, alreadyTrue: 'enter' });
  assert.deepEqual([no.trades.length, no.alreadyTrue], [0, 1]); assert.deepEqual([yes.trades.length, yes.trades[0].entryBar], [1, 50]);
});
test('versions: kept, listed with what changed, compared; the run knows which one it used', async () => {
  const db = fakeDb(), a = strat(), b = strat({ risk: { sl: { type: 'pct', value: 8 } } });
  await lab.saveStrategy(db, 'u', { doc: a, id: 'v' }); await lab.saveStrategy(db, 'u', { doc: b, id: 'v' });
  const l = await lab.listVersions(db, 'v'); assert.deepEqual(l.map((x) => x.version), [2, 1]); assert.ok(l[0].changed.includes('risk.sl.value'));
  assert.ok((await lab.compareVersions(db, 'v', 1, 2)).changes.some((c) => c.path === 'risk.sl.value' && c.from === 5 && c.to === 8)); await assert.rejects(lab.compareVersions(db, 'v', 1, 9), /no version 9/);
  assert.equal(rulesHash(a), rulesHash({ ...a, name: 'other', id: 'z' })); assert.notEqual(rulesHash(a), rulesHash(b)); assert.deepEqual(diffDocs(a, a), []); assert.equal(shownFill('live'), 'close');
  const run = async (doc) => (await lab.runBacktestApi(db, 'u', { strategy: { ...doc, id: 'v' }, universe: { kind: 'symbols', symbols: ['AAA'] }, start: date(0), end: date(399) }, { getBars: async () => ({ bars: BARS }) })).report.run;
  const r1 = await run(a), again = await run(a), r2 = await run(b), r3 = await run(strat({ side: 'short' }));
  assert.deepEqual([r1.strategy.version, r2.strategy.version, r3.strategy.version, r3.strategy.unsaved], [1, 2, null, true]); assert.equal(r1.fingerprint, again.fingerprint); assert.notEqual(r1.fingerprint, r2.fingerprint);
  assert.equal(db.tables.lab_backtest.at(-1).spec.run.entryAssumption, 'desk'); assert.equal(r1.eligibility, null);
});

test('a screener the user built: its finds can be tested at once, daily and in minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T16:00:00Z') });       // a market day: on a weekend no stock is found, and this test would fail
  // its scan finds two stocks today, through the same code the scheduler runs
  const db = fakeDb({ radar_screener: [{ id: 'mine', kind: 'custom', name: 'My screener' }] });
  const f = stubFetch((url, body) => (url.includes('scan') ? { json: { data: ['AAA', 'BBB'].map((s) => tvRow('NYSE:' + s, body.columns, { name: s, close: 110, change: 5, volume: 1e6 })) } } : { status: 404, json: {} })); t.after(f.restore);
  await runScreener(db, 'u', { key: 'mine', filters: [], sort: { sortBy: 'change', sortOrder: 'desc' } });
  assert.equal(db.tables.radar_register.length, 2, 'recorded');
  const today = db.tables.radar_register[0].day; db.rpc = async () => ({ error: null, data: [['now', 'mine', today, 2]] });
  assert.deepEqual((await screens(db)).map((s) => [s.screen, s.name, s.group, s.members]), [['mine', 'My screener', 'now', 2]], 'in the Lab’s list');
  await assert.rejects(runIntraday(db, 'u', { screen: 'mine', strategy: strat(), interval: '5' }), /start tomorrow/);

  // days later: move the finds to a past session, with the prices Radar saves every night
  const d = '2026-12-08', open = Date.parse(d + 'T14:30:00Z') / 1000; for (const r of db.tables.radar_register) { r.day = d; r.first_seen = d + 'T14:46:20Z'; }
  db.tables.radar_snapshot_label = ['AAA', 'BBB'].map((ticker) => ({ ticker, day: d, bars: Array.from({ length: 78 }, (_, i) => { const p = i > 20 ? 105 : 99; return { t: open + i * 300, o: p, h: p, l: p, c: p, v: 10 }; }) }));
  const m = await runIntraday(db, 'u', { screen: 'mine', strategy: strat(), interval: '5', start: '2026-12-01', end: '2026-12-20' });
  assert.deepEqual(m.trades.map((x) => [x.ticker, x.firstSeen, x.entryEt]), [['AAA', '09:46', '11:20'], ['BBB', '09:46', '11:20']]); assert.equal(m.report.fetch.fromRadar, 2); assert.equal(m.report.run.provider, 'Radar’s saved 5-minute prices');
  assert.equal(m.report.run.screener.name, 'My screener'); assert.equal(m.report.run.screener.versions.length, 1); assert.equal(m.report.run.status, 'completed');

  const at = Date.parse(d + 'T14:30:00Z') / 1000, bars = Array.from({ length: 90 }, (_, i) => { const p = i > 82 ? 105 : 99; return { t: at + (i - 80) * DAY, o: p, h: p, l: p, c: p, v: 10 }; });
  const r = await lab.runBacktestApi(db, 'u', { strategy: strat(), universe: { kind: 'screener', screen: 'mine', start: '2026-12-01', end: '2026-12-20' }, start: '2026-12-01', end: '2026-12-20', eligibility: { policy: 'event', days: 5 } }, { getBars: async () => ({ bars }) });
  assert.equal(r.trades.length, 2); assert.equal(r.trades[0].foundDay, d); assert.equal(r.report.run.eligibility.policy, 'event'); assert.equal(r.report.run.screener.days, 1);
  await assert.rejects(lab.runBacktestApi(db, 'u', { strategy: strat(), universe: { kind: 'screener', screen: 'nothing' } }, {}), /not recorded any stocks/);
});
test('finds: only what a screener found at its own times; the old desk’s record stands apart', async () => {
  const at = (ticker, seen, last = seen) => ({ screener: 'trend-leaders', ticker, day: '2026-12-01', first_seen: `2026-12-01T${seen}Z`, last_live: `2026-12-01T${last}Z`, rules: 'r1' });
  const db = fakeDb({ radar_history: [{ screen: 'trend', ticker: 'A', day: '2026-10-01', first_seen_min: 3 }, { screen: 'trend', ticker: 'B', day: '2026-12-01', first_seen_min: 3 }],
    // 08:15 in New York is 13:15 UTC. Found at a look, seen before it and still there, gone again before it, seen after it, and a look that ended late
    radar_register: [at('LOOK', '13:15:08', '13:20:09'), at('EARLY', '11:43:25', '13:20:09'), at('GONE', '11:43:25', '12:00:00'), at('AFTER', '18:23:09'), at('LATE', '13:21:40')],
    radar_screener: [{ id: 'trend-leaders', kind: 'builtin', windows: [{ start: '08:15', end: '08:20', every: 5 }], timezone: 'America/New_York' }] });
  assert.deepEqual((await findsOf(db, 'trend-leaders')).map((x) => [x.ticker, x.min, x.src, x.rules]), [['EARLY', -75, 'radar', 'r1'], ['LATE', -69, 'radar', 'r1'], ['LOOK', -75, 'radar', 'r1']]);
  assert.deepEqual((await findsOf(db, 'old:trend')).map((x) => [x.ticker, x.min, x.src]), [['A', 3, 'old desk'], ['B', 3, 'old desk']]);
  db.tables.radar_screener = []; assert.equal((await findsOf(db, 'trend-leaders')).length, 5, 'no times known, as for a deleted screener: nothing can be told apart');
});
test('5-minute prices join into 15-minute candles', () => {
  const b = [1, 2, 3, 4].map((k, i) => ({ t: 1796135400 + i * 300, o: k, h: k + 1, l: k - 1, c: k + 0.5, v: 10 }));
  assert.deepEqual(joinBars(b, 3), [{ t: 1796135400, o: 1, h: 4, l: 0, c: 3.5, v: 30 }, { t: 1796136300, o: 4, h: 5, l: 3, c: 4.5, v: 10 }]);
});
