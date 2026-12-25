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
  const minutes = METHOD.tracks.intraday.horizons, groups = [...nullMarket({ seed: 11, sessions: 42, lift: 0.12 }).groups, ...nullMarket({ seed: 5, sessions: 42, lift: 0.2, perDay: 14, horizons: minutes.map((_, i) => i + 1) }).groups.map((g) => ({ ...g, track: 'intraday', horizon: minutes[g.horizon - 1] }))], name = (s) => `X${String.fromCharCode(65 + (+s.slice(1) % 26), 65 + Math.floor(+s.slice(1) / 26))}`, facts = (m) => ({ price: m.price, dollarVol: m.dollarVol, volatility: m.volatility, marketCap: m.dollarVol * 40, sector: SIC[+m.sector.slice(1)] });
  for (const g of groups) { g.rows.forEach((r) => { r.symbol = name(r.symbol); r.measures = facts(r.measures); r.controls.forEach((c) => { c.symbol = name(c.symbol); c.measures = facts(c.measures); }); }); if (g.screener === 'volume-surges') g.rows = g.rows.slice(0, 60); g.rows.forEach((r, i) => { if (i % (g.screener === 'premarket-movers' ? 5 : 23) === 7) { r.outcome = { status: ['not-on-an-exchange', 'no-price-within-5-minutes'][i % 2] }; r.trades = {}; } if (i % 17 === 3) r.controls.length = Math.min(r.controls.length, 4); }); }
  const names = Object.fromEntries([...new Set(groups.map((g) => g.screener))].map((s, i) => [s, `Demo ${'ABCDE'[i]}`])); return viewOf(groups, evaluate(groups), { names, demo: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [what, file] = process.argv.slice(2); if (what !== 'demo' || !file) throw new Error('demo <file.html>? The real page comes from results.mjs report');
  const page = pageOf(await demoView()); writeFileSync(file, page); console.log(`${file}: ${Math.round(page.length / 1024)} KB`);
}
