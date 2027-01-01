// The complete process on made-up markets where no screener knows anything: 40 questions a report.
// The larger measurement is tools/evaluation-null-check.mjs.
import { test } from 'node:test';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import assert from 'node:assert/strict';
import { evaluate } from '../core/evaluation/verdict.mjs';
import { nullMarket } from './evaluation-null.mjs';

const WORKERS = 4;
function one({ seed, lift, wild = 0 }) { const e = evaluate(nullMarket({ seed, lift, wild, stocks: 160, sectors: 4, sessions: 90, perDay: 5 }).groups), n = (f) => e.answers.filter(f).length; return { asked: e.questions, raw: n((a) => a.evidence.all.lift.p < 0.05), alarm: n((a) => a.q != null && a.q <= 0.05), good: n((a) => a.key === 'good'), promising: n((a) => a.key === 'preliminary'), direction: n((a) => a.why.includes('no-direction') || a.why.includes('direction-uncertain')), seen: n((a) => a.horizon === 5 && a.side === 'long' && a.key === 'preliminary') }; }
const run = async (jobs) => { const out = []; await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, i) => i % WORKERS === w) }).on('message', (m) => out.push(m)).on('error', no).on('exit', ok)))); assert.equal(out.length, jobs.length); return (k) => out.reduce((a, x) => a + (typeof k === 'function' ? k(x) : x[k]), 0); };
if (!isMainThread) for (const j of workerData) parentPort.postMessage(one(j)); else {
  test('no advantage: across screeners, directions and holding times, false alarms stay rare', async () => {
    const N = 20, t = await run(Array.from({ length: N }, (_, i) => ({ seed: 300 + i, lift: 0 }))); assert.equal(t('asked'), 40 * N);
    assert.ok(t('raw') / t('asked') <= 0.065, `${t('raw')} of ${t('asked')} questions`); assert.ok(t('raw') > 0, 'a method that never raises an alarm is blind, not careful'); assert.ok(t((x) => +(x.alarm > 0)) <= 3, 'reports with a false alarm'); assert.equal(t('good'), 0);
  });
  test('only wilder stocks: more strong moves both ways are proven, and still nothing is promising', async () => {
    const N = 12, t = await run(Array.from({ length: N }, (_, i) => ({ seed: 500 + i, lift: 0, wild: 0.6 }))); assert.ok(t('alarm') >= 0.3 * t('asked'), `${t('alarm')} of ${t('asked')} have more strong moves`); assert.ok(t('direction') >= 5 * N, `${t('direction')} stopped by number 4`); assert.ok(t((x) => +(x.promising > 0)) <= 1, 'reports fooled by luck');
  });
  test('a large real advantage is seen through the same process', async () => { const t = await run([700, 701, 702, 703].map((seed) => ({ seed, lift: 0.6 }))); assert.ok(t('seen') >= 15, `${t('seen')} of 20`); });
}
