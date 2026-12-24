// Screener Evaluation — does the ruler (U) behave? Read-only; writes nothing to the database.
// EXPLORATORY ONLY. The real prices here start at the day's OPEN, not at 09:35 as the method requires.
// Nothing it prints may be used to freeze or validate U or the movement bands.
//   node tools/evaluation-calibration.mjs [out.json]
// 1. made-up returns with a known shape; 2. real daily prices, walked forward: U from the past
// only, then the next move measured with it; 3. does the entry time matter to U?
// On 2: this free history has no 09:35 price older than 60 sessions, and U needs at least 120.
import { writeFileSync } from 'node:fs';
import { chart } from '../providers/yahoo.mjs';
import { closeMinute, parts } from '../core/calendar.mjs';
import { baseline, median, swingWindows } from '../core/evaluation/movement.mjs';
import { random } from '../core/evaluation/stats.mjs';

const r = random(42), normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), pct = (x) => (x == null ? null : +(100 * x).toFixed(1)), k3 = (x) => (x == null ? null : +x.toFixed(3));
const SHAPES = { normal: () => 0.02 * normal(), 'fat tails': () => 0.02 * normal() / Math.sqrt([0, 0, 0].reduce((s) => s + normal() ** 2, 0) / 3), skewed: () => 0.02 * (-Math.log(1 - r()) - 1), 'gap heavy': () => (r() < 0.05 ? 0.12 : 0.02) * normal(), 'mostly still': () => (r() < 0.6 ? 0 : 0.02 * normal()) };
const made = {};
for (const [name, f] of Object.entries(SHAPES)) {
  let n = 0, a = 0, b = 0, none = 0; const U = [], wrong = [], typical = [];
  for (let i = 0; i < 400; i++) { const past = Array.from({ length: 252 }, (_, j) => ({ start: String(j).padStart(4, '0'), end: String(j).padStart(4, '0'), r: f() })), base = baseline(past, { track: 'swing', before: 'z' }); if (!base.U) { none++; continue; }
    const abs = base.returns.map(Math.abs), m = median(abs); U.push(base.U); typical.push(m); wrong.push(1.4826 * median(abs.map((x) => Math.abs(x - m)))); for (let j = 0; j < 20; j++) { const z = Math.abs(f() / base.U); n++; if (z >= 1.5) a++; if (z >= 2) b++; } }
  made[name] = { U: k3(100 * median(U)), typicalMove: k3(100 * median(typical)), madOfAbsolute: k3(100 * median(wrong)), beyond15U: pct(a / n), beyond2U: pct(b / n), noU: pct(none / 400) };
}

const SYMBOLS = 'AAPL MSFT NVDA TSLA AMD PLTR JPM XOM KO PG JNJ WMT CAT F T SOFI RIVN MARA RIOT PLUG AMC GME FLYW HOOD COIN UPST SNAP CHWY RKLB IONQ BBAI TLRY BYND NIO LCID DNN CLSK OPEN HIMS CELH'.split(' ');
const day = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), real = {}, time = { m575: [], m720: [], openAsNoon: [], closeAsNoon: [] }, per = []; let failed = 0, i = 0;
for (const h of [1, 5, 10, 20]) real[h] = { n: 0, a: 0, b: 0, up: 0, down: 0, p90: 0, noU: 0, regime: 0 };
await Promise.all(Array.from({ length: 5 }, async () => { while (i < SYMBOLS.length) { const s = SYMBOLS[i++]; try {
  const [d, m] = await Promise.all([chart(s, { range: '2y', interval: '1d' }), chart(s, { range: '60d', interval: '5m' })]);
  const ses = d.bars.filter((b) => b.o > 0 && b.c > 0).map((b) => ({ day: day(b.t), open: b.o, close: b.c })), open = new Map(ses.map((x) => [x.day, x.open])), row = { s };
  for (const h of [1, 5, 10, 20]) { let n = 0, a = 0; for (let e = 280; e + h < ses.length; e += h) { const base = baseline(swingWindows(ses, h, { session: ses[e].day, minute: 575 }, (x) => open.get(x) /* the open standing in for 09:35: why this is exploratory */), { track: 'swing', before: ses[e].day }), q = real[h]; if (!base.U) { q.noU++; continue; } const x = Math.log(ses[e + h].close / ses[e].open), z = x / base.U; q.n++; n++; if (Math.abs(z) >= 1.5) { q.a++; a++; } if (Math.abs(z) >= 2) q.b++; if (z >= 1.5) q.up++; if (z <= -1.5) q.down++; if (Math.abs(x) >= base.p90) q.p90++; if (base.regime !== 'same') q.regime++; } row[h] = pct(a / n); }
  per.push(row);
  // the same 1-session move, entered at 09:35 and at 12:00, against what daily prices alone would say
  const by = Map.groupBy(m.bars, (b) => day(b.t)), at = (x, min) => by.get(x)?.find((b) => { const p = parts('America/New_York', new Date(b.t * 1000)); return p.hh * 60 + p.mm === min; })?.o, last = (x) => by.get(x)?.findLast((b) => { const p = parts('America/New_York', new Date(b.t * 1000)); return p.hh * 60 + p.mm < closeMinute(x); })?.c;
  const days = [...by.keys()], U = (f) => { const x = days.slice(0, -1).map((k, j) => Math.log(last(days[j + 1]) / f(k))).filter(Number.isFinite), c = median(x); return x.length > 40 ? 1.4826 * median(x.map((v) => Math.abs(v - c))) : null; };
  const u935 = U((k) => at(k, 575)), u720 = U((k) => at(k, 720)), uo = U((k) => at(k, 570)), uc = U((k) => last(k)); if (u935 && u720 && uo && uc) { time.m575.push(uo / u935); time.m720.push(u935 / u720); time.openAsNoon.push(uo / u720); time.closeAsNoon.push(uc / u720); }
} catch (e) { failed++; console.error(s, e.message); } } }));
const span = (a) => ({ stocks: a.length, median: k3(median(a)), low: k3(Math.min(...a)), high: k3(Math.max(...a)), offBy10: a.filter((x) => Math.abs(x - 1) > 0.1).length });
const out = { status: 'EXPLORATORY: real prices start at the daily open, not 09:35. Not valid for freezing or validating U.', made, real: Object.fromEntries(Object.entries(real).map(([h, q]) => [h, { moves: q.n, beyond15U: pct(q.a / q.n), up: pct(q.up / q.n), down: pct(q.down / q.n), beyond2U: pct(q.b / q.n), beyondOwnP90: pct(q.p90 / q.n), changedRegime: pct(q.regime / q.n), noU: q.noU }])), spreadAcrossStocks: Object.fromEntries([1, 5, 10, 20].map((h) => { const v = per.map((p) => p[h]).filter((x) => x != null).sort((a, b) => a - b); return [h, [v[0], median(v), v.at(-1)]]; })), entryTime: { 'open instead of 09:35': span(time.m575), '09:35 instead of 12:00': span(time.m720), 'open instead of 12:00': span(time.openAsNoon), 'close instead of 12:00': span(time.closeAsNoon) }, stocks: SYMBOLS.length - failed };
console.log(JSON.stringify(out, null, 1)); if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
