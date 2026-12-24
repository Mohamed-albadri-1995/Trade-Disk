// Screener Evaluation — freezing the method, once, together with its last day and its full plan.
// Reading a report every day until something turns up is a way of being fooled. So the last day that
// counts is fixed at the moment of freezing: finds after it are never used, no answer can be Good
// before every trade up to it has ended, and changing any number afterwards breaks the seal.
import { createHash } from 'node:crypto';
import { planOf } from './plan.mjs';
import { isSession, nextSession } from './time.mjs';

const sealOf = ({ seal, ...m }) => createHash('sha256').update(JSON.stringify(m)).digest('hex');
export const intact = (m) => m.status === 'frozen' && !!m.seal && m.seal === sealOf(m);

// plan: { swing: [{ screener, rules }], … } — all built-in screeners, each with the rule version under test
export function freeze(draft, { frozenOn, finalCutoff, plan }) {
  if (draft.status !== 'draft') throw new Error('this method is already frozen: a change needs a new version');
  if (draft.calibration.status !== 'validated') throw new Error('U must first be validated at the entry minute');
  if (!frozenOn || !finalCutoff || !isSession(finalCutoff) || !(finalCutoff > frozenOn)) throw new Error('freezing needs its date and a last session after it');
  const tracks = Object.keys(plan || {}); if (!tracks.length) throw new Error('freezing needs the full plan');
  for (const t of tracks) if (planOf({ ...draft, plan }, t).some((p) => !p.rules)) throw new Error('every planned screener needs its rule version');
  const m = { ...draft, status: 'frozen', frozenOn, finalCutoff, plan: structuredClone(plan) }; return Object.freeze({ ...m, seal: sealOf(m) });
}

// The one look that can prove something: after the longest hold of the last find has ended.
export function finalLook(method, track, asOf = null) {
  const cutoff = method.finalCutoff || null; if (!cutoff) return { cutoff, after: null, state: 'no-fixed-final-cutoff' };
  let after = cutoff; if (track === 'swing') for (let i = 0; i < Math.max(...method.tracks.swing.horizons); i++) after = nextSession(after);
  return { cutoff, after, state: asOf && asOf > after ? 'reached' : 'final-look-not-reached' };
}
