// Trade-Disk — where a register chart opens. Shared by Radar and Lab (ui-radar/src and
// ui-lab/src hold the same copy); plain JS so it is tested under Node.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// the US market's calendar day and minutes from the 09:30 open, for a bar time (seconds)
export const etDayOf = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
export const etMinOf = (t) => { const [h, m] = new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).split(':').map(Number); return (h % 24) * 60 + m - 570; };

// Where the chart should open: on the day the stock was on the register (daily view), or
// on the minute it was first seen that day (minute views). null when not in the bars.
export function registerFocus(bars, pick, tf) {
  if (!pick || !bars.length) return null;
  if (tf === 'D') {
    const i = bars.findIndex((b) => etDayOf(b.t) === pick.day);
    return i >= 0 ? { index: i, label: `▼ on the register ${pick.day}` } : null;
  }
  // the same anchor in every minute view; with no recorded first-seen time, the day's 09:30 open
  const known = pick.firstSeenMin != null;
  let i = -1;
  if (known) bars.forEach((b, k) => { if (etDayOf(b.t) === pick.day && etMinOf(b.t) <= pick.firstSeenMin) i = k; });   // the candle that CONTAINS the minute (09:36 is in the 09:30 candle at 15m)
  if (i < 0) i = bars.findIndex((b) => etDayOf(b.t) === pick.day && etMinOf(b.t) >= (known ? pick.firstSeenMin : 0));
  if (i < 0) return null;
  return { index: i, label: known ? `▼ first seen ${pick.firstSeen || ''} ET` : `▼ ${pick.day} open (first-seen time not recorded)` };
}

// The window a chart opens on: `count` bars (all when 0), placed so `focusIndex` sits a
// little right of centre (there is more to read after a stock shows up than before).
// share: how much of the window lies before the focus, for a chart that must show a known stretch.
export function initialView(len, focusIndex = null, count = 0, share = 0.6) {
  const n = count > 0 ? Math.min(count, len) : len;
  if (focusIndex == null || focusIndex < 0) return { start: Math.max(0, len - n), count: n };
  return { start: clamp(focusIndex - Math.floor(n * share), 0, Math.max(0, len - n)), count: n };
}

// What the candles themselves say: the date and hours they cover and the regular-hours
// open/high/low/close, read from their own timestamps, never from what was asked for.
// `wrongDay` is set if they are not from the day the chart is about.
export function candleFacts(bars, day) {
  if (!bars.length) return null;
  const hm = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
  const a = bars[0], z = bars.at(-1), reg = bars.filter((b) => etMinOf(b.t) >= 0 && etMinOf(b.t) < 390);
  const date = new Date(a.t * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return { date, from: hm(a.t), to: hm(z.t), wrongDay: [a, z].some((b) => etDayOf(b.t) !== day),
    open: reg[0]?.o ?? null, high: reg.length ? Math.max(...reg.map((b) => b.h)) : null, low: reg.length ? Math.min(...reg.map((b) => b.l)) : null, close: reg.at(-1)?.c ?? null };
}
