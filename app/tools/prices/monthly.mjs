// Price research — the numbers are new after every trading day, the verdict only once a month.
// Looking for a yes every single day finds one by luck sooner or later. So what the report says in words (labels, reasons, headline, which side
// wins) is taken once, at the first update after a month's last trading day, kept as verdict/<day>, and shown unchanged until the next one.
// A new method needs a new verdict at once. A screener or holding time that came later has none yet, and the page says so.
import { nextSession } from '../../core/evaluation/time.mjs';

const month = (d) => d.slice(0, 7), last = (d) => month(nextSession(d)) !== month(d);       // the last trading day of its month
export const monthEnd = (from) => { let d = from; while (!last(d)) d = nextSession(d); return d; };
export const isDue = (sessions, made, method) => !made || made.method !== method || made.until < (sessions.findLast(last) ?? '');
const each = (view, f) => Object.fromEntries(Object.entries(view.cards).map(([h, l]) => [h, f(h, l)]));

export const take = (view, until) => ({ until, method: view.method, cards: each(view, (h, l) => Object.fromEntries(l.map((c) => [c.key, { label: c.label, headline: c.headline, text: c.text, side: c.space.side, up: { label: c.up.label, why: c.up.why }, down: { label: c.down.label, why: c.down.why } }]))) });
const NONE = { label: 'Insufficient data', headline: 'No verdict yet', text: 'The first one comes after the last trading day of the month.', side: null, up: { label: 'Insufficient data', why: [] }, down: { label: 'Insufficient data', why: [] } };
export function give(view, made, sessions) {
  const until = sessions.at(-1); return { ...view, verdict: { until: made.until, next: monthEnd(last(until) ? nextSession(until) : until), numbers: until }, cards: each(view, (h, l) => l.map((c) => { const v = made.cards[h]?.[c.key] || NONE; return { ...c, label: v.label, headline: v.headline, text: v.text, space: { ...c.space, side: v.side }, up: { ...c.up, ...v.up }, down: { ...c.down, ...v.down } }; })) };
}
// the verdict that counts now; made anew and stored if it is time
export function verdictOf(store, view, sessions) {
  const f = store.list('verdict').at(-1), made = f ? store.read(`verdict/${f}`) : null; if (!isDue(sessions, made, view.method)) return give(view, made, sessions);
  const now = take(view, sessions.at(-1)); if (made?.until === now.until) throw new Error(`there is already a verdict of ${now.until} by another method`); store.write(`verdict/${now.until}`, now); return give(view, now, sessions);
}

// For the tab in the tool: a small summary that opens at once, and one part for each card with the stocks behind it
export function partsOf(view) {
  const parts = {}, pick = (facts, l) => { for (const r of l) for (const x of [r, ...r.c]) facts[`${x.s}|${r.f}`] = view.facts[`${x.s}|${r.f}`]; return facts; };
  const cards = each(view, (h, l) => l.map((c, i) => { const { rows, left, other, ...card } = c, x = other && (({ rows: _, ...o }) => o)(other); parts[`${h}_${i}`] = { rows, left, ...(other ? { other: other.rows } : {}), facts: pick(pick({}, rows), other?.rows || []) }; return { ...card, ...(x ? { other: x } : {}) }; }));
  return { summary: { ...view, facts: {}, cards }, parts };
}
