// Trade-Disk — is a screener good for day trades, for holding, for both, or for neither?
//
// One signal, two tests. Entry for both: the open of the first 5-minute bar after the stock
// was found, never before 09:35 ET. Day trade: sold at that day's close. Hold: sold at the
// close 1, 5, 10 or 20 sessions later. Every result is after estimated costs
// (core/costs.mjs) and compared with SPY from the same minute; holds also with the closest
// sector fund. ATR(14) from the day BEFORE entry is a ruler for moves, not a target.
//
// Three things keep the answer honest:
//  • a stock that stays on the list is ONE signal for holding, not one per day;
//  • 10-day holds started on neighbouring days are nearly the same bet, so holds are judged
//    on separate blocks of h sessions, not on days;
//  • 5 screeners × 5 holding times are 25 questions, so the proof asked for is stricter
//    (p < 0.002), and "proven" also needs days that came after these rules were written.
// Pure: no database, no feed.
import { sideBps, dollarVolBefore } from './costs.mjs';
import { scorecard, tStat, needT, MIN_PICKS } from './scorecard.mjs';

export const HORIZONS = [1, 5, 10, 20];
export const UP = [0.5, 1, 1.5, 2, 3], DOWN = [0.5, 1, 1.5, 2];       // in ATR
export const DAY_UP = [1, 2, 3], DAY_DOWN = [1, 2];                     // in %
export const FRESH_FROM = '2026-12-24';   // rules fixed on 23 Dec 2026: only later days are untouched evidence
export const MIN_BLOCKS = 8, FULL_SESSIONS = 120, GAP = 5, LATE_MIN = 930;

const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (x, y) => (x > 0 && y > 0 ? 100 * (x / y - 1) : null);

export function atrBefore(daily, i, n = 14) {
  if (i < n + 1) return null;
  const tr = []; for (let k = Math.max(1, i - 60); k < i; k++) tr.push(Math.max(daily[k].h - daily[k].l, Math.abs(daily[k].h - daily[k - 1].c), Math.abs(daily[k].l - daily[k - 1].c)));
  let a = mean(tr.slice(0, n)); for (const x of tr.slice(n)) a = (a * (n - 1) + x) / n;   // Wilder
  return a > 0 ? a : null;
}

// One signal → everything measured, or null when it could not have been traded.
// bars: that day's 5-minute bars; daily: [{day,o,h,l,c,v}] finished sessions, oldest first.
// spy / sector: { at(t) → price at that 5-minute bar, daily } ; minuteOf(sec) → ET minute.
export function signalOutcome({ day, firstSeen, bars, daily, spy, sector, minuteOf }) {
  const e = bars.findIndex((b) => b.t >= firstSeen && b.v > 0 && minuteOf(b.t) >= 575 && minuteOf(b.t) < 960);
  if (e < 0 || !(bars[e].o > 0)) return null;
  const path = bars.slice(e), t0 = bars[e].t, raw = bars[e].o, last = bars.at(-1).c, mins = (b) => Math.round((b.t - t0) / 60);
  const hiBar = path.reduce((a, b) => (b.h > a.h ? b : a)), loBar = path.reduce((a, b) => (b.l < a.l ? b : a));
  const touch = (dir, p) => { const b = path.find((x) => (dir > 0 ? x.h >= raw * (1 + p / 100) : x.l <= raw * (1 - p / 100))); return b ? mins(b) : null; };
  const i = daily.findIndex((d) => d.day === day), dv = i > 0 ? dollarVolBefore(daily, i) : null;
  const spy0 = spy?.at(t0) ?? null, sec0 = sector ? (sector.saved ?? sector.at(t0)) : null;
  const out = { e: r3(raw), m: minuteOf(t0), cost: r3(2 * sideBps({ price: raw, dollarVol: dv }) / 100), dv: dv && Math.round(dv),
    d: { r: r3(pct(last, raw)), up: r3(pct(hiBar.h, raw)), dn: r3(pct(loBar.l, raw)), tu: mins(hiBar), td: mins(loBar), spy: r3(pct(spy?.last(day), spy0)), pu: DAY_UP.map((p) => touch(1, p)), pd: DAY_DOWN.map((p) => touch(-1, p)) },
    sec: sector ? { etf: sector.etf, e: sec0 } : null, h: {} };
  if (i < 0) return out;
  // Daily prices are re-written after a stock split and the saved 5-minute ones are not:
  // put the entry on the daily scale when the two disagree by more than a rounding.
  const f = daily[i].c / last, k = Math.abs(f - 1) > 0.1 ? f : 1, E = raw * k, atr = atrBefore(daily, i);
  out.atr = r3(atr && 100 * atr / E);
  // the entry day after entry, then each later session, as [high, low]
  const steps = [...path.map((b, n) => [b.h * k, b.l * k, 0, n]), ...daily.slice(i + 1, i + 21).map((b, n) => [b.h, b.l, n + 1, 0])];
  if (atr) {   // first touch: 0.07 = the 8th bar of the entry day, 3 = the 3rd session after
    const first = (test) => { const s = steps.find(test); return s ? (s[2] || s[3] / 100) : null; };
    out.up = UP.map((x) => first((s) => s[0] >= E + x * atr)); out.dn = DOWN.map((x) => first((s) => s[1] <= E - x * atr));
  }
  const benchAt = (b, p0, h) => { const n = b?.daily.findIndex((x) => x.day === day); return n >= 0 && p0 > 0 && b.daily[n + h] ? pct(b.daily[n + h].c, p0) : null; };
  for (const h of HORIZONS) {
    if (!daily[i + h]) continue;
    const w = steps.filter((s) => s[2] <= h), hi = w.reduce((a, s) => (s[0] > a[0] ? s : a)), lo = w.reduce((a, s) => (s[1] < a[1] ? s : a));
    out.h[`d${h}`] = { r: r3(pct(daily[i + h].c, E)), up: r3(pct(hi[0], E)), dn: r3(pct(lo[1], E)), du: hi[2], dd: lo[2], spy: r3(benchAt(spy, spy0, h)), sec: r3(benchAt(sector, sec0, h)) };
  }
  return out;
}

// Which signals start a new hold: the first time a screener lists a stock, or again after it
// was off that list for GAP sessions.
export function episodes(rows, sessions) {
  const at = new Map(sessions.map((d, i) => [d, i])), lastAt = new Map();
  return [...rows].sort((a, b) => (a.day < b.day ? -1 : 1)).filter((r) => { const i = at.get(r.day), p = lastAt.get(r.ticker); lastAt.set(r.ticker, i); return p == null || i - p > GAP; });
}

function judge(blocks, picks, fresh, minBlocks) {
  const xs = blocks.map((b) => b.x), n = xs.length, t = tStat(xs), half = n >> 1, best = n > 1 ? mean([...xs].sort((a, b) => a - b).slice(0, -1)) : null;
  const med = median(picks);
  const solid = t != null && t >= needT(n, true) && mean(xs.slice(0, half)) > 0 && mean(xs.slice(half)) > 0 && med > 0 && best > 0;
  const verdict = n < minBlocks || picks.length < MIN_PICKS ? 'little' : solid && fresh.n >= minBlocks && fresh.avg > 0 ? 'edge' : t >= needT(n) && best > 0 ? 'hint' : t <= -needT(n) ? 'avoid' : 'none';
  return { t: r3(t), blocks: n, needBlocks: minBlocks, verdict, withoutBest: r3(best) };
}

function swing(eps, sessions, freshFrom) {
  const at = new Map(sessions.map((d, i) => [d, i]));
  return HORIZONS.map((h) => {
    const ps = eps.filter((r) => r.o.h?.[`d${h}`]?.r != null && r.o.h[`d${h}`].spy != null).map((r) => { const x = r.o.h[`d${h}`], net = x.r - r.o.cost; return { day: r.day, net, ex: net - x.spy, sec: x.sec == null ? null : net - x.sec, up: r.o.atr ? x.up / r.o.atr : null, dn: r.o.atr ? x.dn / r.o.atr : null, du: x.du }; });
    // days → blocks of h sessions: neighbours inside a block share most of their holding time
    const days = Map.groupBy(ps, (p) => p.day), groups = Map.groupBy([...days.entries()], ([d]) => Math.floor(at.get(d) / h));
    const blocks = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, ds]) => ({ day: ds[0][0], x: mean(ds.map(([, v]) => mean(v.map((p) => p.ex)))) }));
    const fb = freshFrom ? blocks.filter((b) => b.day >= freshFrom) : blocks;
    const pick = (k) => ps.map((p) => p[k]).filter((v) => v != null);
    return { h, picks: ps.length, waiting: eps.length - ps.length, avg: r3(mean(blocks.map((b) => b.x))), median: r3(median(pick('ex'))), net: r3(mean(pick('net'))), sector: r3(mean(pick('sec'))), winPct: ps.length ? Math.round(100 * ps.filter((p) => p.net > 0).length / ps.length) : null,
      up: r3(median(pick('up'))), down: r3(median(pick('dn'))), daysToBest: median(pick('du')), fresh: { n: fb.length, avg: r3(mean(fb.map((b) => b.x))) }, ...judge(blocks, pick('ex'), { n: fb.length, avg: mean(fb.map((b) => b.x)) }, MIN_BLOCKS) };
  });
}

// How often each size of rise came within h sessions, and before a fall of one ATR. When both
// happen in the same later session the order is unknown, so it counts as the fall first.
export function reach(eps) {
  const full = (h) => eps.filter((r) => r.o.up && r.o.h?.[`d${h}`]);
  const share = (list, f) => (list.length ? Math.round(100 * list.filter(f).length / list.length) : null);
  return UP.map((x, i) => ({ atr: x, in5: share(full(5), (r) => r.o.up[i] != null && r.o.up[i] <= 5), in10: share(full(10), (r) => r.o.up[i] != null && r.o.up[i] <= 10), in20: share(full(20), (r) => r.o.up[i] != null && r.o.up[i] <= 20),
    first: share(full(10), (r) => r.o.up[i] != null && r.o.up[i] <= 10 && (r.o.dn[1] == null || r.o.up[i] < r.o.dn[1])) }));
}

const good = (v) => v === 'edge' || v === 'hint';
export function finalVerdict(day, holds, sessions) {
  const h = holds.filter((x) => good(x.verdict)), best = h.sort((a, b) => (b.verdict === 'edge') - (a.verdict === 'edge') || b.t - a.t)[0], long = sessions >= FULL_SESSIONS;
  const proven = [day === 'edge' && 'day trades', best?.verdict === 'edge' && `holding ${best.h} sessions`].filter(Boolean), hope = [day === 'hint' && 'day trades', best?.verdict === 'hint' && `holding ${best.h} sessions`].filter(Boolean);
  if (proven.length && long) return { key: 'edge', label: proven.length === 2 ? 'Use for both' : day === 'edge' ? 'Use for day trades' : 'Use for holding', why: `Beat the market after costs in ${proven.join(' and ')}, including on days that came after the rules were fixed.` };
  if (proven.length || hope.length) return { key: 'hint', label: `Promising: ${[...proven, ...hope].join(' and ')}`, why: 'Ahead of the market so far, but not proven. Do not size up on it.' };
  const waiting = holds.some((x) => x.verdict === 'little') || day === 'little' || !long;
  if (!waiting) return { key: 'avoid', label: 'Drop as a buy signal', why: 'Enough data, and no advantage for day trades or for holding.' };
  return day === 'avoid' ? { key: 'avoid', label: 'Not for day trades', why: 'Buying at first sight and selling at the close lost to the market. Holding longer is still being measured.' }
    : { key: 'little', label: 'Keep collecting', why: `No advantage shown so far, and not enough data to drop it: ${sessions} of ${FULL_SESSIONS} market days.` };
}

// rows: [{ day, screener, ticker, rules, o }]
// from / to narrow the numbers to part of the record. The final answer never narrows: picking
// the period in which a screener looked good is the easiest way to fool yourself.
export function research(rows, { names = {}, freshFrom = FRESH_FROM, from = null, to = null } = {}) {
  const whole = from || to ? research(rows, { names, freshFrom }) : null, within = (r) => (!from || r.day >= from) && (!to || r.day <= to);
  const sessions = [...new Set(rows.map((r) => r.day))].sort(), out = [];
  let late = 0;
  for (const [key, all] of Map.groupBy(rows, (r) => r.screener)) {
    // a screener whose rules changed is a new screener: older finds are not evidence for it
    const now = [...all].sort((a, b) => (a.day < b.day ? -1 : 1)).filter((r) => r.rules).at(-1)?.rules, mine = all.filter((r) => !r.rules || r.rules === now);
    const other = all.length - mine.length, use = other ? mine.filter((r) => r.rules) : mine;
    const inside = use.filter(within), early = inside.filter((r) => r.o.m < LATE_MIN); late += inside.length - early.length;
    const card = scorecard(early.map((r) => ({ day: r.day, screener: key, entry: 100, close: 100 + r.o.d.r, hi: 100 + r.o.d.up, lo: 100 + r.o.d.dn, adr: r.o.atr, cost: r.o.cost, spyEntry: r.o.d.spy == null ? null : 100, spyClose: r.o.d.spy == null ? null : 100 + r.o.d.spy })), { names, freshFrom }).rows[0];
    if (!card) continue;
    const eps = episodes(use, sessions).filter(within), holds = swing(eps, sessions, freshFrom), span = new Set(inside.map((r) => r.day)).size;
    const hit = (i, j) => Math.round(100 * early.filter((r) => r.o.d.pu[i] != null && (r.o.d.pd[j] == null || r.o.d.pu[i] < r.o.d.pd[j])).length / early.length);
    out.push({ ...card, minutesToBest: median(early.map((r) => r.o.d.tu)), costPct: r3(mean(inside.map((r) => r.o.cost))), perDay: r3(inside.length / span),
      shortPct: r3(mean([...Map.groupBy(early.filter((r) => r.o.d.spy != null), (r) => r.day).values()].map((v) => mean(v.map((r) => r.o.d.spy - r.o.d.r - r.o.cost))))),
      dayReach: DAY_UP.map((p, i) => ({ up: p, before1: hit(i, 0), before2: hit(i, 1) })), episodes: eps.length, holds, reach: reach(eps), otherRules: use.length < all.length ? all.length - use.length : 0,
      final: whole ? whole.rows.find((r) => r.key === key).final : finalVerdict(card.verdict, holds, sessions.filter((d) => d >= use.map((r) => r.day).sort()[0]).length) });
  }
  const rank = { edge: 0, hint: 1, little: 2, avoid: 3 };
  out.sort((a, b) => rank[a.final.key] - rank[b.final.key] || (b.t ?? -99) - (a.t ?? -99));
  const shown = sessions.filter((day) => within({ day }));
  return { rows: out, partial: !!whole, from: shown[0] || null, to: shown.at(-1) || null, sessions: shown.length, allSessions: sessions.length, fullSessions: FULL_SESSIONS, late, freshFrom };
}
