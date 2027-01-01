// Trade-Disk — the home page's clock: is the US market open, when do the screeners look, when was a stock found. Every
// time it gives is a moment (a Date); the page shows it in the time zone of the phone or computer.
import { closeMinute, marketOpenDay, minuteIn, minutesOf, parts, zoneOf } from '../../core/calendar.mjs';

export { parts }; export const NY = 'America/New_York';
const DAY = 86400e3, OPEN = 570;

// the moment at which a clock in that zone shows this minute of this day
export function moment(day, min, zone = NY) {
  const want = Date.parse(`${day}T00:00:00Z`) + min * 60000; let t = want;
  for (let i = 0; i < 3; i++) { const p = parts(zone, new Date(t)); t += want - (Date.parse(`${p.date}T00:00:00Z`) + (p.hh * 60 + p.mm) * 60000); }
  return new Date(t);
}
export const clock = (d, zone) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone });
export const dayName = (d, zone) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone });
export const longDay = (day) => dayName(`${day}T12:00:00Z`, 'UTC');
export const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dateOf = (d, zone) => new Date(d).toLocaleDateString('en-CA', { timeZone: zone });
export const within = (ms) => { const m = Math.max(1, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
// today, tomorrow or the weekday, as this device sees it
export function when(d, now, zone) { const a = dateOf(d, zone); return a === dateOf(now, zone) ? 'today' : a === dateOf(+now + DAY, zone) ? 'tomorrow' : new Date(d).toLocaleDateString('en-GB', { weekday: 'long', timeZone: zone }); }

// { open, at }: open now and closing at that moment, or shut and opening then
export function market(now) {
  const p = parts(NY, now), min = p.hh * 60 + p.mm, close = closeMinute(p.date);
  if (marketOpenDay(p) && min >= OPEN && min < close) return { open: true, at: moment(p.date, close) };
  let t = Date.parse(`${p.date}T12:00:00Z`); if (!marketOpenDay(p) || min >= close) do t += DAY; while (!marketOpenDay(parts(NY, new Date(t))));
  return { open: false, at: moment(new Date(t).toISOString().slice(0, 10), OPEN) };
}

// What a screener is doing: its times on that day as moments, and whether it is looking, will look, or is done.
export function looks(s, day, now) {
  const zone = zoneOf(s.timezone), times = s.windows.map(([a, b]) => [moment(day, minutesOf(a), zone), moment(day, minutesOf(b), zone)]).sort((x, y) => x[0] - y[0]);
  const today = parts(zone, now).date === day, next = times.find(([, b]) => +b + 60000 > +now);
  return { times, state: !times.length ? 'never' : !today || !next ? 'done' : now >= next[0] ? 'now' : 'later' };
}

// The finds along the day, counted per quarter of an hour, from the first look (or the open) to the close.
export function along(screeners, day, step = 15) {
  const starts = screeners.flatMap((s) => s.windows.map(([a]) => minuteIn(NY, moment(day, minutesOf(a), zoneOf(s.timezone))))), first = Math.floor(Math.min(OPEN, ...starts) / 60) * 60, end = closeMinute(day);
  const bars = Array(Math.ceil((end - first) / step)).fill(0); for (const s of screeners) for (const [, at] of s.finds) { const i = Math.floor((minuteIn(NY, new Date(at)) - first) / step); bars[Math.max(0, Math.min(bars.length - 1, i))]++; }
  return { bars, from: moment(day, first), open: moment(day, OPEN), to: moment(day, end) };
}
