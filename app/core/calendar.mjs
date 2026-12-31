// Trade-Disk — the US market calendar: which ET days trade, and when scan results belong
// to "today". One place, used by the scheduler and the daily register.

// Full-day NYSE closures (ET dates). Extend this each year from the exchange's published calendar.
export const MARKET_HOLIDAYS = new Set([
  '2024-01-01', '2024-01-15', '2024-02-19', '2024-03-29', '2024-05-27', '2024-06-19', '2024-07-04', '2024-09-02', '2024-11-28', '2024-12-25',
  '2025-01-01', '2025-01-09', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26', '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',      // New Year's Day falls on a Saturday and is not observed
]);
// Half days: the market closes at 13:00 ET and after-hours trading ends at 17:00.
export const EARLY_CLOSES = new Set(['2024-07-03', '2024-11-29', '2024-12-24', '2025-07-03', '2025-11-28', '2025-12-24', '2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24']);
// the regular close, in minutes after midnight ET
export const closeMinute = (date) => (EARLY_CLOSES.has(date) ? 13 * 60 : 16 * 60);
export const marketOpenDay = (et) => et.weekday !== 'Sat' && et.weekday !== 'Sun' && !MARKET_HOLIDAYS.has(et.date);

// Clock parts in a timezone: weekday, hour, minute, ISO date. Throws on an unknown zone.
export function parts(tz, now = new Date()) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  let hh = +p.hour; if (hh === 24) hh = 0;                      // some ICU builds emit 24 at midnight
  return { weekday: p.weekday, hh, mm: +p.minute, date: `${p.year}-${p.month}-${p.day}` };
}

// Is the scanner showing TODAY's session? Only on a trading day between 04:00 ET (the
// pre-market opens) and the end of after-hours trading (20:00 ET, 17:00 on a half day). A scan at night, on a weekend or on a holiday returns
// the previous session's stocks, which must not be recorded as today's finds.
export function sessionIsToday(now = new Date()) {
  const et = parts('America/New_York', now);
  return marketOpenDay(et) && et.hh >= 4 && et.hh * 60 + et.mm < closeMinute(et.date) + 240;
}
// A saved schedule: its time zone (none, or a legacy 'device', is the market's own), "09:45" as a minute of the day,
// and the minute it is there right now.
export const zoneOf = (tz) => (!tz || tz === 'device' ? 'America/New_York' : tz);
export const minutesOf = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function minuteIn(timezone, now = new Date()) {
  let p;
  try { p = parts(zoneOf(timezone), now); } catch { p = parts('America/New_York', now); }
  return p.hh * 60 + p.mm;
}
// Is this moment inside a schedule's times? `late`: minutes allowed after the end. Without times there is nothing to be outside of.
export function inTimes(r, date, late = 0) {
  const at = minuteIn(r?.timezone, date), list = r?.windows || [];
  return !list.length || list.some((w) => at >= minutesOf(w.start) && at <= minutesOf(w.end) + late);
}
// The market days from `day` on: `day` itself and the n after it. Empty when `day` was no market day.
export function sessionsFrom(day, n) {
  const out = [];
  for (let t = Date.parse(day + 'T12:00:00Z'); out.length <= n; t += 86400e3) {
    const d = new Date(t), date = d.toISOString().slice(0, 10);
    if (marketOpenDay({ date, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] })) out.push(date); else if (!out.length) return [];
  }
  return out;
}
