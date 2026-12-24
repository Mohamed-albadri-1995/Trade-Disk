// Screener Evaluation — three different facts, in three tables that are never added together:
//   closing    where the price ENDED. Up, down and inside add to 100%.
//   excursion  how far it went at ANY moment on the way. Up and down can both happen.
//   firstTouch which level the reference trade met first: target, stop, or neither.
import { METHOD } from './method.mjs';
import { average, median } from './movement.mjs';

const share = (l, f) => (l.length ? l.filter(f).length / l.length : null);
const closing = (o) => ({ completed: o.length, strongUp: share(o, (x) => x.closing.band === 'up'), strongDown: share(o, (x) => x.closing.band === 'down'), inside: share(o, (x) => x.closing.band === 'inside'), exceptionalUp: share(o, (x) => x.closing.exceptional === 'up'), exceptionalDown: share(o, (x) => x.closing.exceptional === 'down'), meaningful: share(o, (x) => x.closing.meaningful), averageReturn: average(o.map((x) => x.closing.ret)), medianReturn: median(o.map((x) => x.closing.ret)) });
const excursion = (o) => { const E = o.map((x) => x.excursion), m = (k) => ({ average: average(E.map((e) => e[k])), median: median(E.map((e) => e[k])) }), t = (k) => median(E.map((e) => e[k]).filter((x) => x != null));
  return { completed: o.length, reachedUp: share(E, (e) => e.reachedUp != null), reachedDown: share(E, (e) => e.reachedDown != null), reachedBoth: share(E, (e) => e.reachedUp != null && e.reachedDown != null), longMfe: m('longMfe'), longMae: m('longMae'), shortMfe: m('shortMfe'), shortMae: m('shortMae'), timeToUp: t('reachedUp'), timeToDown: t('reachedDown') }; };
const firstTouch = (t) => ({ trades: t.length, target: share(t, (x) => x.exit === 'target'), stop: share(t, (x) => x.exit === 'stop'), neither: share(t, (x) => x.exit === 'time'), orderUnknown: share(t, (x) => x.ambiguous), timeToTarget: median(t.filter((x) => x.exit === 'target').map((x) => x.at)), timeToStop: median(t.filter((x) => x.exit === 'stop').map((x) => x.at)),
  costR: average(t.map((x) => x.costR)), costSources: [...new Set(t.map((x) => x.costSource))], borrow: t.some((x) => x.borrow) ? { verified: share(t, (x) => x.borrow?.status === 'verified'), why: tally(t.map((x) => x.borrow?.why).filter(Boolean)) } : null, label: t.find((x) => x.label)?.label || null });
const tally = (l) => { const m = {}; for (const k of l) m[k] = (m[k] || 0) + 1; return m; };
const ok = (o) => o?.status === 'ok';

// controls are described only for finds with enough of them, with those same finds beside them (matchedFinds)
export function describe(rows, { fewest } = METHOD.controls) {
  const own = rows.map((r) => r.outcome).filter(ok), pairs = rows.filter((r) => ok(r.outcome)).map((r) => ({ o: r.outcome, c: (r.controls || []).map((c) => c.outcome).filter(ok) })).filter((p) => p.c.length >= fewest), sets = pairs.map((p) => p.c), alike = pairs.map((p) => p.o);
  // each find's controls share one vote, however many it has
  const vote = (f) => { if (!sets.length) return null; const parts = sets.map((s) => { const { completed, ...x } = f(s); return x; }); return Object.fromEntries(Object.keys(parts[0]).map((k) => { const v = parts.map((p) => p[k]); return [k, v[0] && typeof v[0] === 'object' ? { average: average(v.map((x) => x.average)) } : average(v.filter((x) => x != null))]; })); };
  const touch = (side) => firstTouch(rows.map((r) => r.trades?.[side]).filter(ok)), missing = {}; for (const r of rows) if (!ok(r.outcome)) missing[r.outcome?.status || 'no-outcome'] = (missing[r.outcome?.status || 'no-outcome'] || 0) + 1;
  return { closing: { finds: closing(own), matchedFinds: closing(alike), controls: vote(closing) }, excursion: { finds: excursion(own), matchedFinds: excursion(alike), controls: vote(excursion) }, firstTouch: { long: touch('long'), short: touch('short') }, missing };
}
