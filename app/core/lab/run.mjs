// Trade-Disk — the record of a research run: everything needed to say exactly what was
// tested, and to run it again. Written once with the run and never changed. Kept inside
// lab_backtest.spec.run; the strategy itself is frozen beside it in spec.strategy.
import { createHash } from 'node:crypto';
export const CONTRACT = 1;
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sorted(x[k])])) : x);
export const fingerprint = (x) => createHash('sha256').update(JSON.stringify(sorted(x))).digest('hex').slice(0, 12);
// the parts of a strategy that change its trades: not its name, id or stage, nor the default
// entry assumption (the run records the one it used)
export const rulesHash = ({ side = 'long', entry, exit, risk } = {}) => fingerprint({ side, entry, exit, risk });

// How each run turns a signal into a price. A simulation only: nothing is ever ordered.
export const ENTRY_ASSUMPTIONS = [
  { id: 'desk', label: 'Next candle open (stop and target from the signal close)' },
  { id: 'next_open', label: 'Next candle open (stop and target from the entry price)' },
  { id: 'close', label: 'Signal candle close (theoretical)', warn: 'You only know a candle’s close once it has closed, so this price is hard to get in real life.' },
];
export const shownFill = (id) => (id === 'live' ? 'close' : id || 'desk');      // 'live' was always the same as 'close'

export async function strategyRef(sb, doc) {
  const hash = rulesHash(doc), ref = { id: doc.id || null, name: doc.name || 'Untitled', side: doc.side || 'long', version: null, hash };
  if (!doc.id) return ref;
  const { data } = await sb.from('lab_strategy_version').select('version,doc').eq('strategy_id', doc.id).order('version', { ascending: false });
  const same = (data || []).find((v) => rulesHash(v.doc) === hash);
  return { ...ref, version: same?.version ?? null, ...(same ? {} : { unsaved: true }) };
}
export function runRecord({ screener = null, universe, strategy, timeframe, start, end, eligibility = null, provider, fill, cost, accounting, part, parts, complete }) {
  const setup = { screener, universe, strategy, timeframe, start, end, eligibility, provider, entryAssumption: fill, cost, accounting };
  // same setup → same fingerprint; the part and the outcome are not the setup
  const { name: _n, version: _v, id: _i, unsaved: _u, ...rules } = strategy;
  return { contract: CONTRACT, ...setup, fingerprint: fingerprint({ ...setup, screener: screener && { ...screener, name: undefined }, strategy: rules }), part, parts, status: complete ? 'completed' : 'partial', replay: 'Prices are read again from the provider, so an exact repeat is not guaranteed.', at: new Date().toISOString() };
}
