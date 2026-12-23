// Trade-Disk — the US market calendar: which ET days trade, and when scan results belong
// to "today". One place, used by the scheduler and the daily register.

// Full-day NYSE closures (ET dates). Extend this each year from the exchange's published calendar.
export const MARKET_HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
// Half days: the market closes at 13:00 ET and after-hours trading ends at 17:00.
export const EARLY_CLOSES = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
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
