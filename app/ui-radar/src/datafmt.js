// Trade-Disk — how the Data tab writes values and field names in plain words.
const NY = 'America/New_York';
const n = (v, d = 2) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d });
const minus = (v) => (v < 0 ? '−' : '');
export function show(v, kind = 'text') {
  if (v == null || v === '') return '—';
  if (kind === 'day') return new Date(String(v).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  if (kind === 'time') return new Date(v).toLocaleTimeString('en-US', { timeZone: NY, hour: '2-digit', minute: '2-digit', hour12: false }) + ' NY';
  if (kind === 'datetime') return new Date(v).toLocaleString('en-US', { timeZone: NY, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' NY';
  if (kind === 'big' || kind === 'bigusd') { const a = Math.abs(+v), [d, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, '']; return minus(+v) + (kind === 'bigusd' ? '$' : '') + n(a / d, 1) + u; }
  if (kind === 'pctPlain') return minus(+v) + n(Math.abs(+v)) + '%';
  if (['money', 'signed', 'pct', 'times', 'num'].includes(kind) && Number.isFinite(+v)) {
    const a = Math.abs(+v);
    if (kind === 'money') return minus(+v) + '$' + a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: a < 1 ? 4 : 2 });
    if (kind === 'signed') return (+v > 0 ? '+' : minus(+v)) + '$' + a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (kind === 'pct') return (+v > 0 ? '+' : minus(+v)) + n(a) + '%';
    if (kind === 'times') return n(v) + '×';
    return n(v);
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return n(v, 4);
  return String(v);
}
export const toneOf = (v, kind) => (['pct', 'signed'].includes(kind) && v != null ? (+v > 0 ? 'positive' : +v < 0 ? 'negative' : '') : '');

const CARD = { t: 'Stock', n: 'Company', ex: 'Exchange', p: 'Price', c: 'Change today (%)', abs: 'Change today ($)', s: 'Activity score', r: 'Relative volume', adr: 'Normal daily range (%)', pm: 'Pre-market range vs normal day', pmHigh: 'Pre-market high', pmLow: 'Pre-market low', pmRange: 'Pre-market range', pmPct: 'Pre-market move (%)', cap: 'Market cap', capBand: 'Company size', sec: 'Industry', tags: 'Tags', ema: 'Above its 20-day average', stacked: 'Averages stacked upward', news: 'News in the last day', cs: 'Earnings growth 25%+', changeLine: 'Price path today', live: 'On the last scan' };
const BAR = { t: 'Time', o: 'Open', h: 'High', l: 'Low', c: 'Close', v: 'Volume' };
const NAMES = { card: 'Stock card', bars: 'Price every 5 minutes', facts: 'Details', analysis: 'Analysis', snapshot: 'Market', doc: 'Rules', spec: 'Test settings', sym: 'Full symbol', ticker: 'Stock', live: 'On the last scan', updated_at: 'Last changed', created_at: 'Created', first_seen: 'First seen', last_live: 'Last on the scan', taken_at: 'Saved', computed_at: 'Worked out', r: 'R (profit ÷ risk)', qty: 'Quantity', src: 'Old desk tool', hh: 'Highest price', ll: 'Lowest price', up_r: 'Best move up (daily ranges)', down_r: 'Worst move down (daily ranges)', first_seen_min: 'Minutes after the open', rsi14: 'RSI (14)', atr14: 'Average daily range ($)', canslim: 'CAN SLIM', id: 'ID' };
export const HIDE = new Set(['owner_id', 'mark', 'color', 'sort']);
export const isBars = (v) => Array.isArray(v) && v.length > 0 && v[0] && typeof v[0] === 'object' && 'o' in v[0] && 'h' in v[0] && 'l' in v[0];
export function nameOf(key, inside = '') {
  if (inside === 'card' && CARD[key]) return CARD[key];
  if (inside === 'bars' && BAR[key]) return BAR[key];
  if (NAMES[key]) return NAMES[key];
  const s = String(key).replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/\bpct\b/gi, '%').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
// a bare value in a full record: recognise dates and times, otherwise show it as it is
export function plain(v, key, inside) {
  if (inside === 'bars' && key === 't') return show(v * 1000, 'time');
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return show(v, 'datetime');
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return show(v, 'day');
  return show(v);
}

// ── the grid ──
const INSIDE = { macd: 'MACD', stoch: 'Stochastic', support: 'Support', resistance: 'Resistance', rangePosPct: 'Place in range', news: 'News', C: 'C', A: 'A', N: 'N', S: 'S', L: 'L', I: 'I', M: 'M', market: 'Market', headline: 'Result', regime: 'Market', breadth: 'Breadth', model: 'Model', risk: 'Risk', holding: 'Holding', equity: 'Money', ratios: 'Ratios' };
const COLS = { kind: 'What is missing', reason: 'Reason', detail: 'Detail', failed_at: 'Last tried', ema9: '9-day average', ema13: '13-day average', ema20: '20-day average', ema50: '50-day average', sma5: '5-day average', sma200: '200-day average', high52: '52-week high', low52: '52-week low', pe: 'P/E', ps: 'P/S', peg: 'PEG', ev: 'Enterprise value', roe: 'Return on equity %', epsTtm: 'EPS, 12 months', epsYoyPct: 'EPS vs year before %', distFromHighPct: 'From 52-week high %', mom3mPct: '3-month change %', mom6mPct: '6-month change %', roc20Pct: '20-day change %', adrPct20: 'Average daily range %', qty: 'Quantity', firstSeenEt: 'First seen (text)', lastLiveEt: 'Last seen (text)', n: 'Prices', interval: 'Minutes' };
// what happened after a find ('o->h->d5->r'): the time first, then what was measured
const AFTER = { e: 'Buy price', m: 'Minute bought (after midnight)', cost: 'Trading cost %', dv: 'Dollars traded a day', atr: 'Normal daily move %', up: 'Session it first rose 0.5, 1, 1.5, 2, 3 moves', dn: 'Session it first fell 0.5, 1, 1.5, 2 moves', rules: 'Screener version', through: 'Worked out up to', complete: 'Finished' };
const WHAT = { r: 'result %', up: 'best point %', dn: 'worst point %', spy: 'SPY %', sec: 'sector fund %', du: 'days to best', dd: 'days to worst', tu: 'minutes to best', td: 'minutes to worst', pu: 'minutes to +1, +2, +3%', pd: 'minutes to −1, −2%' };
function afterName(p) {
  if (p[1] === 'd') return `Same day: ${WHAT[p[2]] || p[2]}`;
  if (p[1] === 'sec') return p[2] === 'etf' ? 'Sector fund' : 'Sector fund price';
  if (p[1] === 'h') return `After ${p[2] === 'd1' ? '1 day' : `${p[2].slice(1)} days`}: ${WHAT[p[3]] || p[3]}`;
  return AFTER[p[1]] || p[1];
}
// a column id ('analysis->technical->macd->line') → the words above it
export function columnName(id, table = '') {
  const p = id.split('->'), last = p.at(-1);
  if (table === 'radar_signal_outcome' && (p[0] === 'o' || AFTER[id])) return p[0] === 'o' ? afterName(p) : AFTER[id];
  if (p[0] === 'card' && p.length === 2) return last === 'n' ? 'Company' : COLS[last] || nameOf(last, 'card');
  if (table === 'trade' && last === 'r') return 'R (profit ÷ risk)';
  if (table === 'polygon_bars' && last === 'bars') return 'Prices (list)';
  if (p.length === 1) return last === 'n' && table !== 'polygon_bars' ? 'Number' : COLS[last] || nameOf(last);
  const parent = p.length > 2 ? INSIDE[p.at(-2)] : '';
  const own = COLS[last] || nameOf(last);
  return parent ? `${parent}: ${own}` : own;
}
// decoration and second copies of another column: off until switched on
export const quiet = (id) => ['card->t', 'card->mark', 'card->color', 'card->live', 'card->firstSeen', 'card->lastLive', 'card->firstSeenEt', 'card->lastLiveEt', 'sort', 'analysis->overview->mom3mPct', 'analysis->canslim->mom3mPct', 'analysis->overview->rsPercentile'].includes(id);
// a value exactly as stored; only dates, yes/no and blanks are put in words
export function cell(v, type) {
  if (v == null || v === '') return '';
  if (type === 'time') { const d = new Date(v); return d.toLocaleDateString('en-CA', { timeZone: NY }) + ' ' + d.toLocaleTimeString('en-GB', { timeZone: NY, hour: '2-digit', minute: '2-digit' }); }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return v.toLocaleString('en-US', { maximumFractionDigits: 10 });
  return String(v);
}
