// Price research — did earnings per share grow 25% or more, for the quarter and for the year, as far
// as anyone could know that day? From the companies' own filings at the SEC (free, official), by filing date.
const D = 864e5, long = (x) => (Date.parse(x.end) - Date.parse(x.start)) / D, near = (a, b, days) => Math.abs(Date.parse(a) - Date.parse(b)) <= days * D, year = (end) => new Date(Date.parse(end) - 365 * D).toISOString().slice(0, 10);

// facts: [{ start, end, val, filed }] → 1, 0 or null (not known). Only what was filed BEFORE the day counts.
export function grew(facts, day, atLeast = 25) {
  const known = new Map(); for (const x of facts.filter((f) => f.start && f.filed < day && Number.isFinite(f.val)).sort((a, b) => (a.filed < b.filed ? -1 : 1))) known.set(`${x.start}|${x.end}`, x);
  const l = [...known.values()], quarters = l.filter((x) => long(x) > 75 && long(x) < 105), years = l.filter((x) => long(x) > 345 && long(x) < 385), nine = l.filter((x) => long(x) > 255 && long(x) < 290);
  for (const y of years) { if (quarters.some((q) => near(q.end, y.end, 10))) continue; const n = nine.find((x) => near(x.start, y.start, 10)); if (n) quarters.push({ start: n.end, end: y.end, val: y.val - n.val }); }        // the fourth quarter is only told inside the year
  const growth = (set) => { const now = set.toSorted((a, b) => (a.end < b.end ? 1 : -1))[0], then = now && set.find((x) => near(x.end, year(now.end), 20)); return now && then && then.val !== 0 && (Date.parse(day) - Date.parse(now.end)) / D < 500 ? 100 * (now.val - then.val) / Math.abs(then.val) : null; };
  const q = growth(quarters), y = growth(years); return q == null || y == null ? null : q >= atLeast && y >= atLeast ? 1 : 0;
}
export async function fetchEps(cik, { fetch = globalThis.fetch, agent = 'price-research/1.0', sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let tries = 1; ; tries++) {
    let r = null, x = null; try { r = await fetch(`https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/EarningsPerShareDiluted.json`, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(30000) }); if (r.ok) x = await r.json(); } catch { r = null; }
    if (x) return Object.values(x.units || {}).flat().map(({ start, end, val, filed }) => ({ start, end, val, filed })); if (r?.status === 404) return []; if (tries >= 4) throw new Error(`the SEC said ${r?.status ?? 'nothing'} (${cik})`); await sleep(5000 * tries);
  }
}
// What is stored about a company: one file each from the first report, then one file for each update with the companies whose record had grown. The newest counts;
// every line keeps its own filing day, so an old find still sees only what was known then
export function epsOf(store) { const by = new Map(store.list('eps').filter((f) => f.includes('-')).flatMap((f) => Object.entries(store.read(`eps/${f}`).facts))); return (c) => by.get(c) ?? (store.has(`eps/${c}`) ? store.read(`eps/${c}`) : null); }
