// Screener Evaluation — how often does the method see an advantage that is not there?
//   node tools/evaluation-null-check.mjs [reports=100] [lift=0] [theme=0.5] [out.json] [wild=0] [alone=0]
// Runs the complete process (matching, moves, costs, statistics, many-question correction, answer)
// on made-up markets from test/evaluation-null.mjs. Each report asks 5 screeners × 4 holding times ×
// 2 directions = 40 questions. No network, no database. Made-up markets test the arithmetic; they
// say nothing about whether U or any screener works on real prices.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { METHOD } from '../core/evaluation/method.mjs';
import { evaluate } from '../core/evaluation/verdict.mjs';
import { blockOf, clustered, falseDiscovery } from '../core/evaluation/stats.mjs';
import { nullMarket } from '../test/evaluation-null.mjs';

const method = METHOD, G = method.stats;
function naive(rows, side) {                    // every find-and-control pair as its own proof: the mistake to avoid
  const band = side === 'long' ? 'up' : 'down', hit = (o) => +(o.closing.band === band), x = rows.flatMap((r) => r.controls.map((c) => hit(r.outcome) - hit(c.outcome))), m = x.reduce((a, b) => a + b, 0) / x.length, v = x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1);
  return Math.abs(m) / Math.sqrt(v / x.length) > 1.96;
}
function days(rows, side) {                     // repeats handled, overlap of holding times forgotten
  const band = side === 'long' ? 'up' : 'down', hit = (o) => +(o.closing.band === band);
  return clustered(rows.flatMap((r) => r.controls.map((c) => ({ x: hit(r.outcome) - hit(c.outcome), w: 1 / r.controls.length, id: `${r.symbol}|${r.session}`, block: blockOf(r.sessionIndex, 1), find: r.symbol, control: c.symbol }))), G).p < 0.05;
}
function one(seed, lift, theme, wild, alone) {
  const { groups, matched } = nullMarket({ seed, lift, theme, wild, alone }), e = evaluate(groups), out = { matched, q: e.questions, by: {}, claims: 0, promising: 0, more: 0, why: {}, good: 0, primary: 0, anyRaw: 0, anyCorrected: 0, found: 0, better: 0 };
  for (const a of e.answers) { const L = a.evidence.all.lift, g = groups.find((x) => x.screener === a.screener && x.horizon === a.horizon).rows, b = (out.by[a.horizon] ||= { n: 0, ours: 0, naive: 0, days: 0, m2: 0, se2: 0 });
    b.n++; b.m2 += L.mean ** 2; b.se2 += L.se ** 2; if (L.p < 0.05) { b.ours++; out.anyRaw = 1; } if (naive(g, a.side)) b.naive++; if (days(g, a.side)) b.days++; if (a.q != null && a.q <= G.falseDiscovery) out.anyCorrected = 1;
    if (['preliminary', 'good', 'unfavorable'].includes(a.key)) out.claims++; if (a.key === 'good') out.good++; if (['preliminary', 'good'].includes(a.key)) out.promising++; if (L.low > 0 && L.mean >= METHOD.minLift && a.q <= G.falseDiscovery) { out.more++; const w = a.key === 'preliminary' ? 'promising' : a.why[0]; out.why[w] = (out.why[w] || 0) + 1; } if (a.side === 'long' && a.horizon === 5) { out.better += L.mean; if (a.key === 'preliminary') out.found++; } }
  return out;
}
if (!isMainThread) { for (const s of workerData.seeds) parentPort.postMessage(one(s, workerData.lift, workerData.theme, workerData.wild, workerData.alone)); } else {
  const N = +(process.argv[2] || 100), lift = +(process.argv[3] || 0), theme = +(process.argv[4] ?? 0.5), wild = +(process.argv[6] || 0), alone = +(process.argv[7] || 0), W = Math.min(4, availableParallelism()), all = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: { lift, theme, wild, alone, seeds: Array.from({ length: N }, (_, i) => 9000 + i).filter((_, i) => i % W === w) } }).on('message', (m) => all.push(m)).on('error', no).on('exit', ok))));
  const pct = (a, b) => +(100 * a / b).toFixed(1), sum = (f) => all.reduce((a, x) => a + f(x), 0), by = {};
  for (const h of Object.keys(all[0].by)) { const t = (k) => sum((x) => x.by[h][k]), n = t('n'); by[h] = { questions: n, ours: pct(t('ours'), n), claimedErrorOverRealError: +Math.sqrt(t('se2') / t('m2')).toFixed(2), overlapForgotten: pct(t('days'), n), everyPairCounted: pct(t('naive'), n) }; }
  const out = { reports: N, questions: sum((x) => x.q), lift, theme, wild, alone, matchedPct: pct(sum((x) => x.matched), N), falseAlarmsPctPerQuestion: by, reportsWithAnAlarmPct: { beforeCorrection: pct(sum((x) => x.anyRaw), N), afterCorrection: pct(sum((x) => x.anyCorrected), N) }, reportsWithAClaimPct: pct(all.filter((x) => x.claims).length, N), promising: { reportsPct: pct(all.filter((x) => x.promising).length, N), questionsPct: pct(sum((x) => x.promising), sum((x) => x.q)) }, provenMoreStrongMoves: { questionsPct: pct(sum((x) => x.more), sum((x) => x.q)), andThen: all.reduce((a, x) => { for (const [k, v] of Object.entries(x.why)) a[k] = (a[k] || 0) + v; return a; }, {}) }, good: sum((x) => x.good), swing5long: { averageLiftPoints: +(100 * sum((x) => x.better) / N / 5).toFixed(1), calledPreliminaryPct: pct(sum((x) => x.found), N * 5) } };
  console.log(JSON.stringify(out, null, 1)); if (process.argv[5]) writeFileSync(process.argv[5], JSON.stringify(out, null, 1));
}
