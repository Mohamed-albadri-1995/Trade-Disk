// Trade-Disk — one stock on one day, everything saved about it, laid out in reading order.
// Pure: takes the API's answer and returns titled sections of [name, value, kind] lines,
// so what the page contains is tested. Nothing is dropped: values a free source cannot
// give are named together at the end instead of shown as rows of blanks.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const size = { small: 'Small company', mid: 'Medium-size company', large: 'Large company' };
const usd = (v) => (v && v !== '—' ? (String(v).startsWith('$') ? v : '$' + v) : null);
const word = (v) => (typeof v === 'string' && v === v.toUpperCase() ? v.charAt(0) + v.slice(1).toLowerCase() : v);

export function stockSections(d) {
  const c = d.card || {}, a = d.analysis || {}, t = a.technical || {}, f = a.fundamental || {}, k = a.canslim || {}, r = d.result, o = d.outcome;
  const line = (n, v, kind) => [n, v ?? null, kind];
  const list = [];
  const add = (title, about, rows, extra = {}) => { const has = rows.filter((x) => x[1] != null && x[1] !== ''); if (has.length || extra.table) list.push({ title, about, rows: has, ...extra }); };

  add('How the day went', o ? `If you had bought at ${o.entryTime} New York time, the first price after it appeared (never before 09:35), and sold at the close. Before costs.` : r ? '' : 'The day’s result is added after the market closes.', [
    line('Buy price', o?.entry, 'money'), line('Close', r?.close, 'money'), line('Result', o?.ret, 'pct'), line('SPY over the same time', o?.spy, 'pct'),
    line('Day’s open', r?.open, 'money'), line('Day’s high', r?.high, 'money'), line('Day’s low', r?.low, 'money'),
    line('Best point after buying', o?.up, 'pct'), line('Worst point after buying', o?.down, 'pct')], { chart: !!r?.bars?.length });
  add('When it was found', '', d.found.flatMap((x) => [line(x.name, `First seen ${x.first}, last seen ${x.last} New York time`)]), {
    table: d.scans.length ? { cols: [['at', 'Time', 'time'], ['screener', 'Screener'], ['price', 'Price', 'money'], ['change', 'Change', 'pct'], ['rvol', 'Relative volume', 'times'], ['score', 'Activity', 'num']], rows: d.scans, name: 'Every scan that found it' } : null });
  const line4 = c.changeLine || [];
  add('Price and volume at that scan', '', [
    line('Price', c.p, 'money'), line('Change today', c.c, 'pct'), line('Change today in dollars', c.abs, 'signed'), line('Previous close', line4[0], 'money'),
    line('Today’s volume against normal', c.r, 'times'), line('Normal daily range', c.adr, 'pctPlain'), line('Activity score (0 to 99)', c.s, 'num'),
    line('Pre-market move', c.pmPct, 'pct'), line('Pre-market high', c.pmHigh || null, 'money'), line('Pre-market low', c.pmLow || null, 'money'), line('Pre-market range against a normal day', c.pm, 'times'),
    line('Above its 20-day average', c.ema), line('Averages stacked upward', c.stacked), line('Earnings growth 25% or more', c.cs), line('News in the last day', c.news), line('Tags', (c.tags || []).join(', '))]);
  add('Trend and momentum', a.asOf ? `Worked out ${a.asOf}.` : '', [
    line('RSI (14)', t.rsi14, 'num'), line('5-day average', t.sma5, 'money'), line('9-day average', t.ema9, 'money'), line('13-day average', t.ema13, 'money'), line('20-day average', t.ema20, 'money'), line('50-day average', t.ema50, 'money'), line('200-day average', t.sma200, 'money'),
    line('Above its 20 and 50-day averages', t.bullish), line('Averages in rising order', t.alignment),
    line('MACD', t.macd?.line, 'num'), line('MACD signal', t.macd?.signal, 'num'), line('MACD difference', t.macd?.hist, 'num'), line('MACD above its signal', t.macd?.above), line('Stochastic %K', t.stoch?.k, 'num'), line('Stochastic %D', t.stoch?.d, 'num'),
    line('Change in 20 days', t.roc20Pct, 'pct'), line('Change in 3 months', t.mom3mPct, 'pct'), line('Change in 6 months', t.mom6mPct, 'pct')]);
  add('Important prices', '', [
    line('52-week high', t.high52, 'money'), line('52-week low', t.low52, 'money'), line('Distance from 52-week high', t.distFromHighPct, 'pct'),
    line('Resistance, near', t.resistance?.r1, 'money'), line('Resistance, far', t.resistance?.r2, 'money'), line('Support, near', t.support?.near, 'money'), line('Support, far', t.support?.major, 'money'), line('Pivot', t.pivot, 'money'),
    line('Place in this week’s range', t.rangePosPct?.week, 'pctPlain'), line('Place in this month’s range', t.rangePosPct?.month, 'pctPlain'), line('Place in 3-month range', t.rangePosPct?.quarter, 'pctPlain'), line('Place in 52-week range', t.rangePosPct?.year, 'pctPlain'),
    line('Average daily range in dollars', t.atr14, 'money'), line('Average daily range', t.adrPct20, 'pctPlain'), line('Day’s range against normal', t.dailyMoveAtr, 'times')]);
  add('Volume', '', [
    line('Last full day', t.volumeSession, 'big'), line('Average day', t.avgVol20, 'big'), line('Last full day against average', t.rvol20, 'times'), line('Up-day volume against down-day volume', t.upDownVolRatio, 'times'), line('More buying than selling', t.accumulation)]);
  add('The company', '', [
    line('Name', d.name), line('Industry', c.sec && c.sec !== '—' ? c.sec : null), line('Exchange', c.ex), line('Size', size[c.capBand]), line('Market cap', usd(f.marketCapStr || c.cap)),
    line('Price / earnings', f.pe, 'num'), line('Price / sales', f.ps, 'num'), line('Earnings per share, last 12 months', f.epsTtm, 'money'), line('Earnings per share, latest quarter vs year before', f.epsYoyPct, 'pct'),
    line('Sales, last 12 months', f.revenueTtmStr), line('Sales growth, year', f.revenueYoyPct, 'pct'), line('Sales growth, latest quarter vs year before', f.revenueQoqYoyPct, 'pct'),
    line('Profit, last 12 months', f.netIncomeTtmStr), line('Profit margin', f.netMargin, 'pctPlain'), line('Return on equity', f.roe, 'pctPlain'), line('Shares', f.sharesStr), line('Company figures up to', f.asOf, 'day')]);
  const merge = (eps, rev, key) => { const m = new Map(); for (const x of eps || []) m.set(x[key], { when: String(x[key]), eps: x.value, epsG: x.yoyPct }); for (const x of rev || []) m.set(x[key], { ...(m.get(x[key]) || { when: String(x[key]) }), rev: x.value, revG: x.yoyPct }); return [...m.values()]; };
  const q = merge(f.quarterlyEps, f.quarterlyRevenue, 'label'), y = merge(f.annualEps, f.annualRevenue, 'fy');
  const cols = (g) => [['when', g ? 'Quarter' : 'Year'], ['eps', 'Earnings per share', 'money'], ...(g ? [['epsG', 'vs year before', 'pct']] : []), ['rev', 'Sales', 'bigusd'], ...(g ? [['revG', 'vs year before', 'pct']] : [])];
  if (q.length) add('Results by quarter', '', [], { table: { cols: cols(true), rows: q.reverse() } });
  if (y.length) add('Results by year', '', [], { table: { cols: cols(false), rows: y.reverse() } });
  add('CAN SLIM reading', 'O’Neil’s seven checks, as far as free data allows.', [
    line('C: this quarter’s earnings', k.C?.status), line('A: yearly earnings growth', k.A?.status), line('A: yearly growth over 3 years', k.A?.epsCagr3yPct, 'pct'), line('N: near new highs', k.N?.status),
    line('S: shares and demand', k.S ? (k.S.accumulation ? 'More buying than selling' : 'More selling than buying') : null), line('L: leader or laggard', k.L?.status), line('I: big investors', k.I?.status), line('M: market direction', k.M?.status), line('Heavy market selling days', k.M?.distributionDays)]);
  const m = a.overview?.market;
  add('The market that day', '', [line('Market', word(m?.output || k.M?.regime)), line('Bias', word(m?.bias)), line('Long term', word(m?.long)), line('Middle term', word(m?.mid)), line('Short term', word(m?.short))]);
  const news = f.news?.items || [];
  if (d.analysis) list.push({ title: 'News', about: news.length ? '' : 'No news about this stock in the 48 hours before.', rows: [], news });
  const missing = [];
  if (!d.analysis) missing.push('the day’s analysis (it was not saved for this stock)');
  else { for (const [n, v] of [['forward P/E', f.forwardPe], ['PEG', f.peg], ['enterprise value', f.ev], ['gross margin', f.grossMargin], ['operating margin', f.operatingMargin], ['next earnings date', f.nextEarnings], ['relative strength rank', k.rsPercentile], ['big-investor holdings', null]]) if (v == null) missing.push(n); }
  return { sections: list, missing };
}

// The Results screen's buying rule for one stock: the first 5-minute bar after it was seen,
// never before 09:35 and only in market hours; sold at the close. null when it never traded.
export function dayOutcome(bars, firstSeenSec, close, spy, minuteOf) {
  const e = (bars || []).find((b) => b.t >= firstSeenSec && b.v > 0 && minuteOf(b.t) >= 575 && minuteOf(b.t) < 960);
  if (!e || !(e.o > 0) || !isNum(close)) return null;
  const after = bars.filter((b) => b.t >= e.t), s = (spy?.bars || []).find((b) => b.t === e.t), pct = (x, y) => Math.round((x / y - 1) * 1e4) / 100, m = minuteOf(e.t);
  return { entry: e.o, entryTime: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, ret: pct(close, e.o), spy: s && isNum(spy.close) ? pct(spy.close, s.o) : null, up: pct(Math.max(...after.map((b) => b.h)), e.o), down: pct(Math.min(...after.map((b) => b.l)), e.o) };
}
