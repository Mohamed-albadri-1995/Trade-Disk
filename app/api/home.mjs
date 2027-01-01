// Trade-Disk — the home page's one request: what each screener found on the latest market day, at its own times
// (core/finds.mjs), how the real trades went, and the newest test and Playbooks. It only reads, always as the signed-in user.
// Example trades never count as trades.
import { marketOpenDay, parts } from '../core/calendar.mjs';
import { ownTime } from '../core/finds.mjs';
import { listScreeners } from '../core/screeners.mjs';
import { allRows } from '../lib/pages.mjs';

const NY = 'America/New_York', DAY = 86400e3, chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const before = (day, n = 1) => new Date(Date.parse(`${day}T12:00:00Z`) - n * DAY).toISOString().slice(0, 10);

// The market day that began last. A day begins at 04:00 New York, when trading before the open starts.
export function latestDay(now = new Date()) {
  let t = now.getTime() - 4 * 3600e3; while (!marketOpenDay(parts(NY, new Date(t)))) t -= DAY;
  return parts(NY, new Date(t)).date;
}

async function finds(sb, day) {
  const [rows, saved] = await Promise.all([allRows(() => sb.from('radar_register').select('screener,ticker,first_seen,last_live').eq('day', day).order('screener').order('ticker')), sb.from('radar_screener').select('id,kind,name,windows,timezone').then(chk)]);
  const of = new Map(saved.map((s) => [s.id, s])), all = [...listScreeners().map((s) => [s.key, s.name]), ...saved.filter((s) => s.kind === 'custom').map((s) => [s.id, s.name])];
  return all.map(([id, name]) => {
    const s = of.get(id), own = rows.filter((r) => r.screener === id).map((r) => [r.ticker, ownTime(s, r.first_seen, r.last_live || r.first_seen)]).filter(([, at]) => at != null);
    return { id, name, windows: (s?.windows || []).map(({ start, end }) => [start, end]), timezone: s?.timezone || NY, finds: own.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)) };
  });
}

// The same sums as the Journal's own page (ui/src/lib.js, stats): closed trades, after fees, on the day they are kept under.
const sum = (l) => ({ n: l.length, net: Math.round(l.reduce((a, t) => a + t.net, 0) * 100) / 100, wins: l.filter((t) => t.net > 0).length });
async function trades(sb, now) {
  const today = parts(NY, now).date, weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7, week = before(today, weekday), month = `${today.slice(0, 7)}-01`;
  const cols = 'id,symbol,side,qty,net,date,status,batch', real = (l) => l.filter((t) => t.batch !== 'seed');
  const [since, open, newest] = await Promise.all([allRows(() => sb.from('trade').select(cols).gte('date', week < month ? week : month).order('date').order('id')), sb.from('trade').select(cols).eq('status', 'Open').limit(200).then(chk), sb.from('trade').select(cols).order('date', { ascending: false }).order('id', { ascending: false }).limit(60).then(chk)]);
  const closed = real(since).filter((t) => t.status === 'Closed'), from = (d) => sum(closed.filter((t) => t.date >= d)), show = ({ id, symbol, side, qty, net, date }) => ({ id, symbol, side, qty, net, date });
  return { today: from(today), week: from(week), month: from(month), open: real(open).map(show), last: real(newest).filter((t) => t.status === 'Closed').slice(0, 3).map(show), examples: newest.some((t) => t.batch === 'seed') };
}

export async function home(sb, { now = new Date(), uid, env = process.env } = {}) {
  const day = latestDay(now), [screeners, earlier, journal, tests, books] = await Promise.all([
    finds(sb, day), sb.from('radar_register').select('day').lte('day', before(day)).order('day', { ascending: false }).limit(1).then(chk), trades(sb, now),
    sb.from('lab_backtest').select('id,name,created_at,batch:spec->>batch').order('created_at', { ascending: false }).limit(200).then(chk), sb.from('lab_playbook').select('id,name,status').order('updated_at', { ascending: false }).limit(50).then(chk)]);
  // the parts of one big test are one test, as in the Lab
  const told = (list) => { const t = list[0]; return { n: new Set(list.map((x) => x.batch || x.id)).size, last: t ? { id: t.batch ? `all:${t.batch}` : t.id, name: t.batch ? t.name.replace(/ · part .*$/, '') : t.name } : null }; }, futures = (x) => String(x.id).startsWith('ft-');
  return { day, screeners, earlier: earlier[0]?.day || null, journal, evaluation: Boolean(env.EVALUATION_URL && uid && uid === env.EVALUATION_OWNER), tests: told(tests.filter((x) => !futures(x))), futuresTests: told(tests.filter(futures)), playbooks: books.filter((b) => b.status !== 'retired').map(({ id, name }) => ({ id, name })) };
}
