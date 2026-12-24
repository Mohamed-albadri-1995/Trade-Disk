// Screener Evaluation — could this short really have been made? Proven from records, never from a flag.
// record: { symbol, date, recordedAt, available, feePctPerYear, source }
//   one stock on one day: when it was looked up (seconds), how many shares could be borrowed, the
//   yearly fee, and who said so.
// Verified needs ALL of:
//   • on the entry day, a record of THIS stock made that day and no later than the entry, with
//     enough shares for the reference position;
//   • for every later session the trade was held, a record of THIS stock made that day, for the fee
//     (the highest one, if there are several).
// Anything missing → unverified, with the reason. The verdict runs this check again by itself.
import { METHOD } from './method.mjs';
import { clock, nextSession, secondsAt } from './time.mjs';

const whole = (r) => !!r && typeof r.symbol === 'string' && typeof r.source === 'string' && r.source.trim() !== '' && Number.isFinite(r.recordedAt) && Number.isInteger(r.available) && r.available >= 0 && Number.isFinite(r.feePctPerYear) && r.feePctPerYear >= 0 && clock(r.recordedAt).day === r.date;
const nights = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// at: { symbol, session, minute }; held: every session from the entry to the exit, in order
export function checkBorrow({ at, price, held, records }, { borrow } = METHOD) {
  const no = (why) => ({ status: 'unverified', why, records: [], feePct: 0 });
  if (!at?.symbol || !at.session || !Number.isInteger(at.minute) || !(price > 0) || !held?.length || held[0] !== at.session) return no('trade-not-described');
  for (let i = 1; i < held.length; i++) if (held[i] !== nextSession(held[i - 1])) return no('a-held-day-is-missing');
  const own = (Array.isArray(records) ? records : []).filter((r) => r?.symbol === at.symbol), on = (day) => own.filter((r) => r.date === day && whole(r)), shares = Math.ceil(borrow.positionUsd / price);
  if (!own.length) return no('no-record-of-this-stock');
  const start = secondsAt(at.session, at.minute);
  const first = on(at.session).filter((r) => r.recordedAt <= start).sort((a, b) => b.recordedAt - a.recordedAt)[0]; if (!first) return no('no-record-before-the-entry-that-day');
  if (first.available < shares) return no('not-enough-shares');
  const used = [first]; for (const day of held.slice(1)) { const r = on(day).sort((a, b) => b.feePctPerYear - a.feePctPerYear)[0]; if (!r) return no('no-record-for-a-held-day'); used.push(r); }
  return { status: 'verified', why: null, shares, records: used, feePct: used.slice(0, -1).reduce((a, r, i) => a + r.feePctPerYear * nights(held[i], held[i + 1]) / 360, 0) };
}
