// Screener Evaluation — from finds to an answer, one direction and one holding time at a time.
// Good needs ALL of: more strong closing moves than similar stocks by at least 5 points, surely so
// after counting how many questions were asked; the space around the entry leaning to that same side,
// by at least 5 points more than for similar stocks and surely so; a profit after stated costs when held
// to the end, without any stop or target; none of it owed to one stock, one day or one control; and the
// same again on days nobody had seen when the method was fixed. The finds that can be compared speak for themselves only: every other
// find counts as no advantage, so 14 points in half of the finds are 7 points for the screener. A draft method can never give Good. Nor can a short unless every
// trade's borrowing is proven by records, nor any answer before the fixed last day has passed.
// The 100 / 30 / 30 gate opens a preliminary answer and nothing more.
import { METHOD } from './method.mjs';
import { checkBorrow } from './borrow.mjs';
import { checkTests, matchReport, sameSnapshot } from './controls.mjs';
import { finalLook, intact } from './freeze.mjs';
import { average } from './movement.mjs';
import { describe } from './report.mjs';
import { blockOf, clustered, falseDiscovery, reaches, spanOf } from './stats.mjs';
import { PRICE_ONLY } from './trade.mjs';
import { SIDES, checkPlan, isOwn, planOf, testsFor, testsOf } from './plan.mjs';
import { clock, sameEntry } from './time.mjs';
import { trustedMethod } from './trusted.mjs';

const share = (l, f) => (l.length ? l.filter(f).length / l.length : null), ok = (o) => o?.status === 'ok', who = (x) => x.stock ?? x.symbol;
// row: { account, rules, symbol, stock?, session, sessionIndex, entry: { session, minute }, snapshot: { id, asOf },
//        measures, features: { key: number }, outcome,
//        controls: [{ symbol, stock?, measures, features, snapshot, entry, outcome }], holds: { long, short }, trades: { long, short } }
// stock = who it is under any name: a company that changed its name is one stock, never two. Without it, the symbol says who it is
// holds = held to the end (trade.mjs), what the answers read; trades = the reference trades, only described.
// For a short, EVERY find must be proven, not a share of them: one without a result or without a trade
// counts as unproven. The stock that was halted or could not be borrowed is just the one that matters.
// The check is run again here, on the records themselves: what the trade says about itself is not enough.
function borrowed(r, t, { method, track, horizon }) {
  if (!ok(r.outcome)) return 'no-outcome'; if (!ok(t)) return 'no-short-trade';
  if (t.held?.length !== (track === 'swing' ? horizon + 1 : 1)) return 'held-days-do-not-fit';
  const c = checkBorrow({ at: { symbol: r.symbol, session: r.entry.session, minute: r.entry.minute }, price: t.entry, held: t.held, records: t.borrow?.records }, method); return c.status === 'verified' ? null : c.why;
}
function part(rows, side, { method, span, tests, track, horizon }) {
  const band = side === 'long' ? 'up' : 'down', hit = (o) => (o.closing.band === band ? 1 : 0), above = (o) => o.excursion.above, onSide = (o) => (side === 'long' ? above(o) : 1 - above(o)), done = rows.filter((r) => ok(r.outcome)), block = (r) => blockOf(r.sessionIndex, span), id = (r) => `${r.symbol}|${r.session}`;
  const usable = done.map((r) => ({ r, c: (r.controls || []).filter((c) => ok(c.outcome)) })), matched = usable.filter((x) => x.c.length >= method.controls.fewest);
  // a find against each of its controls, in the same way for both comparisons: strong moves, and the space on this side of the entry
  const against = (f) => matched.flatMap(({ r, c }) => c.map((k) => ({ x: f(r.outcome) - f(k.outcome), w: 1 / c.length, id: id(r), block: block(r), find: who(r), control: who(k), session: r.session }))), pairs = against(hit), leans = against(onSide);
  const finds = (f) => (matched.length ? average(matched.map(({ r }) => f(r.outcome))) : null), controls = (f) => (matched.length ? average(matched.map(({ c }) => average(c.map((k) => f(k.outcome))))) : null);
  // every find whose end is known, also one without similar stocks or without a U: neither is needed to know what it gave
  const held = rows.map((r) => ({ t: r.holds?.[side], r })).filter(({ t }) => ok(t));
  const refused = side === 'short' ? rows.map((r) => borrowed(r, r.holds?.short, { method, track, horizon })) : [], why = {}; for (const w of refused) if (w) why[w] = (why[w] || 0) + 1;
  // what is left of a difference when the single most helpful stock, day or control is taken away
  const without = (l, k) => { let A = 0, W = 0; const g = new Map(); for (const p of l) { const e = g.get(p[k]) || [0, 0]; e[0] += p.x * p.w; e[1] += p.w; g.set(p[k], e); A += p.x * p.w; W += p.w; } let low = null; for (const [a, w] of g.values()) if (W - w > 1e-9) { const m = (A - a) / (W - w); if (low == null || m < low) low = m; } return low; }, best = (l) => ({ symbol: without(l, 'find'), session: without(l, 'session'), control: without(l, 'control') });
  // over: the difference counted over ALL finds. One that could not be compared, for whatever reason, counts as no advantage
  const cl = (l) => clustered(l, method.stats, { span }), all = (x) => ({ ...x, over: x.mean == null ? null : x.mean * matched.length / rows.length });
  return {
    events: rows.length, completed: done.length, coverage: share(rows, (r) => ok(r.outcome)), unknownRules: rows.filter((r) => !r.rules).length,
    // the evidence is the finds that could be compared, and nothing else
    compared: matched.length, days: new Set(matched.map(({ r }) => r.session)).size, symbols: new Set(matched.map(({ r }) => who(r))).size, blocks: new Set(matched.map(({ r }) => block(r))).size, match: matchReport(usable.map(({ r, c }) => ({ event: { ...r.measures, features: r.features, age: r.listAge }, controls: c })), tests, { method }),
    rate: cl(done.map((r) => ({ x: hit(r.outcome), id: id(r), block: block(r), find: who(r) }))), matchedRate: finds(hit), controlRate: controls(hit),
    lift: all(cl(pairs)), withoutBest: best(pairs),
    // above, controlAbove: the space above the entry, whichever side is asked; the difference itself is counted towards this side
    lean: { ...all(cl(leans)), above: finds(above), controlAbove: controls(above), withoutBest: best(leans) },
    hold: { ...cl(held.map(({ t, r }) => ({ x: t.net, id: id(r), block: block(r), find: who(r) }))), costed: held.length > 0 && held.every(({ t }) => t.costSource), borrow: side === 'long' ? null : { status: rows.length && refused.every((w) => !w) ? 'verified' : 'unverified', verified: refused.filter((w) => !w).length, finds: rows.length, why } },
  };
}
const gateOf = (p, { gate: g }) => [p.compared < g.events && 'few-finds', p.days < g.days && 'few-days', p.symbols < g.symbols && 'few-stocks', p.blocks < g.blocks && 'few-separate-periods', !reaches(p.lift.worth, g.worth) && 'too-much-repeated-evidence', !(p.coverage >= g.coverage) && 'missing-outcomes', p.match.balance === 'poor' && 'controls-not-alike', p.match.features.some((f) => f.main && f.state === 'matched-away') && 'feature-matched-away'].filter(Boolean);

// asOf: the day the report is made, 'YYYY-MM-DD'. tests: what the screener tests (tests.mjs).
export function assess(found, side, { track, horizon, tests, asOf = null, method = METHOD }) {
  checkTests(tests); if (asOf && found.some((r) => r.session > asOf)) throw new Error('a find from after the day of the report');
  const final = finalLook(method, track, asOf), rows = found.filter((r) => !final.cutoff || r.session <= final.cutoff).map((r) => ({ ...r, listAge: sameSnapshot(r, r.controls || [], method) }));
  if (new Set(rows.map((r) => r.account)).size > 1) throw new Error('two accounts must never be evaluated together');
  if (new Set(rows.map((r) => r.rules || null)).size > 1) throw new Error('finds made by different rules must be evaluated apart');
  if (new Set(rows.map((r) => `${r.symbol}|${r.session}`)).size < rows.length) throw new Error('the same stock is there twice on one day: make candidates first');
  for (const r of rows) { sameEntry(r.entry, method); if (!Number.isInteger(r.sessionIndex)) throw new Error('a find needs the number of its session'); for (const c of r.controls || []) if (sameEntry(c.entry, method).session !== r.entry.session || c.entry.minute !== r.entry.minute) throw new Error('a control must start at the same minute as its find'); }
  const on = method.frozenOn, seen = on ? rows.filter((r) => r.session <= on) : rows, fresh = on ? rows.filter((r) => r.session > on) : [], o = { method, span: spanOf(track, horizon), tests, track, horizon }, all = part(rows, side, o);
  return { side, track, horizon, method: method.version, status: method.status, final, afterCutoff: found.length - rows.length, provenance: rows.length && rows.every((r) => r.rules) ? 'known' : 'unknown', all, development: on ? part(seen, side, o) : all, unseen: part(fresh, side, o) };
}

const alike = ({ match: m }) => ['good', 'fair'].includes(m.balance) && (m.sameSector == null || m.sameSector === 1), shown = ({ match: m }) => m.features.filter((f) => f.main).every((f) => f.state === 'differs');
// Weighs one question. It never says Good itself: with nothing missing it says preliminary, and
// `why` is empty. Not exported, so that only evaluate() below can turn that into Good.
// q: how likely luck is behind the strong moves, both: behind the strong moves and the direction together,
// each corrected for every question asked.
function weigh(a, q, both, method) {
  const { all, unseen, development } = a, m = method.minLift, L = all.lift, N = all.lean, H = all.hold, short = gateOf(all, method), safe = (x) => x != null && x <= method.stats.falseDiscovery, sure = safe(q), say = (key, why) => ({ key, why: [].concat(why) });
  if (short.length || L.low == null) return say('insufficient', short.length ? short : 'few-separate-periods');
  if (L.high < 0 && reaches(-L.mean, m) && sure) return say('unfavorable', 'fewer-strong-moves-than-similar-stocks');
  if (L.high < m) return say('none', 'no-material-advantage-over-similar-stocks');
  if (!(L.low > 0 && reaches(L.mean, m) && sure)) return say('insufficient', 'too-uncertain');
  // Wilder stocks have more strong moves up AND down, and that alone is no advantage: the space must lean to this side as well.
  if (N.high != null && N.high < m) return say('none', 'no-direction');
  if (!(N.low > 0 && reaches(N.mean, m) && safe(both))) return say('insufficient', 'direction-uncertain');
  if (H.high != null && H.high <= 0) return say('none', 'holding-loses');
  // the compared finds have shown it; is it still enough when the others count as no advantage?
  const thin = [!reaches(L.over, m) && 'small-over-all-finds', !reaches(N.over, m) && 'direction-small-over-all-finds'].filter(Boolean); if (thin.length) return say('insufficient', thin);
  if (!(H.mean > 0)) return say('insufficient', 'holding-earns-nothing');
  const missing = [method.status !== 'frozen' && 'method-is-a-draft', !method.frozenOn && 'method-not-frozen', method.status === 'frozen' && !intact(method) && 'method-changed-after-freezing', a.final.state !== 'reached' && a.final.state, method.calibration.status !== 'validated' && 'U-not-validated-at-the-entry-minute', a.provenance !== 'known' && 'unknown-rules', a.side === 'short' && H.borrow?.status !== 'verified' && 'borrow-not-verified', !H.costed && 'costs-not-stated',
    // each of these must hold for all finds AND for the unseen ones alone: what is missing there must not hide behind the rest
    ![all, unseen].every((p) => p.hold.n >= method.gate.coverage * p.completed) && 'holds-missing', !shown(all) && 'feature-difference-not-shown', !shown(unseen) && 'feature-difference-not-shown-on-unseen-days', !alike(all) && 'control-balance-not-shown', !alike(unseen) && 'control-balance-not-shown-on-unseen-days', gateOf(unseen, method).length && 'few-unseen-finds', !(unseen.lift.low > 0 && reaches(unseen.lift.over, m)) && 'not-confirmed-on-unseen-days', !(unseen.lean.low > 0 && reaches(unseen.lean.over, m)) && 'direction-not-confirmed-on-unseen-days', !(development.hold.mean > 0) && 'holding-not-positive', !(unseen.hold.low > 0) && 'holding-not-confirmed-on-unseen-days',
    ![all.withoutBest, N.withoutBest].every((b) => b.symbol > 0 && b.session > 0 && b.control > 0) && 'owed-to-one-stock-day-or-control'].filter(Boolean);
  return say('preliminary', missing);
}
// For looking at one question by hand. a: assess(...); q: its false-discovery rate. It can never be
// Good, whatever it is given: one question on its own cannot show how many were asked.
export function decide(a, q, { both = q, method = METHOD } = {}) { const k = weigh(a, q, both, method); return k.key === 'preliminary' ? { key: k.key, why: [...k.why, 'outside-a-full-report'] } : k; }

// Promising says two things at once: more strong moves to a side, AND more space on it. Luck needs only the weaker of the two
// to be luck, so that one stands for both and is corrected for every question asked, like the strong moves are. Without this,
// screeners that only pick wilder stocks looked promising by luck in 21 of 100 made-up reports. Half of the lean's p: each side
// is asked on its own, and luck to the other side is that side's question.
const weaker = ({ lift: L, lean: N }) => (L.p == null || N.p == null ? null : N.mean > 0 ? Math.max(L.p, N.p / 2) : 1);

// the short table says what the check above found, not what the trades say about themselves
const withBorrow = (borrow, r) => ({ ...r, firstTouch: { ...r.firstTouch, short: { ...r.firstTouch.short, borrow, label: borrow.status === 'verified' ? null : PRICE_ONLY } } });

// groups: [{ screener, rules, track, horizon, rows }] → one answer per group and direction, and one
// per screener and track read from the holding time chosen in advance, never from the best one.
// This is the ONLY place that can say Good: it checks the plan, assesses every question and makes the
// correction itself, from the finds. Nothing about how many were asked is taken from the caller.
// The whole plan must be there (plan.mjs), even when empty: leaving some out would hide how many
// questions were asked and make luck look like proof. Each track is corrected on its own.
// It takes finds and nothing else. The method is the one in the repository (trusted.mjs), what each
// screener tests is in the plan, and the day of the report is today: none can be handed in.
export function evaluate(groups, ...more) {
  if (more.length) throw new Error('evaluate takes only the finds: its method, plan and date are its own');
  const method = trustedMethod(), asOf = clock(Date.now() / 1000).day;
  const own = (g) => `${g.screener}|${g.rules || null}|${g.track}`;
  checkPlan(groups, method);
  if (new Set(groups.flatMap((g) => g.rows.map((r) => r.account))).size > 1) throw new Error('two accounts must never be evaluated together');
  const asked = groups.flatMap((g) => SIDES.map((side) => ({ g, a: assess(g.rows, side, { track: g.track, horizon: g.horizon, method, asOf, tests: isOwn(g.screener) ? testsFor(g.screener) : testsOf(planOf(method, g.track).find((p) => p.screener === g.screener)) }) }))), qs = asked.map(() => null), both = asked.map(() => null), of = {};
  for (const track of new Set(groups.map((g) => g.track))) { const at = asked.flatMap((x, i) => (x.g.track === track ? [i] : [])); of[track] = at.length; for (const [into, p] of [[qs, (all) => all.lift.p], [both, weaker]]) falseDiscovery(at.map((i) => p(asked[i].a.all))).forEach((q, k) => { into[at[k]] = q; }); }
  const judge = (a, i) => { const k = weigh(a, qs[i], both[i], method); return k.key === 'preliminary' && !k.why.length ? { key: 'good', why: ['confirmed-on-unseen-days'] } : k; };
  const answers = asked.map(({ g, a }, i) => ({ screener: g.screener, rules: g.rules || null, track: g.track, horizon: g.horizon, side: a.side, q: qs[i], both: both[i], evidence: a, ...judge(a, i), notCreditedTo: a.all.match.features.filter((f) => !f.main && f.state !== 'differs').map((f) => f.key) }));
  const verdicts = [...Map.groupBy(answers.filter((x) => x.horizon === method.tracks[x.track].primary), own).values()].map(([l, s]) => {
    const has = (k) => [l, s].filter((x) => x.key === k).map((x) => x.side), good = has('good'), pre = has('preliminary');
    const key = good.length ? `good-${good.length === 2 ? 'both' : good[0]}` : pre.length ? `preliminary-${pre.length === 2 ? 'both' : pre[0]}` : l.key === s.key ? l.key : has('insufficient').length ? 'insufficient' : 'none';
    return { screener: l.screener, rules: l.rules, track: l.track, horizon: l.horizon, key, long: l.key, short: s.key, why: { long: l.why, short: s.why } };
  });
  return { method: method.version, status: method.status, asOf, seal: method.seal || null, calibration: method.calibration.status, questions: asked.length, questionsByTrack: of, answers, verdicts, reports: groups.map((g) => withBorrow(answers.find((x) => x.screener === g.screener && x.rules === (g.rules || null) && x.track === g.track && x.horizon === g.horizon && x.side === 'short').evidence.all.hold.borrow, { screener: g.screener, rules: g.rules || null, track: g.track, horizon: g.horizon, ...describe(g.rows.filter((r) => !method.finalCutoff || r.session <= method.finalCutoff), method.controls) })) };
}
