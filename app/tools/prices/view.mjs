// Price research — what the report page shows, taken from the engine's own answer and nothing else.
// It decides nothing: labels come from results.mjs, percentages and ranges from the engine. It adds the
// finds and similar stocks behind every percentage, counts them again, and refuses to make a page if the
// stocks on the page do not give the engine's number.
import { METHOD } from '../../core/evaluation/method.mjs';
import { testsFor } from '../../core/evaluation/plan.mjs';
import { reaches } from '../../core/evaluation/stats.mjs';
import { assess } from '../../core/evaluation/verdict.mjs';
import { moneyOf, summary } from './results.mjs';

const ok = (o) => o?.status === 'ok', near = (a, b) => Math.abs(a - b) < 1e-9, G = METHOD.gate, K = METHOD.controls, cut = (x, n) => (x == null ? null : +x.toPrecision(n));
export const REASONS = {
  'not-on-an-exchange': 'Not on a US exchange, so not judged', 'not-traded-that-day': 'Did not trade that day', 'no-price-after-entry': 'No trade after the entry time', 'no-price-within-5-minutes': 'No trade within 5 minutes of the entry',
  'stopped-trading': 'Stopped trading during the hold', 'no-trade-on-a-held-day': 'No trade on one of the days held', 'baseline-insufficient': 'Too little past to know its usual move', 'baseline-no-movement': 'No past movement to measure against',
  'horizon-incomplete': 'Prices missing during the hold', 'no-prices': 'No prices', 'few-similar': `Fewer than ${K.fewest} similar stocks of its industry with a result`, unfinished: 'The hold is not over yet', 'day-too-short': 'Found too late: not enough time left that day',
};
// two-digit industry groups of the official SIC list, shortened
export const SECTORS = Object.fromEntries('01 Farming crops|02 Livestock|07 Farm services|08 Forestry|09 Fishing|10 Metal mining|12 Coal mining|13 Oil and gas|14 Minerals mining|15 Building construction|16 Heavy construction|17 Construction trades|20 Food products|21 Tobacco|22 Textiles|23 Clothing|24 Wood products|25 Furniture|26 Paper|27 Printing and publishing|28 Chemicals and medicines|29 Oil refining|30 Rubber and plastics|31 Leather|32 Stone, glass and concrete|33 Metals|34 Metal products|35 Machinery and computers|36 Electronics|37 Vehicles and aircraft|38 Instruments and medical devices|39 Other manufacturing|40 Railways|41 Passenger transport|42 Trucking and storage|44 Shipping|45 Airlines|46 Pipelines|47 Transport services|48 Communications|49 Power, gas and water|50 Wholesale, durable goods|51 Wholesale, other goods|52 Building supplies shops|53 General shops|54 Food shops|55 Car dealers and fuel|56 Clothing shops|57 Furniture shops|58 Restaurants|59 Other shops|60 Banks|61 Lending|62 Brokers and exchanges|63 Insurance|64 Insurance agents|65 Property|67 Holding and investment companies|70 Hotels|72 Personal services|73 Software and business services|75 Car services|76 Repairs|78 Film|79 Leisure|80 Health services|81 Legal services|82 Education|83 Social services|84 Museums|86 Associations|87 Engineering and management services|89 Other services|99 Not classified'.split('|').map((x) => [x.slice(0, 2), x.slice(3)]));

function whyOf(key, a) {
  const p = a.all, way = a.side === 'short' ? 'down' : 'up', n = { 'few-finds': `Only ${p.compared} finds could be compared; ${G.events} are needed.`, 'few-days': `Compared finds on only ${p.days} days; ${G.days} are needed.`, 'few-stocks': `Compared finds of only ${p.symbols} different stocks; ${G.symbols} are needed.`, 'few-separate-periods': `Only ${p.blocks} separate time periods; ${G.blocks} are needed.`,
    'too-much-repeated-evidence': 'The same days or stocks repeat too often to count as separate proof.', 'missing-outcomes': `${Math.round(100 * (1 - p.coverage))}% of the finds have no result; at most ${Math.round(100 * (1 - G.coverage))}% may be missing.`, 'small-over-all-finds': `Too many finds could not be compared. Counted over all finds, the advantage in strong moves is smaller than ${100 * METHOD.minLift} points.`, 'direction-small-over-all-finds': `Too many finds could not be compared. Counted over all finds, the ${way} side wins by less than ${100 * METHOD.minLift} points (number 4).`, 'controls-not-alike': 'The similar stocks are not similar enough on average.', 'feature-matched-away': 'The finds and the similar stocks do not differ in what this screener looks for.',
    'too-uncertain': 'The difference could still be luck.', 'no-material-advantage-over-similar-stocks': `The advantage is smaller than ${100 * METHOD.minLift} points, even at its best.`, 'no-direction': `It has more strong moves ${way}, but the ${way} side does not win (number 4).`, 'direction-uncertain': p.lean.low > 0 && reaches(p.lean.mean, METHOD.minLift) ? `The ${way} side wins so far, but with this many questions asked it could still be luck (number 4).` : `It has more strong moves ${way}, but it is not clear enough yet that the ${way} side wins (number 4).`, 'holding-loses': 'Held to the end, it loses after costs.', 'holding-earns-nothing': 'Held to the end, it did not earn its costs.', 'fewer-strong-moves-than-similar-stocks': 'It has fewer strong moves than similar stocks.' };
  return n[key];
}
// Which side of the entry has more space than for similar stocks: 1 up, -1 down, 0 neither clearly, null too few to say.
// The engine's own rule for it: at least 5 points, and surely so.
export const sideOf = ({ low, high, mean }) => (low == null ? null : low > 0 && reaches(mean, METHOD.minLift) ? 1 : high < 0 && reaches(-mean, METHOD.minLift) ? -1 : 0);
// what was seen, in words; the labels beside it say how much it is worth. The direction comes from the space around the
// entry: wilder stocks have more strong moves both ways, so strong moves alone never name a side
const UNSURE = ['Insufficient data', 'Not testable with current coverage'];
export function overall(up, down, side) {
  if (side == null) return ['Too early to say', 'Its finds come from too few separate time periods, so nobody can say yet how much of this is luck.'];
  const more = (s) => reaches(s.rate - s.normal, METHOD.minLift), U = more(up), D = more(down), sure = (s) => s.label === 'Promising', so = (...l) => (l.some((s) => UNSURE.includes(s.label)) ? 'So far: ' : ''), worth = (s, what) => (sure(s) ? `A chance for ${what}, worth watching.` : `This is not yet a reliable chance for ${what}.`);
  if (side > 0) return U ? [`${so(up)}more strong moves up, and the up side wins`, `Its stocks go further above the entry than below it, more than similar stocks do.${D ? ' It also has more strong falls.' : ''} ${worth(up, 'buying')}`] : [`${so(up)}the up side wins, but without more strong moves up`, 'Its stocks go a little further up than down. But they do not make clearly more strong moves up than similar stocks.'];
  if (side < 0) return D ? [`${so(down)}more strong moves down, and the down side wins`, `Its stocks go further below the entry than above it, more than similar stocks do.${U ? ' It also has more strong rises.' : ''} ${worth(down, 'short selling')}${sure(down) ? ' Only if the shares can be borrowed.' : ''}`] : [`${so(down)}the down side wins, but without more strong moves down`, 'Its stocks go a little further down than up. But they do not make clearly more strong moves down than similar stocks.'];
  if (U && D) return [`${so(up, down)}big moves both ways, but no side wins`, 'It finds wilder stocks: more strong moves up and more strong falls. You would need another signal to choose between buying and short selling.'];
  if (U || D) return [`${so(U ? up : down)}more strong moves ${U ? 'up' : 'down'}, but no side clearly wins`, 'The space above and below the entry is not clearly different from similar stocks.'];
  return ['No clear difference', 'Its finds do not make clearly more strong moves than similar stocks, and no side clearly wins.'];
}
const capital = (s) => s[0].toUpperCase() + s.slice(1), RANK = ['Promising', 'Not testable with current coverage', 'Insufficient data', 'No demonstrated advantage'];
// the share of the way that lies above the entry, from the two points shown on the page
const above = ({ hi, lo }) => (hi + lo > 0 ? hi / (hi + lo) : 0.5), mean = (l, f) => l.reduce((a, x) => a + f(x), 0) / l.length;
// Number 4. The page shows every find's highest and lowest point, so the engine's number is counted again from those
function spaceOf(rows, lean, where) {
  if (!rows.length) return { rate: null, normal: null, low: null, high: null, side: null, up: null, down: null }; const rate = mean(rows, above), normal = mean(rows, (r) => mean(r.c, above)), off = (a, b) => !(Math.abs(a - b) < 2e-5);
  if (off(rate, lean.above) || off(normal, lean.controlAbove) || off(rate - normal, lean.mean)) throw new Error(`${where}, space above the entry: the stocks on the page do not give the engine's number`);
  return { rate: lean.above, normal: lean.controlAbove, low: lean.low, high: lean.high, side: sideOf(lean), up: mean(rows, (r) => r.hi), down: mean(rows, (r) => r.lo) };
}

// groups: rowsFor(...); evaluated: evaluate(groups); planned: every find of the plan, so a hold that is not over is named too
// gone: own screeners that were deleted or changed since. They stay in the count and off the page
export function viewOf(groups, evaluated, { names = {}, gone = [], planned = [], other = [], ruler = null, demo = false } = {}) {
  const facts = {}, said = summary(groups, evaluated, ruler), cards = {}, band = (o) => (o.closing.band === 'up' ? 1 : o.closing.band === 'down' ? -1 : 0), past = (r) => ({ n: r.past?.n ?? null, ...(r.past?.short ? { q: 1 } : {}), ...(r.regime === 'more-volatile' ? { g: 1 } : r.regime === 'calmer' ? { g: -1 } : {}) }), move = (s, o, r) => ({ ...past(r), s, m: cut(o.closing.ret, 5), u: cut(o.U, 5), z: cut(o.closing.z, 6), b: band(o), hi: cut(Math.max(0, o.excursion.highU), 5), lo: cut(Math.max(0, -o.excursion.lowU), 5) }), days = [...groups.flatMap((g) => g.rows.map((r) => r.session)), ...planned.map((f) => f.entry.session)].sort();
  const keep = (symbol, m, asOf) => { const k = `${symbol}|${asOf}`, f = [cut(m.price, 6), cut(m.dollarVol, 4), cut(m.volatility, 4), cut(m.marketCap, 4), m.sector ?? null]; if (facts[k] && facts[k].some((x, i) => x !== f[i])) throw new Error(`${symbol}, ${asOf}: two different sets of facts for one stock on one day`); facts[k] = f; };
  for (const g of groups) {
    const label = said.find((x) => x.screener === g.screener && x.horizon === g.horizon).label, of = (side) => evaluated.answers.find((x) => x.screener === g.screener && x.horizon === g.horizon && x.side === side), rows = [], left = [], seen = new Set(), outside = new Set(g.outside);
    for (const r of g.rows) {
      if (r.outcome.status === 'not-on-an-exchange' || outside.has(`${r.symbol}|${r.session}`)) throw new Error(`${r.symbol}, ${r.session}: not on a US exchange, so it cannot be judged`);
      seen.add(`${r.symbol}|${r.session}`); const c = r.controls.filter((x) => ok(x.outcome)); if (!ok(r.outcome) || c.length < K.fewest) { left.push({ s: r.symbol, d: r.session, e: r.entry.minute, why: ok(r.outcome) ? 'few-similar' : r.outcome.status, same: r.same ?? r.controls.length, others: r.others ?? 0 }); continue; }
      keep(r.symbol, r.measures, r.snapshot.asOf); for (const x of c) keep(x.symbol, x.measures, r.snapshot.asOf); rows.push({ ...move(r.symbol, r.outcome, r), d: r.session, e: r.entry.minute, f: r.snapshot.asOf, c: c.map((x) => move(x.symbol, x.outcome, x)) });
    }
    for (const f of planned) if (f.screener === g.screener && !seen.has(`${f.symbol}|${f.entry.session}`)) left.push({ s: f.symbol, d: f.entry.session, e: f.entry.minute, why: outside.has(`${f.symbol}|${f.entry.session}`) ? 'not-on-an-exchange' : g.track === 'intraday' ? 'day-too-short' : 'unfinished' });
    rows.sort((a, b) => ((x, y) => x - y)([1, -1, 0].indexOf(a.b), [1, -1, 0].indexOf(b.b)) || Math.abs(b.z) - Math.abs(a.z)); left.sort((a, b) => (a.why === b.why ? (a.d < b.d ? -1 : 1) : a.why < b.why ? -1 : 1));
    const card = { key: g.screener, name: names[g.screener] || g.screener, ...(gone.includes(g.screener) ? { gone: 1 } : {}), compared: rows.length, total: g.rows.length, outside: outside.size, similar: rows.reduce((a, r) => a + r.c.length, 0), periods: of('long').evidence.all.blocks, rows, left, short: rows.filter((r) => r.q).length, changed: rows.filter((r) => r.g).length };
    for (const [k, side, b] of [['up', 'long', 1], ['down', 'short', -1]]) {
      const x = of(side), p = x.evidence.all, n = rows.filter((r) => r.b === b).length, own = (r) => r.c.filter((y) => y.b === b).length, rate = rows.length ? n / rows.length : null, normal = rows.length ? rows.reduce((a, r) => a + own(r) / r.c.length, 0) / rows.length : null;
      if (rows.length !== p.match.matched || (rows.length && !(near(rate, p.matchedRate) && near(normal, p.controlRate) && near(rate - normal, p.lift.mean)))) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}: the stocks on the page do not give the engine's number`);
      const over = rows.length ? (rate - normal) * rows.length / g.rows.length : null; if (rows.length && !near(over, p.lift.over)) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}: the page counts another number over all finds than the engine`);
      const m = moneyOf(g.rows, side), shown = label[side], why = shown === 'Not testable with current coverage' ? [whyOf('missing-outcomes', x.evidence)] : shown === 'Promising' ? [] : x.why.map((w) => whyOf(w, x.evidence)).filter(Boolean);
      if (m.completed.holds !== p.hold.n || (p.hold.n && !near(m.completed.average, p.hold.mean))) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}: two different results after costs`);
      const unfair = ruler && !ruler[`${g.track}|${g.horizon}`]?.ok; if (unfair) why.unshift('U was not shown to be a fair measure for this holding time.'); else if (shown === 'Insufficient data' && x.key === 'preliminary') why.unshift('Finds without a known end could take the profit away.');
      card[k] = { n, rate, normal, similar: rows.reduce((a, r) => a + own(r), 0), low: p.lift.low, high: p.lift.high, over, label: shown, why, hold: m.completed.average, held: m.completed.holds, open: m.unresolved, lost: m.unresolved ? m.lost?.average ?? null : null };
    }
    card.space = { ...spaceOf(rows, of('long').evidence.all.lean, `${g.screener}, ${g.track} ${g.horizon}`), over: of('long').evidence.all.lean.over };
    const [headline, text] = rows.length ? overall(card.up, card.down, card.space.side) : ['Nothing to compare yet', 'No find has a result and enough similar stocks.']; card.headline = capital(headline); card.text = text; card.label = RANK.find((l) => card.up.label === l || card.down.label === l); (cards[g.horizon] ||= []).push(card);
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
      const p = assess(g.rows, side, { track: g.track, horizon: g.horizon, tests: testsFor(g.screener) }).all, n = rows.filter((r) => r.b === b).length, own = (r) => r.c.filter((y) => y.b === b).length; if (p.match.matched !== rows.length || !near(n / rows.length, p.matchedRate) || !near(rows.reduce((a, r) => a + own(r) / r.c.length, 0) / rows.length, p.controlRate)) throw new Error(`${g.screener}, ${g.track} ${g.horizon}, ${k}, other industries: the stocks on the page do not give the engine's number`);
      x[k] = { n, rate: p.matchedRate, normal: p.controlRate, similar: rows.reduce((a, r) => a + own(r), 0), low: p.lift.low, high: p.lift.high }; if (k === 'up') x.space = spaceOf(rows, p.lean, `${g.screener}, ${g.track} ${g.horizon}, other industries`); x.balance = p.match.balance; x.gaps = Object.fromEntries(Object.entries(p.match.measures).map(([q, v]) => [q, v.gap == null || !Number.isFinite(v.gap) ? null : cut(v.gap, 3)])); x.features = p.match.features.map((f) => ({ name: f.name, main: f.main, above: cut(f.above, 3), state: f.state }));
    }
    card.other = x;
  }
  const { price, dollarVol, volatility, marketCap } = Object.fromEntries(Object.entries(K.calipers).map(([k, v]) => [k, +Math.exp(v).toFixed(2)]));
  return { demo, method: evaluated.method, from: days[0], to: days.at(-1), tracks: ['intraday', 'swing'].filter((t) => groups.some((g) => g.track === t)).map((t) => ({ key: t, horizons: [...METHOD.tracks[t].horizons], past: METHOD.tracks[t].lookback, least: METHOD.tracks[t].minHistory, main: METHOD.tracks[t].primary })), strong: METHOD.bands.strong, ruler, fair: METHOD.validation.strong, wanted: K.wanted, fewest: K.fewest, gate: { blocks: G.blocks }, least: 100 * METHOD.minLift, worst: K.balance.worst, limits: { price, dollarVol, volatility, marketCap }, reasons: REASONS, sectors: SECTORS, facts, cards };
}
