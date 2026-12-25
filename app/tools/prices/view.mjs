// Price research — what the report page shows, taken from the engine's own answer and nothing else.
// It decides nothing: labels come from results.mjs, percentages and ranges from the engine. It adds the
// finds and similar stocks behind every percentage, counts them again, and refuses to make a page if the
// stocks on the page do not give the engine's number.
import { METHOD } from '../../core/evaluation/method.mjs';
import { TESTS } from '../../core/evaluation/tests.mjs';
import { assess } from '../../core/evaluation/verdict.mjs';
import { money, summary } from './results.mjs';

const ok = (o) => o?.status === 'ok', near = (a, b) => Math.abs(a - b) < 1e-9, G = METHOD.gate, K = METHOD.controls, cut = (x, n) => (x == null ? null : +x.toPrecision(n));
export const REASONS = {
  'not-on-an-exchange': 'Not on an exchange (over the counter), so no price', 'not-traded-that-day': 'Did not trade that day', 'no-price-after-entry': 'No trade after the entry time', 'no-price-within-5-minutes': 'No trade within 5 minutes of the entry',
  'stopped-trading': 'Stopped trading during the hold', 'no-trade-on-a-held-day': 'No trade on one of the days held', 'baseline-insufficient': 'Too little past to know its usual move', 'baseline-no-movement': 'No past movement to measure against',
  'horizon-incomplete': 'Prices missing during the hold', 'no-prices': 'No prices', 'few-similar': `Fewer than ${K.fewest} similar stocks of its industry with a result`, unfinished: 'The hold is not over yet', 'day-too-short': 'Found too late: not enough time left that day',
};
// two-digit industry groups of the official SIC list, shortened
export const SECTORS = Object.fromEntries('01 Farming crops|02 Livestock|07 Farm services|08 Forestry|09 Fishing|10 Metal mining|12 Coal mining|13 Oil and gas|14 Minerals mining|15 Building construction|16 Heavy construction|17 Construction trades|20 Food products|21 Tobacco|22 Textiles|23 Clothing|24 Wood products|25 Furniture|26 Paper|27 Printing and publishing|28 Chemicals and medicines|29 Oil refining|30 Rubber and plastics|31 Leather|32 Stone, glass and concrete|33 Metals|34 Metal products|35 Machinery and computers|36 Electronics|37 Vehicles and aircraft|38 Instruments and medical devices|39 Other manufacturing|40 Railways|41 Passenger transport|42 Trucking and storage|44 Shipping|45 Airlines|46 Pipelines|47 Transport services|48 Communications|49 Power, gas and water|50 Wholesale, durable goods|51 Wholesale, other goods|52 Building supplies shops|53 General shops|54 Food shops|55 Car dealers and fuel|56 Clothing shops|57 Furniture shops|58 Restaurants|59 Other shops|60 Banks|61 Lending|62 Brokers and exchanges|63 Insurance|64 Insurance agents|65 Property|67 Holding and investment companies|70 Hotels|72 Personal services|73 Software and business services|75 Car services|76 Repairs|78 Film|79 Leisure|80 Health services|81 Legal services|82 Education|83 Social services|84 Museums|86 Associations|87 Engineering and management services|89 Other services|99 Not classified'.split('|').map((x) => [x.slice(0, 2), x.slice(3)]));

function whyOf(key, a) {
  const p = a.all, n = { 'few-finds': `Only ${p.completed} finds with a result; ${G.events} are needed.`, 'few-days': `Finds on only ${p.days} days; ${G.days} are needed.`, 'few-stocks': `Only ${p.symbols} different stocks; ${G.symbols} are needed.`, 'few-separate-periods': `Only ${p.blocks} separate time periods; ${G.blocks} are needed.`,
    'too-much-repeated-evidence': 'The same days or stocks repeat too often to count as separate proof.', 'missing-outcomes': `${Math.round(100 * (1 - p.coverage))}% of the finds have no result; at most ${Math.round(100 * (1 - G.coverage))}% may be missing.`, 'few-controls': 'Too many finds have no similar stocks.', 'controls-not-alike': 'The similar stocks are not similar enough on average.', 'feature-matched-away': 'The finds and the similar stocks do not differ in what this screener looks for.',
    'too-uncertain': 'The difference could still be luck.', 'no-material-advantage-over-similar-stocks': `The advantage is smaller than ${100 * METHOD.minLift} points, even at its best.`, 'moves-more-but-the-reference-trade-loses': 'It moves more, but the test trade loses after costs.', 'fewer-strong-moves-than-similar-stocks': 'It has fewer strong moves than similar stocks.' };
  return n[key];
}
// what was seen, in words; the labels beside it say how much it is worth
export function overall(up, down) {
  const U = up.rate - up.normal >= METHOD.minLift, D = down.rate - down.normal >= METHOD.minLift, sure = (s) => s.label === 'Promising', so = (U && !sure(up)) || (D && !sure(down)) ? 'So far: ' : '';
  if (U && D) return [`${so}strong movement in both directions`, 'It finds more strong moves than similar stocks, both up and down. The direction is unclear, so another signal is needed to choose between buying and short selling.'];
  if (U) return [`${so}more strong moves up`, `It finds more strong moves up than similar stocks, and not clearly more falls. ${sure(up) ? 'A chance for buying, worth watching.' : 'This is not yet a reliable chance for buying.'}`];
  if (D) return [`${so}more strong moves down`, `It finds more strong falls than similar stocks, and not clearly more rises. ${sure(down) ? 'A chance for short selling, worth watching, if the shares can be borrowed.' : 'This is not yet a reliable chance for short selling.'}`];
  return ['No clear difference', 'Its finds do not make clearly more strong moves than similar stocks, up or down.'];
}
const capital = (s) => s[0].toUpperCase() + s.slice(1), RANK = ['Promising', 'Not testable with current coverage', 'Insufficient data', 'No demonstrated advantage'];

// groups: rowsFor(...); evaluated: evaluate(groups); planned: every find of the plan, so a hold that is not over is named too
export function viewOf(groups, evaluated, { names = {}, planned = [], other = [], ruler = null, demo = false } = {}) {
  const facts = {}, said = summary(groups, evaluated, ruler), cards = {}, band = (o) => (o.closing.band === 'up' ? 1 : o.closing.band === 'down' ? -1 : 0), past = (r) => ({ n: r.past?.n ?? null, ...(r.past?.short ? { q: 1 } : {}), ...(r.regime === 'more-volatile' ? { g: 1 } : r.regime === 'calmer' ? { g: -1 } : {}) }), move = (s, o, r) => ({ ...past(r), s, m: cut(o.closing.ret, 5), u: cut(o.U, 5), z: cut(o.closing.z, 6), b: band(o) }), days = [...groups.flatMap((g) => g.rows.map((r) => r.session)), ...planned.map((f) => f.entry.session)].sort();
  const keep = (symbol, m, asOf) => { const k = `${symbol}|${asOf}`, f = [cut(m.price, 6), cut(m.dollarVol, 4), cut(m.volatility, 4), cut(m.marketCap, 4), m.sector ?? null]; if (facts[k] && facts[k].some((x, i) => x !== f[i])) throw new Error(`${symbol}, ${asOf}: two different sets of facts for one stock on one day`); facts[k] = f; };
  for (const g of groups) {
    const label = said.find((x) => x.screener === g.screener && x.horizon === g.horizon).label, of = (side) => evaluated.answers.find((x) => x.screener === g.screener && x.horizon === g.horizon && x.side === side), rows = [], left = [], seen = new Set();
    for (const r of g.rows) {
      seen.add(`${r.symbol}|${r.session}`); const c = r.controls.filter((x) => ok(x.outcome)); if (!ok(r.outcome) || c.length < K.fewest) { left.push({ s: r.symbol, d: r.session, e: r.entry.minute, why: ok(r.outcome) ? 'few-similar' : r.outcome.status, same: r.same ?? r.controls.length, others: r.others ?? 0 }); continue; }
      keep(r.symbol, r.measures, r.snapshot.asOf); for (const x of c) keep(x.symbol, x.measures, r.snapshot.asOf); rows.push({ ...move(r.symbol, r.outcome, r), d: r.session, e: r.entry.minute, f: r.snapshot.asOf, c: c.map((x) => move(x.symbol, x.outcome, x)) });
    }
    for (const f of planned) if (f.screener === g.screener && !seen.has(`${f.symbol}|${f.entry.session}`)) left.push({ s: f.symbol, d: f.entry.session, e: f.entry.minute, why: g.track === 'intraday' ? 'day-too-short' : 'unfinished' });
    rows.sort((a, b) => ((x, y) => x - y)([1, -1, 0].indexOf(a.b), [1, -1, 0].indexOf(b.b)) || Math.abs(b.z) - Math.abs(a.z)); left.sort((a, b) => (a.why === b.why ? (a.d < b.d ? -1 : 1) : a.why < b.why ? -1 : 1));
    const card = { key: g.screener, name: names[g.screener] || g.screener, compared: rows.length, similar: rows.reduce((a, r) => a + r.c.length, 0), periods: of('long').evidence.all.blocks, rows, left, short: rows.filter((r) => r.q).length, changed: rows.filter((r) => r.g).length };
    for (const [k, side, b] of [['up', 'long', 1], ['down', 'short', -1]]) {
      const x = of(side), p = x.evidence.all, n = rows.filter((r) => r.b === b).length, own = (r) => r.c.filter((y) => y.b === b).length, rate = rows.length ? n / rows.length : null, normal = rows.length ? rows.reduce((a, r) => a + own(r) / r.c.length, 0) / rows.length : null;
      if (rows.length !== p.match.matched || (rows.length && !(near(rate, p.matchedRate) && near(normal, p.controlRate) && near(rate - normal, p.lift.mean)))) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}: the stocks on the page do not give the engine's number`);
      const m = money(g.rows.map((r) => ({ t: r.trades[side], day: r.session }))), shown = label[side], why = shown === 'Not testable with current coverage' ? [whyOf('missing-outcomes', x.evidence)] : shown === 'Promising' ? [] : x.why.map((w) => whyOf(w, x.evidence)).filter(Boolean);
      const unfair = ruler && !ruler[`${g.track}|${g.horizon}`]?.ok; if (unfair) why.unshift('U was not shown to be a fair measure for this holding time.'); else if (shown === 'Insufficient data' && x.key === 'preliminary') why.unshift('Trades without a known end could take the profit away.');
      card[k] = { n, rate, normal, similar: rows.reduce((a, r) => a + own(r), 0), low: p.lift.low, high: p.lift.high, label: shown, why, r: m.completed.expectancyR, trades: m.completed.trades, open: m.unresolved, lost: m.unresolved ? m.lost?.expectancyR ?? null : null };
    }
    const [headline, text] = rows.length ? overall(card.up, card.down) : ['Nothing to compare yet', 'No find has a result and enough similar stocks.']; card.headline = capital(headline); card.text = text; card.label = RANK.find((l) => card.up.label === l || card.down.label === l); (cards[g.horizon] ||= []).push(card);
  }
  // The separate check with stocks of other industries: described with the engine's own arithmetic, but it is not one of the
  // report's questions. It gets no label, changes none, and its finds are exactly those the main comparison left out.
  for (const g of other) {
    const card = cards[g.horizon]?.find((c) => c.key === g.screener), main = new Set(card.rows.map((r) => `${r.s}|${r.d}`)), rows = [], used = g.rows.filter((r) => ok(r.outcome)).map((r) => ({ ...r, controls: r.controls.filter((x) => ok(x.outcome)) })).filter((r) => r.controls.length >= K.fewest); if (!used.length) continue;
    for (const r of used) {
      if (main.has(`${r.symbol}|${r.session}`)) throw new Error(`${r.symbol}, ${r.session}: a find cannot be in both comparisons`); if (r.controls.some((x) => !x.measures.sector || x.measures.sector === r.measures.sector)) throw new Error(`${r.symbol}, ${r.session}: the other-industry check holds a stock of the same or an unknown industry`);
      keep(r.symbol, r.measures, r.snapshot.asOf); for (const x of r.controls) keep(x.symbol, x.measures, r.snapshot.asOf); rows.push({ ...move(r.symbol, r.outcome, r), d: r.session, e: r.entry.minute, f: r.snapshot.asOf, same: r.same, c: r.controls.map((x) => move(x.symbol, x.outcome, x)) });
    }
    rows.sort((a, b) => ((x, y) => x - y)([1, -1, 0].indexOf(a.b), [1, -1, 0].indexOf(b.b)) || Math.abs(b.z) - Math.abs(a.z)); const x = { compared: rows.length, similar: rows.reduce((a, r) => a + r.c.length, 0), rows };
    for (const [k, side, b] of [['up', 'long', 1], ['down', 'short', -1]]) {
      const p = assess(g.rows, side, { track: g.track, horizon: g.horizon, tests: TESTS[g.screener] }).all, n = rows.filter((r) => r.b === b).length, own = (r) => r.c.filter((y) => y.b === b).length; if (p.match.matched !== rows.length || !near(n / rows.length, p.matchedRate) || !near(rows.reduce((a, r) => a + own(r) / r.c.length, 0) / rows.length, p.controlRate)) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}, other industries: the stocks on the page do not give the engine's number`);
      x[k] = { n, rate: p.matchedRate, normal: p.controlRate, similar: rows.reduce((a, r) => a + own(r), 0), low: p.lift.low, high: p.lift.high }; x.balance = p.match.balance; x.gaps = Object.fromEntries(Object.entries(p.match.measures).map(([q, v]) => [q, v.gap == null || !Number.isFinite(v.gap) ? null : cut(v.gap, 3)])); x.features = p.match.features.map((f) => ({ name: f.name, main: f.main, above: cut(f.above, 3), state: f.state }));
    }
    card.other = x;
  }
  const { price, dollarVol, volatility, marketCap } = Object.fromEntries(Object.entries(K.calipers).map(([k, v]) => [k, +Math.exp(v).toFixed(2)]));
  return { demo, method: evaluated.method, from: days[0], to: days.at(-1), tracks: ['intraday', 'swing'].filter((t) => groups.some((g) => g.track === t)).map((t) => ({ key: t, horizons: [...METHOD.tracks[t].horizons], past: METHOD.tracks[t].lookback, least: METHOD.tracks[t].minHistory, main: METHOD.tracks[t].primary })), strong: METHOD.bands.strong, ruler, fair: METHOD.validation.strong, wanted: K.wanted, fewest: K.fewest, gate: { blocks: G.blocks }, worst: K.balance.worst, limits: { price, dollarVol, volatility, marketCap }, reasons: REASONS, sectors: SECTORS, facts, cards };
}
