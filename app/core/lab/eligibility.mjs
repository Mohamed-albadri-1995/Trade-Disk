// Trade-Disk — how long a stock may be traded after a screener found it. A screener names a
// stock at a moment; treating it as a permanent list, or forgetting the moment, gives a test
// that could not have been traded. Every test on a screener states one of these.
export const POLICIES = [
  { id: 'watch', label: 'Until the end of the test', about: 'Once found, the stock can be bought any time later.' },
  { id: 'event', label: 'For a few days after it appears', about: 'Only the next days after it appears. Staying on the list does not extend it; coming back later starts again.', days: true },
  { id: 'refresh', label: 'For a few days, renewed each time', about: 'Every day it is on the list starts the days again.', days: true },
];
export const ALREADY = [{ id: 'skip', label: 'Wait for a new signal' }, { id: 'enter', label: 'Buy at the first chance' }];
export function policyOf(p = {}) {
  const id = POLICIES.some((x) => x.id === p?.policy) ? p.policy : 'watch', days = Math.min(60, Math.max(1, Math.round(+p?.days) || 5));
  return { policy: id, ...(id === 'watch' ? {} : { days }), alreadyTrue: p?.alreadyTrue === 'enter' ? 'enter' : 'skip' };
}

const etDate = (sec) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// finds: [{ day, min }] for one stock. → { canEnter(entryBar, signalBar), findFor(entryBar, signalBar) }
// A signal counts from the close of the day it was found; a fill AT that close needs the
// stock to have been found before it (min < 390).
export function dailyWindow(bars, finds, rule) {
  if (!finds?.length) return null;
  const { policy, days } = policyOf(rule), dates = bars.map((b) => etDate(b.t)), windows = [];
  let lastIdx = null;
  for (const f of [...finds].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    const i = dates.findIndex((d) => d >= f.day); if (i < 0) continue;
    const again = lastIdx != null && i - lastIdx <= 1; lastIdx = i;          // still on the list since the last session
    if (policy === 'watch' && windows.length) continue;
    if (policy === 'event' && again) continue;
    windows.push({ f, i, sameDay: dates[i] === f.day, end: policy === 'watch' ? Infinity : dates[i] === f.day ? i + days : i + days - 1 });
  }
  const findFor = (e, s) => windows.findLast((w) => e <= w.end && (s > w.i || (s === w.i && (!w.sameDay || e > s || (w.f.min ?? 0) < 390))))?.f || null;
  return { canEnter: (e, s) => !!findFor(e, s), findFor };
}
