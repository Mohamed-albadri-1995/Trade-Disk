// Price research — the report as one private page: a single file with everything inside, which asks the network for nothing.
//   node tools/prices/page.mjs demo <file.html>     the same page and the same engine, with an invented market
// The real page is written by `results.mjs <folder> report`, as <folder>/report.html. It holds results made from
// licensed prices, so like the folder it may never be inside a git checkout or on a public address.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { METHOD } from '../../core/evaluation/method.mjs';
import { viewOf } from './view.mjs';

export function pageOf(view) { const html = readFileSync(new URL('./page.html', import.meta.url), 'utf8'), [a, b, ...more] = html.split('/*DATA*/'); if (b == null || more.length) throw new Error('the page has no single place for its data'); return a + gzipSync(JSON.stringify(view)).toString('base64') + b; }

export async function demoView() {
  const { nullMarket } = await import('../../test/evaluation-null.mjs'), { evaluate } = await import('../../core/evaluation/verdict.mjs'), SIC = ['73', '28', '36', '60', '13', '38'];
  const minutes = METHOD.tracks.intraday.horizons, groups = [...nullMarket({ seed: 11, sessions: 42, lift: 0.12 }).groups, ...nullMarket({ seed: 5, sessions: 42, lift: 0.2, perDay: 14, horizons: minutes.map((_, i) => i + 1) }).groups.map((g) => ({ ...g, track: 'intraday', horizon: minutes[g.horizon - 1] }))], name = (s, g) => { const n = +s.slice(1) + (g.track === 'intraday' ? 240 : 0); return `X${String.fromCharCode(65 + (n % 26), 65 + Math.floor(n / 26))}`; }, facts = (m) => ({ price: m.price, dollarVol: m.dollarVol, volatility: m.volatility, marketCap: m.dollarVol * 40, sector: SIC[+m.sector.slice(1)] });
  for (const g of groups) { g.rows.forEach((r) => { r.symbol = name(r.symbol, g); r.measures = facts(r.measures); r.controls.forEach((c) => { c.symbol = name(c.symbol, g); c.measures = facts(c.measures); }); }); if (g.screener === 'volume-surges') g.rows = g.rows.slice(0, 60); g.rows.forEach((r, i) => { if (i % (g.screener === 'premarket-movers' ? 5 : 23) === 7) { r.outcome = { status: ['not-on-an-exchange', 'no-price-within-5-minutes'][i % 2] }; r.trades = {}; } if (i % 17 === 3) r.controls.length = Math.min(r.controls.length, 4); }); }
  const names = Object.fromEntries([...new Set(groups.map((g) => g.screener))].map((s, i) => [s, `Demo ${'ABCDE'[i]}`]));
  // stocks of other industries found on the same day, within the same limits
  const L = Object.entries(METHOD.controls.calipers), other = groups.map((g) => { const days = Map.groupBy(g.rows, (r) => r.session); return { ...g, rows: g.rows.filter((_, i) => i % 4 === 1).flatMap((r) => { const pool = new Map(days.get(r.session).flatMap((x) => x.controls).filter((c) => c.symbol !== r.symbol && c.measures.sector !== r.measures.sector && L.every(([k, v]) => Math.abs(Math.log(c.measures[k] / r.measures[k])) <= v)).map((c) => [c.symbol, c])), controls = [...pool.values()].slice(0, METHOD.controls.wanted); return controls.length < METHOD.controls.fewest ? [] : [{ ...r, same: 1, others: controls.length, controls }]; }) }; }), found = new Map(other.map((g) => [`${g.track}${g.horizon}${g.screener}`, new Map(g.rows.map((r) => [`${r.symbol}|${r.session}`, r.others]))]));
  for (const g of groups) g.rows = g.rows.map((r, i) => (i % 4 === 1 ? { ...r, same: 1, others: found.get(`${g.track}${g.horizon}${g.screener}`).get(`${r.symbol}|${r.session}`) || 0, controls: r.controls.slice(0, 1) } : r)); 
  // invented, like everything else here: some short pasts, and a check of U in which one holding time fails
  const track = (g) => METHOD.tracks[g.track]; for (const g of [...groups, ...other]) for (const r of g.rows) for (const x of [r, ...r.controls]) { const n = [...x.symbol].reduce((a, c) => a + c.charCodeAt(0), 0), short = n % 13 === 0; x.past = { n: short ? Math.round(track(g).lookback * 0.6) : track(g).lookback - (n % 5), short }; x.regime = n % 17 === 0 ? 'more-volatile' : 'same'; }
  const ruler = Object.fromEntries(Object.entries(METHOD.tracks).flatMap(([t, m]) => m.horizons.map((h, i) => { const at = [575, 720].map((minute, k) => { const strong = h === 20 ? 0.27 + k / 100 : 0.15 + i / 200 + k / 100, up = strong * 0.52; return { minute, stocks: 600, moves: t === 'swing' && h === 20 ? 4100 : 8200, noU: 90, short: 0, up, down: strong - up, strong, far: strong / 2, why: strong > METHOD.validation.strong[1] ? 'too-short' : null }; }); return [`${t}|${h}`, { ok: at.every((x) => !x.why), at }]; })));
  return viewOf(groups, evaluate(groups), { names, other, ruler, demo: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [what, file] = process.argv.slice(2); if (what !== 'demo' || !file) throw new Error('demo <file.html>? The real page comes from results.mjs report');
  const page = pageOf(await demoView()); writeFileSync(file, page); console.log(`${file}: ${Math.round(page.length / 1024)} KB`);
}
