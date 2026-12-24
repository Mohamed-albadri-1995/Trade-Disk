// Screener Evaluation — freezing the method, once, together with its last day and its full plan.
// Reading a report every day until something turns up is a way of being fooled. So the last day that
// counts is fixed at the moment of freezing: finds after it are never used, no answer can be Good
// before every trade up to it has ended, and changing any number afterwards breaks the seal.
import { createHash } from 'node:crypto';
import { calibrate } from './calibration.mjs';
import { deepFreeze } from './fixed.mjs';
import { planOf } from './plan.mjs';
import { isSession, nextSession } from './time.mjs';

const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex'), sealOf = ({ seal, ...m }) => hash(m);
export const intact = (m) => m.status === 'frozen' && !!m.seal && m.seal === sealOf(m);

// plan: { swing: [{ screener, rules, tests? }], … } — all built-in screeners, each with the rule version
//       under test; one of your own also says what it tests
// evidence: the recorded prices (calibration.mjs). They are measured here; no word about them is believed.
// The result is only a sealed description. It proves nothing until it is the release (release.mjs).
export function freeze(draft, { frozenOn, finalCutoff, plan, evidence } = {}) {
  if (draft.status !== 'draft') throw new Error('this method is already frozen: a change needs a new version');
  if (!frozenOn || !finalCutoff || !isSession(finalCutoff) || !(finalCutoff > frozenOn)) throw new Error('freezing needs its date and a last session after it');
  const tracks = Object.keys(plan || {}); if (!tracks.length) throw new Error('freezing needs the full plan');
  for (const t of tracks) if (planOf({ ...draft, plan }, t).some((p) => !p.rules)) throw new Error('every planned screener needs its rule version');
  for (const t of tracks) if (evidence?.track !== t) throw new Error(`U has no calibration evidence for ${t}`);
  const c = calibrate(evidence, { method: draft, until: frozenOn }); if (!c.ok) throw new Error(`the calibration evidence does not validate U: ${c.problems[0]}`);
  const m = structuredClone({ ...draft, status: 'frozen', frozenOn, finalCutoff, plan, calibration: { status: 'validated', evidence: hash(evidence), source: evidence.source, universe: evidence.universe.id } });
  return deepFreeze({ ...m, seal: sealOf(m) });
}

// The one look that can prove something: after the longest hold of the last find has ended.
export function finalLook(method, track, asOf = null) {
  const cutoff = method.finalCutoff || null; if (!cutoff) return { cutoff, after: null, state: 'no-fixed-final-cutoff' };
  let after = cutoff; if (track === 'swing') for (let i = 0; i < Math.max(...method.tracks.swing.horizons); i++) after = nextSession(after);
  return { cutoff, after, state: asOf && asOf > after ? 'reached' : 'final-look-not-reached' };
}
