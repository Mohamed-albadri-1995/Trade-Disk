// Screener Evaluation — from finds to an answer, one direction and one holding time at a time.
// Good needs ALL of: more strong moves than similar stocks by at least 5 points, surely so after
// counting how many questions were asked, a reference trade that pays after costs, not owed to
// one stock or one day, and the same again on days nobody had seen when the method was fixed.
// The 100 / 30 / 30 gate opens a preliminary answer and nothing more.
import { METHOD } from './method.mjs';
import { average } from './movement.mjs';
import { clustered, falseDiscovery } from './stats.mjs';

const share = (l, f) => (l.length ? l.filter(f).length / l.length : null);
// row: { account, screener, rules, symbol, session, block, outcome, controls: [outcome], trades: { long, short } }
// block = the number of the h-session stretch the entry falls in
function part(rows, side, method) {
  const band = side === 'long' ? 'up' : 'down', done = rows.filter((r) => r.outcome?.status === 'ok'), hit = (o) => (o.band === band ? 1 : 0);
  const matched = done.map((r) => ({ ...r, c: (r.controls || []).filter((o) => o.status === 'ok') })).filter((r) => r.c.length), lifts = matched.map((r) => ({ x: hit(r.outcome) - average(r.c.map(hit)), block: r.block, symbol: r.symbol, session: r.session }));
  const trades = done.map((r) => ({ t: r.trades?.[side], block: r.block, symbol: r.symbol })).filter((r) => r.t?.status === 'ok'), wins = trades.filter((r) => r.t.r > 0).reduce((a, r) => a + r.t.r, 0), losses = -trades.filter((r) => r.t.r < 0).reduce((a, r) => a + r.t.r, 0);
  const without = (k) => { const g = Map.groupBy(lifts, (l) => l[k]); let worst = null; for (const key of g.keys()) { const rest = lifts.filter((l) => l[k] !== key), m = average(rest.map((l) => l.x)); if (m != null && (worst == null || m < worst)) worst = m; } return worst; };
  const cl = (f, l = done) => clustered(l.map((r) => ({ x: f(r), block: r.block, symbol: r.symbol })), method.stats);
  return {
    events: rows.length, completed: done.length, coverage: share(rows, (r) => r.outcome?.status === 'ok'), days: new Set(done.map((r) => r.session)).size, symbols: new Set(done.map((r) => r.symbol)).size, blocks: new Set(done.map((r) => r.block)).size,
    controlCoverage: done.length ? matched.length / done.length : null, unknownRules: rows.filter((r) => !r.rules).length,
    rate: cl((r) => hit(r.outcome)), control: matched.length ? average(matched.map((r) => average(r.c.map(hit)))) : null, matchedRate: matched.length ? average(matched.map((r) => hit(r.outcome))) : null,
    lift: clustered(lifts, method.stats), withoutBest: { symbol: without('symbol'), session: without('session') },
    trade: { ...clustered(trades.map((r) => ({ x: r.t.r, block: r.block, symbol: r.symbol })), method.stats), profitFactor: losses > 0 ? wins / losses : null, target: share(trades, (r) => r.t.exit === 'target'), stop: share(trades, (r) => r.t.exit === 'stop'), time: share(trades, (r) => r.t.exit === 'time'), ambiguous: share(trades, (r) => r.t.ambiguous), kinder: average(trades.map((r) => r.t.kinderR)), borrow: side === 'short' ? 'unverified' : null },
  };
}
const gateOf = (p, g, c) => [p.completed < g.events && 'few-finds', p.days < g.days && 'few-days', p.symbols < g.symbols && 'few-stocks', p.blocks < g.blocks && 'few-separate-periods', !(p.coverage >= g.coverage) && 'missing-outcomes', !(p.controlCoverage >= c.minCoverage) && 'few-controls'].filter(Boolean);

export function assess(rows, side, { method = METHOD } = {}) {
  if (new Set(rows.map((r) => r.account)).size > 1) throw new Error('two accounts must never be evaluated together');
  if (new Set(rows.map((r) => r.rules || null)).size > 1) throw new Error('finds made by different rules must be evaluated apart');
  const seen = method.frozenOn ? rows.filter((r) => r.session <= method.frozenOn) : rows, fresh = method.frozenOn ? rows.filter((r) => r.session > method.frozenOn) : [];
  return { side, method: method.version, provenance: rows.length && rows.every((r) => r.rules) ? 'known' : 'unknown', all: part(rows, side, method), development: part(seen, side, method), unseen: part(fresh, side, method) };
}

// a: assess(...); q: its false-discovery rate among every question asked in this report
export function decide(a, q, { method = METHOD } = {}) {
  const { all, unseen, development } = a, m = method.minLift, L = all.lift, short = gateOf(all, method.gate, method.controls), sure = q != null && q <= method.stats.falseDiscovery, say = (key, why) => ({ key, why: [].concat(why) });
  if (short.length || L.low == null) return say('insufficient', short.length ? short : 'few-separate-periods');
  if (L.high < 0 && L.mean <= -m && sure) return say('unfavorable', 'fewer-strong-moves-than-similar-stocks');
  if (L.high < m) return say('none', 'no-material-advantage-over-similar-stocks');
  if (!(L.low > 0 && L.mean >= m && sure)) return say('insufficient', 'too-uncertain');
  if (all.trade.high != null && all.trade.high <= 0) return say('none', 'moves-more-but-the-reference-trade-loses');
  const missing = [!method.frozenOn && 'method-not-frozen', a.provenance !== 'known' && 'unknown-rules', gateOf(unseen, method.gate, method.controls).length && 'few-unseen-finds', !(unseen.lift.low > 0 && unseen.lift.mean >= m) && 'not-confirmed-on-unseen-days', !(development.trade.mean > 0) && 'reference-trade-not-positive', !(unseen.trade.low > 0) && 'reference-trade-not-confirmed-on-unseen-days',
    !(all.withoutBest.symbol > 0 && all.withoutBest.session > 0) && 'owed-to-one-stock-or-day'].filter(Boolean);
  return missing.length ? say('preliminary', missing) : say('good', 'confirmed-on-unseen-days');
}

// groups: [{ screener, rules, track, horizon, rows }] → one answer per group and direction, and one
// per screener and track read from the holding time chosen in advance, never from the best one.
export function evaluate(groups, { method = METHOD } = {}) {
  const asked = groups.flatMap((g) => ['long', 'short'].map((side) => ({ g, a: assess(g.rows, side, { method }) }))), qs = falseDiscovery(asked.map((x) => x.a.all.lift.p));
  const answers = asked.map(({ g, a }, i) => ({ screener: g.screener, rules: g.rules || null, track: g.track, horizon: g.horizon, side: a.side, q: qs[i], evidence: a, ...decide(a, qs[i], { method }) }));
  const verdicts = [...Map.groupBy(answers.filter((x) => x.horizon === method.tracks[x.track].primary), (x) => `${x.screener}|${x.rules}|${x.track}`).values()].map(([l, s]) => {
    const has = (k) => [l, s].filter((x) => x.key === k).map((x) => x.side), good = has('good'), pre = has('preliminary');
    const key = good.length ? `good-${good.length === 2 ? 'both' : good[0]}` : pre.length ? `preliminary-${pre.length === 2 ? 'both' : pre[0]}` : l.key === s.key ? l.key : has('insufficient').length ? 'insufficient' : 'none';
    return { screener: l.screener, rules: l.rules, track: l.track, horizon: l.horizon, key, long: l.key, short: s.key, why: { long: l.why, short: s.why } };
  });
  return { method: method.version, questions: asked.length, answers, verdicts };
}
