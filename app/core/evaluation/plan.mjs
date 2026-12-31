// Screener Evaluation — the complete list of questions, fixed in advance.
// The correction for asking many questions is only honest if every question is in it. So a report
// must contain the whole plan: all built-in screeners, every holding time, both directions. Leaving
// a screener out would make the test easier for the others; adding one nobody planned could too.
// Swing and Intraday are two separate plans, each corrected on its own, so running one without the
// other changes nothing.
import { checkTests } from './controls.mjs';
import { deepFreeze } from './fixed.mjs';
import { TESTS } from './tests.mjs';

export const SIDES = Object.freeze(['long', 'short']);
export function planOf(method, track) {
  const plan = method.plan?.[track]; if (!Array.isArray(plan) || !method.tracks[track]) throw new Error(`there is no plan for ${track}`);
  const names = plan.map((p) => p.screener), missing = Object.keys(TESTS).filter((k) => !names.includes(k));
  if (missing.length) throw new Error(`the plan must hold every built-in screener; missing: ${missing.join(', ')}`);
  if (new Set(names).size < names.length) throw new Error('a screener is in the plan twice');
  for (const p of plan) testsOf(p); return plan;
}
// A screener you built yourself comes in without a line in the plan, as soon as it has finds, and is counted like the others. It is known
// as name~fingerprint of its rules: changed rules make it another screener, which starts from nothing. What it looks for is known from its
// own record alone: that day it picked the find, and it did not pick the similar stocks. The report has to hold every one there ever was, a
// deleted one too: the losers must stay in the count, or a survivor would look better than it is (tools/prices/nightly.mjs keeps that list)
const OWN = /^[^~|,]{1,80}~[0-9a-f]{10}$/, OWN_TESTS = deepFreeze({ drop: [], features: [{ key: 'picked', name: 'Passed all its rules that day', main: true, value: 'met' }], eligibility: [] });
export const isOwn = (screener) => OWN.test(screener);
export const testsFor = (screener) => (Object.hasOwn(TESTS, screener) ? TESTS[screener] : isOwn(screener) ? OWN_TESTS : null);
// What a screener tests: for a built-in one always tests.mjs, for your own what the plan says. Never what
// the caller says at the moment of asking.
export function testsOf(p) {
  if (Object.hasOwn(TESTS, p.screener)) { if (p.tests) throw new Error(`${p.screener} is built in and cannot be described otherwise`); return TESTS[p.screener]; }
  return checkTests(p.tests);
}
export const plannedQuestions = (method, track) => planOf(method, track).length * method.tracks[track].horizons.length * SIDES.length;

// While the method is a draft, a screener may come in several rule versions (each is asked, and
// counted). Once frozen, only the version named in the plan is allowed.
export function checkPlan(groups, method) {
  if (!groups.length) throw new Error('there is nothing to evaluate');
  for (const [track, l] of Map.groupBy(groups, (g) => g.track)) {
    const plan = planOf(method, track), have = new Set(l.map((g) => g.screener)), missing = plan.filter((p) => !have.has(p.screener)).map((p) => p.screener), extra = [...have].filter((k) => !isOwn(k) && !plan.some((p) => p.screener === k));
    if (missing.length) throw new Error(`the ${track} report is incomplete; missing: ${missing.join(', ')}. A screener without finds goes in empty`);
    if (extra.length) throw new Error(`not in the ${track} plan: ${extra.join(', ')}`);
    if (method.status === 'frozen') for (const g of l) if (!isOwn(g.screener) && (g.rules || null) !== plan.find((p) => p.screener === g.screener).rules) throw new Error(`${g.screener}: only the planned rule version may be evaluated`);
    for (const [k, v] of Map.groupBy(l, (g) => `${g.screener}|${g.rules || null}`)) { const h = v.map((g) => g.horizon), all = method.tracks[track].horizons; if (h.length !== all.length || !all.every((x) => h.includes(x))) throw new Error(`${k}: every holding time must be there once`); }
  }
  if (groups.some((g) => g.tests || g.drop)) throw new Error('what a screener tests is said in the plan, not in the report');
  for (const g of groups) if (g.rows.some((r) => (r.rules || null) !== (g.rules || null))) throw new Error(`${g.screener}: a find made by other rules than its group says`);
}
