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
