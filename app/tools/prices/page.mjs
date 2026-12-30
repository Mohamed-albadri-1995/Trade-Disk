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
  const { demoMarket } = await import('../../test/demo-market.mjs'), { evaluate } = await import('../../core/evaluation/verdict.mjs'), both = [demoMarket({ seed: 7, track: 'swing' }), demoMarket({ seed: 8, track: 'intraday', offset: 320 })], groups = both.flatMap((m) => m.groups);      // the second market has other stocks
  const names = Object.fromEntries([...new Set(groups.map((g) => g.screener))].map((s, i) => [s, `Demo ${'ABCDE'[i]}`])), key = (g, r) => `${g.track}${g.horizon}${g.screener}${r.symbol}${r.session}`, gone = new Set();
  // invented, like everything else here: some finds without a price, some short pasts, and a check of U in which one holding time fails
  for (const g of groups) g.rows.forEach((r, i) => { if (i % 29 === 7) { r.outcome = { status: ['not-traded-that-day', 'no-price-within-5-minutes'][i % 2] }; r.holds = {}; gone.add(key(g, r)); } });
  const other = both.flatMap((m) => m.other).map((g) => ({ ...g, rows: g.rows.filter((r) => !gone.has(key(g, r))) }));
  const track = (g) => METHOD.tracks[g.track]; for (const g of [...groups, ...other]) for (const r of g.rows) for (const x of [r, ...r.controls]) { const n = [...x.symbol].reduce((a, c) => a + c.charCodeAt(0), 0), short = n % 13 === 0; x.past = { n: short ? Math.round(track(g).lookback * 0.6) : track(g).lookback - (n % 5), short }; x.regime = n % 17 === 0 ? 'more-volatile' : 'same'; }
  const ruler = Object.fromEntries(Object.entries(METHOD.tracks).flatMap(([t, m]) => m.horizons.map((h, i) => { const at = [575, 720].map((minute, k) => { const strong = h === 20 ? 0.27 + k / 100 : 0.15 + i / 200 + k / 100, up = strong * 0.52; return { minute, stocks: 600, moves: t === 'swing' && h === 20 ? 4100 : 8200, noU: 90, short: 0, up, down: strong - up, strong, far: strong / 2, why: strong > METHOD.validation.strong[1] ? 'too-short' : null }; }); return [`${t}|${h}`, { ok: at.every((x) => !x.why), at }]; })));
  return viewOf(groups, evaluate(groups), { names, other, ruler, demo: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [what, file] = process.argv.slice(2); if (what !== 'demo' || !file) throw new Error('demo <file.html>? The real page comes from results.mjs report');
  const page = pageOf(await demoView()); writeFileSync(file, page); console.log(`${file}: ${Math.round(page.length / 1024)} KB`);
}
