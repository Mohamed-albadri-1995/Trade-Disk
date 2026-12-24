// Freezing the method: only recorded prices can validate U, and only the release file in the repository counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calibrate } from '../core/evaluation/calibration.mjs';
import { freeze, intact } from '../core/evaluation/freeze.mjs';
import { METHOD } from '../core/evaluation/method.mjs';
import { TESTS } from '../core/evaluation/tests.mjs';
import { secondsAt } from '../core/evaluation/time.mjs';
import { EVIDENCE, engine, prices } from './evaluation-release.mjs';

const at = (day, h, m) => secondsAt(day, h * 60 + m), PLAN = { swing: Object.keys(TESTS).map((screener) => ({ screener, rules: 'v1' })) }, PUT = { frozenOn: '2027-03-01', finalCutoff: '2028-02-01', plan: PLAN };
test('calibration: a word is not evidence; only recorded prices are, and they are measured', () => {
  const said = { ...METHOD, calibration: { status: 'validated' } }; for (const draft of [METHOD, said, { ...METHOD, calibration: { status: 'validated', evidence: 'a'.repeat(64), source: 'me' } }]) for (const evidence of [undefined, null, true, 'validated', { status: 'validated' }, { status: 'validated', ok: true, results: {} }]) assert.throws(() => freeze(draft, { ...PUT, evidence }), /no calibration evidence/);
  for (const evidence of [{ track: 'swing' }, { track: 'swing', ok: true, results: calibrate(EVIDENCE).results }]) assert.throws(() => freeze(said, { ...PUT, evidence }), /no recorded prices/); assert.throws(() => freeze(METHOD, { ...PUT, plan: { ...PLAN, intraday: PLAN.swing }, evidence: EVIDENCE }), /no calibration evidence for intraday/);
  const c = calibrate(EVIDENCE); assert.deepEqual([c.ok, c.problems, Object.keys(c.results).length], [true, [], 8]); for (const x of Object.values(c.results)) assert.ok(x.stocks === 100 && x.moves >= 500 && x.share > 0.1 && x.share < 0.2);
  const M = freeze(METHOD, { ...PUT, evidence: EVIDENCE }); assert.deepEqual([M.calibration.status, M.calibration.source, M.calibration.evidence.length], ['validated', 'made up for the tests', 64]); assert.ok(intact(M));
});
test('calibration: opening prices, holes, survivors, too little or a bad fit do not validate U', () => {
  const one = (change) => { const e = { ...EVIDENCE, stocks: EVIDENCE.stocks.map((s, i) => (i ? s : { ...s, sessions: s.sessions.map((x) => ({ ...x, prices: { ...x.prices } })) })) }; return change(e, e.stocks[0].sessions) || e; }, open = (d) => at(d, 9, 30);
  const bad = { 'the daily open instead of 09:35': [(e, l) => { for (const x of l) x.prices[575] = [x.prices[575][0], open(x.day)]; }, /not traded at that minute/], 'a price without its time': [(e, l) => { l[9].prices[575] = 50; }, /not traded at that minute/], 'ten minutes late': [(e, l) => { l[9].prices[575][1]; l[9].prices[575] = [50, at(l[9].day, 9, 45)]; }, /not traded at that minute/], 'another day’s time': [(e, l) => { l[9].prices[575] = [50, at(l[8].day, 9, 35)]; }, /not traded at that minute/],
    'a missing session': [(e, l) => { l.splice(50, 1); }, /session is missing/], 'only 09:35': [(e) => ({ ...e, stocks: e.stocks.map((s) => ({ ...s, sessions: s.sessions.map((x) => ({ ...x, prices: { 575: x.prices[575] } })) })) }), /at a later minute/], 'an entry before 09:35': [(e, l) => { l[0].prices[570] = [50, open(l[0].day)]; }, /before 09:35/],
    'only the survivors': [(e) => ({ ...e, universe: { ...e.universe, symbols: [...e.universe.symbols, ...Array.from({ length: 20 }, (_, i) => `GONE${i}`)] } }), /100 of 120 listed stocks/], 'stocks from nowhere': [(e) => ({ ...e, universe: { ...e.universe, symbols: e.universe.symbols.slice(1) } }), /not in the market list/], 'an undated list': [(e) => ({ ...e, universe: { ...e.universe, asOf: null } }), /dated market list/], 'a list made afterwards': [(e) => ({ ...e, universe: { ...e.universe, asOf: '2026-12-21' } }), /0 moves of 0 stocks/], 'no source': [(e) => ({ ...e, source: ' ' }), /source/], 'a stock twice': [(e) => ({ ...e, stocks: [...e.stocks, e.stocks[0]] }), /twice/],
    'too few stocks': [(e) => ({ ...e, stocks: e.stocks.slice(0, 99), universe: { ...e.universe, symbols: e.universe.symbols.slice(0, 99) } }), /99 stocks, 500 of 100 needed/], 'too short a history': [(e) => ({ ...e, stocks: e.stocks.map((s) => ({ ...s, sessions: s.sessions.slice(0, 150) })) }), /needed/], 'U far too small for what follows': [() => prices({ wild: (i) => (i < 120 ? 1 : 1 + i / 40) }), /% of moves are strong/], 'U far too big': [() => prices({ wild: (i) => 1 / (1 + (i / 60) ** 3) }), /% of moves are strong/] };
  for (const [name, [change, why]] of Object.entries(bad)) assert.throws(() => freeze(METHOD, { ...PUT, evidence: one(change) }), (e) => /does not validate U/.test(e.message) && why.test(e.message), name); assert.throws(() => freeze(METHOD, { ...PUT, frozenOn: '2024-06-03', evidence: EVIDENCE }), /after the freezing date/);
});
test('release: a changed method, plan, date or price in the repository is an error, not a frozen method', async () => {
  const groups = PLAN.swing.flatMap(({ screener }) => METHOD.tracks.swing.horizons.map((horizon) => ({ screener, rules: 'v1', track: 'swing', horizon, rows: [] }))), run = async (tamper) => (await engine({ ...PUT, tamper })).evaluate;
  assert.equal((await run(() => {}))(groups).status, 'frozen', 'untouched, it is accepted');
  const cases = { 'the cutoff moved': [(f) => { f.release = { ...f.release, finalCutoff: '2027-12-31' }; }, /its seal/], 'the seal removed': [(f) => { f.release = { ...f.release, seal: undefined }; }, /its seal/], 'one price changed': [(f) => { f.evidence = structuredClone(f.evidence); f.evidence.stocks[3].sessions[5].close *= 1.0001; }, /its seal/], 'a softer rule in the method': [(f, dir) => { const p = join(dir, 'method.mjs'); writeFileSync(p, readFileSync(p, 'utf8').replace('minLift: 0.05', 'minLift: 0.01')); }, /its seal/],
    'evidence replaced by a word': [(f) => { f.evidence = { status: 'validated' }; }, /no calibration evidence/], 'no evidence file': [(f) => { f.release = { ...f.release, evidence: undefined }; }, /names no evidence file/], 'a file elsewhere': [(f) => { f.release = { ...f.release, evidence: '../../x.json' }; }, /names no evidence file/] };
  for (const [name, [tamper, why]] of Object.entries(cases)) { const f = await run(tamper); assert.throws(() => f(groups), why, name); if (name === 'the seal removed') assert.throws(() => f(groups), why, 'and again: it never falls back to the draft'); }
});
