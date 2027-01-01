// Price research — new names found without anybody looking, for the updates that run by themselves.
// Until 23 December 2026 every line of events.json was looked up by hand. Since then a change of name is taken from three
// public records, and like every line written by hand it is used only if the prices fit it:
//   lists    a stock that left the dated market list and one that came have the same share code, or the same company number and kind
//   SEC      the company's own record names its tickers: asked for a stock that left and that the lists do not explain
//   Polygon  its record of ticker changes: asked once for every stock that enters the plan, about the time before
// In doubt nothing is joined: the old name then ends there and its holds have no result. That is told, never guessed.
const STOCKS = new Set(['CS', 'ADRC', 'OS', 'GDR', 'NYRS']), SPAC = /acquisition|merger|capital corp|blank check/i;
export const GOES_ON = 1.6, SHELL_GOES_ON = 3, OTHER = 1.25, LOOK = 15, SHELL = '6770';
// GOES_ON: the most the price may differ over a change of name; a shell that found its company may fall more in one night. OTHER: with a new share code, a
// larger step means another share. LOOK: the lists of 15 sessions are looked at again, because codes follow days later. SHELL: the SEC's code for a cash shell

// The prices around a day, by ticker only
export function prices(store, sessions) {
  const seen = new Map(), day = (i) => { if (!seen.has(i)) { const x = store.read(`days/${sessions[i]}`); seen.set(i, { x, at: new Map(x.T.map((t, k) => [t, k])) }); } return seen.get(i); };
  const bar = (t, i) => { if (!(i >= 0 && i < sessions.length)) return null; const { x, at } = day(i), k = at.get(t); return k == null || !(x.c[k] > 0) || !(x.v[k] > 0) ? null : { o: x.o[k], c: x.c[k] }; };
  return { bar, last: (t, i, most = 8) => { for (let j = i; j >= 0 && j > i - most; j--) { const b = bar(t, j); if (b) return { i: j, ...b }; } return null; }, first: (t, i, most = 8) => { for (let j = Math.max(0, i); j < sessions.length && j < i + most; j++) { const b = bar(t, j); if (b) return { i: j, ...b }; } return null; } };
}
// splits of either name after the last price and up to the first one: the factor that brings the old price to the new count of shares
const between = (splits, names, from, to) => [...new Map(splits.filter(([t, d]) => names.includes(t) && d > from && d <= to).map(([, d, a, b]) => [`${d}|${a / b}`, a / b])).values()].reduce((x, y) => x * y, 1);
// → { k } = the session on which the new name first trades, or { why } if the prices do not fit
export function fits(old, now, i, { sessions, at, splits }, most = GOES_ON) {
  const f = at.first(now, i); if (!f) return { why: 'the new name has not traded yet', wait: true }; const p = at.last(old, f.i - 1); if (!p) return { why: 'the old name had no price just before' };
  if (at.first(old, f.i, LOOK)) return { why: 'the old name still trades' }; if (p.i < f.i - 1 && at.bar(now, f.i - 1)) return { why: 'the new name already traded before' };
  return Math.abs(Math.log(f.o / (p.c * between(splits, [old, now], sessions[p.i], sessions[f.i])))) > Math.log(most) ? { why: `the price does not go on: ${p.c} became ${f.o}` } : { k: f.i };
}

// What the lists say, one after the other. lists: [{ d, stocks: [[ticker, kind, exchange, company, share code]] }]
//   found  a name that left and one that came belong together     left  the ones that nothing explains
//   other  the name stayed, but its codes are those of another share now, and the price made a step too
export function fromLists(lists, { sessions, at, splits }) {
  const maps = lists.map((l) => new Map(l.stocks.map((s) => [s[0], s]))), found = [], left = [], other = [];
  // a code that is not there on the first day often follows a few days later; one that is missing on the last day may have been there before
  const code = (t, i, step, q) => { for (let j = i; maps[j]?.has(t); j += step) if (maps[j].get(t)[q]) return maps[j].get(t)[q]; return null; }, one = (t, i, step) => ({ t, kind: maps[i].get(t)[1], company: code(t, i, step, 3), share: code(t, i, step, 4) }), firm = (x) => (x.company && x.kind ? `${x.company}|${x.kind}` : null), only = (l, f) => { const by = Map.groupBy(l.filter(f), f); return (k) => (k && by.get(k)?.length === 1 ? by.get(k)[0] : null); };
  for (let i = 1; i < maps.length; i++) {
    const d = lists[i].d, gone = [...maps[i - 1].keys()].filter((t) => !maps[i].has(t)).map((t) => one(t, i - 1, -1)), came = [...maps[i].keys()].filter((t) => !maps[i - 1].has(t)).map((t) => one(t, i, 1));
    for (const [t, s] of maps[i]) {
      const p = maps[i - 1].get(t); if (!p || !STOCKS.has(s[1]) || !((p[4] && s[4] && p[4] !== s[4]) || (p[3] && s[3] && p[3] !== s[3]))) continue; const k = sessions.indexOf(d), b = at.bar(t, k), a = at.last(t, k - 1);
      if (b && a && Math.abs(Math.log(b.o / (a.c * between(splits, [t], sessions[a.i], d)))) > Math.log(OTHER)) { const x = { ...one(t, i, 1), share: s[4], stayed: true }; for (let j = i; maps[j]?.has(t); j++) if (maps[j].get(t)[3] !== p[3]) { x.company = maps[j].get(t)[3]; break; } came.push(x); other.push({ t, d }); }
    }
    const byShare = only(came, (x) => x.share), byFirm = only(came, firm), oneGone = only(gone, firm);
    for (const g of gone) { const s = byShare(g.share), n = s || (oneGone(firm(g)) && byFirm(firm(g))); if (n) found.push({ old: g.t, now: n.t, d, kind: g.kind, company: n.company || g.company, how: s ? 'share code' : 'company number' }); else if (STOCKS.has(g.kind)) left.push({ t: g.t, d, kind: g.kind, company: g.company }); }
  }
  const came = (t, kind, from, to) => { for (let i = 1; i < maps.length; i++) if (lists[i].d >= from && lists[i].d <= to && maps[i].get(t)?.[1] === kind && !maps[i - 1].has(t)) return lists[i].d; return null; };
  // a cash shell also trades as a unit: a share and part of a warrant
  const unit = (company) => !!company && lists.some((l) => l.stocks.some((s) => s[3] === company && s[1] === 'UNIT')); return { found, left, other, came, unit };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// what the SEC knows about a company: its tickers now, and the names it had
export async function companyAtSec(cik, { fetch = globalThis.fetch, agent = 'price-research/1.0', sleep = wait } = {}) {
  for (let tries = 1; ; tries++) {
    let r = null, x = null; try { r = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(30000) }); if (r.ok) x = await r.json(); } catch { r = null; }
    if (x) return { tickers: (x.tickers || []).map((t) => t.toUpperCase()), former: (x.formerNames || []).map((n) => [n.name, String(n.to || '').slice(0, 10)]) }; if (r?.status === 404) return { tickers: [], former: [] }; if (tries >= 4) throw new Error(`the SEC said ${r?.status ?? 'nothing'} (${cik})`); await sleep(5000 * tries);
  }
}
// Was it a cash shell until then? One sign is enough: a mistake here only leaves a stock out for want of a past, while a shell taken for a company would lend it
// a quiet past, and every ordinary move would look strong
export function wasShell({ old, k, sec, unit, codes }, { sessions, at }) {
  const near = (d) => d && Math.abs(Date.parse(d) - Date.parse(sessions[k])) <= 60 * 864e5, r = []; let p = null; if (unit || codes.includes(SHELL) || sec?.former.some(([n, to]) => near(to) && SPAC.test(n))) return true;
  for (let j = Math.max(0, k - 60); j < k; j++) { const b = at.bar(old, j); if (b && p) r.push(Math.abs(Math.log(b.c / p))); if (b) p = b.c; } return r.length >= 20 && p > 9 && p < 14 && r.sort((a, b) => a - b)[r.length >> 1] < 0.007;       // for weeks it lay still near $10
}

// One update. have: all lines known so far (market.mjs, eventsOf). codes(ticker): the industries its records name. Everything asked is public
export async function findNames({ store, sessions, lists, splits, have, codes = () => [], ask = companyAtSec, pause = () => wait(200) }) {
  const out = { names: [], shells: [], reused: [], notSplits: [], drop: [], told: [] }, at = prices(store, sessions), o = { sessions, at, splits }, files = lists.slice(-LOOK - 1).map((d) => store.read(`lists/${d}`)), L = fromLists(files, o), moves = () => [...have.names, ...have.shells, ...out.names, ...out.shells], known = (a, b) => moves().some((x) => x[0] === a && x[2] === b), sec = new Map(), asked = async (c) => { if (!c) return null; if (!sec.has(c)) { sec.set(c, await ask(c)); await pause(); } return sec.get(c); }, i = (d) => sessions.indexOf(d);
  const take = async ({ old, now, d, how, kind, company }) => {
    if (known(old, now)) return; const x = fits(old, now, i(d), o, STOCKS.has(kind) ? SHELL_GOES_ON : GOES_ON); let y = x, shell = false;
    if (!x.why && STOCKS.has(kind)) { shell = wasShell({ old, k: x.k, sec: await asked(company), unit: L.unit(company), codes: codes(old) }, o); if (!shell) y = fits(old, now, i(d), o); } if (y.why) { if (!y.wait && STOCKS.has(kind)) out.told.push([old, d, now, `${how}, but ${y.why}`]); return; }
    out[shell ? 'shells' : 'names'].push([old, sessions[x.k], now, how]);
  };
  for (const x of L.found) await take(x);
  for (const x of L.left) {
    const lo = sessions[Math.max(0, i(x.d) - 3)], hi = sessions[Math.min(sessions.length - 1, i(x.d) + 3)]; if (!x.company || moves().some(([a, d]) => a === x.t && d >= lo)) continue;
    const l = (await asked(x.company)).tickers.map((t) => [t, L.came(t, x.kind, lo, hi)]).filter(([t, d]) => d && t !== x.t); if (l.length === 1) await take({ ...x, old: x.t, now: l[0][0], d: l[0][1], how: 'the company’s record at the SEC' });
  }
  // the name has another share now: known from its codes, or because a name that was given up trades again
  const starts = (t, d) => moves().some((x) => x[2] === t && x[1] === d), again = (t, d) => [...have.reused, ...out.reused].some((x) => x[0] === t && x[1] === d);
  for (const { t, d } of L.other) if (!starts(t, d) && !again(t, d)) out.reused.push([t, d, 'its codes in the market lists are another share’s now, and the price made a step']);
  for (const x of have.reused) if (x.found && starts(x[0], x[1])) out.drop.push(['reused', x[0], x[1], 'the share that took the name is known now']);
  const from = Math.max(1, sessions.length - LOOK); for (const [old, d] of moves()) { const f = at.first(old, Math.max(from, i(sessions.find((s) => s >= d) ?? d)), LOOK); if (f && sessions[f.i] >= d && ![...moves().map((x) => [x[2], x[1]]), ...have.reused, ...out.reused].some(([t, e]) => t === old && e >= d && e <= sessions[f.i])) out.reused.push([old, sessions[f.i], 'the name was given up before and belongs to another share now']); }
  out.notSplits.push(...falseSplits(splits, o, have)); return out;
}

// A line of the split list that the price does not show at all: the stock opens where it closed (within 3%), although the split would move it by more than 15%
export function falseSplits(splits, { sessions, at }, have) {
  const known = new Set([...have.notSplits, ...[...have.names, ...have.shells].map(([, d, b]) => [b, d])].map(([t, d]) => `${t}|${d}`)), out = [], from = sessions[Math.max(1, sessions.length - LOOK)];
  for (const [k, l] of Map.groupBy(splits.filter(([, d]) => d >= from), ([t, d]) => `${t}|${d}`)) { const [t, d] = l[0], i = sessions.findIndex((s) => s >= d); if (i < 1 || known.has(k) || !(Math.abs(Math.log(l.reduce((a, x) => a * x[2] / x[3], 1))) > Math.log(1.15))) continue; const b = at.bar(t, i), p = at.last(t, i - 1); if (b && p && Math.abs(Math.log(b.o / p.c)) < 0.03) out.push([t, d, 'the price does not show this split']); }
  return out;
}

// What Polygon's record of ticker changes says about a stock that enters the plan, for the time from session `lo` on. events: [[ticker, day]].
// The newest line of the name counts: since that day this share has it. If prices of the same name go back further without a break, it is the same share all the same
export function fromRecord(t, events, lo, o) {
  const { sessions, at, splits } = o, l = [...events].sort((a, b) => (a[1] < b[1] ? -1 : 1)), out = { names: [], reused: [], told: [] };
  for (let i = l.findLastIndex((e) => e[0] === t); i >= 0; i--) {
    const [now, d] = l[i], k = sessions.findIndex((s) => s >= d), old = l[i - 1]?.[0]; if (k <= lo) break;       // it had this name during the whole time, or has it only from tomorrow on
    if (old && old !== now) { const x = fits(old, now, k, o); if (!x.why) { out.names.push([old, sessions[x.k], now, 'Polygon’s record of ticker changes']); continue; } if (at.last(old, k - 1)) out.told.push([old, d, now, `Polygon’s record of ticker changes, but ${x.why}`]); }
    const f = at.first(now, k, sessions.length), p = f && at.last(now, f.i - 1, f.i); if (p && (p.i < f.i - 1 || Math.abs(Math.log(f.o / (p.c * between(splits, [now], sessions[p.i], sessions[f.i])))) > Math.log(GOES_ON))) out.reused.push([now, sessions[f.i], 'another share had this name before (Polygon’s record of ticker changes)']); break;
  }
  return out;
}
