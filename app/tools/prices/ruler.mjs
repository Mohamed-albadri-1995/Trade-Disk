// Price research — is U a fair ruler on real prices, for minutes held as well as for days?
// Asked only of the time BEFORE the first market list, so no find and nothing after a find is looked at, and
// answered before any screener result. The moves are measured by the very code that measures the finds.
// The numbers that must be shown are the method's own (METHOD.validation), written down long before.
// It is weaker than calibration.mjs, which alone can lead to a frozen method: these stocks were collected because a
// screener picked them, or something like them, LATER. So a good answer here means "nothing against U", not "certified".
import { METHOD } from '../../core/evaluation/method.mjs';
import { secondsAt } from '../../core/evaluation/time.mjs';
import { dayResult, result } from './measure.mjs';

const N = METHOD.validation, B = METHOD.bands, T = METHOD.tracks;
export const MINUTES = [METHOD.entry.openMinute, 720], WANTED = 600;     // 09:35 and noon; at most this many stocks, evenly through the alphabet
export const sample = (names) => { const l = [...names].sort(), step = Math.max(1, l.length / WANTED); return Array.from({ length: Math.min(l.length, WANTED) }, (_, i) => l[Math.floor(i * step)]); };

// one stock: { 'intraday|60|575': { moves, noU, up, down, far, short } }. Moves of one stock never overlap, and are at least N.every sessions apart
export function rulerOf(stock, market, until) {
  const end = market.sessions.findIndex((d) => d >= until), before = { ...market, sessions: market.sessions.slice(0, end) }, out = {};     // nothing from the first list on exists here
  const past = { ...stock, daily: stock.daily.slice(0, end) }, add = (key, r) => {
    if (!r?.due || !['ok', 'baseline-insufficient', 'baseline-no-movement'].includes(r.outcome.status)) return; const x = out[key] ||= { moves: 0, noU: 0, up: 0, down: 0, far: 0, short: 0 }, o = r.outcome; x.moves++;
    if (o.status !== 'ok') { x.noU++; return; } if (o.closing.band === 'up') x.up++; if (o.closing.band === 'down') x.down++; if (o.closing.exceptional) x.far++; if (r.past.short) x.short++;
  };
  for (const minute of MINUTES) for (const track of ['swing', 'intraday']) for (let i = T[track].minHistory + (track === 'swing' ? 1 : 0), k = 0; i < end; i += N.every, k++) {
    const entry = { session: market.sessions[i], minute, earliest: secondsAt(market.sessions[i], minute) }, r = track === 'swing' ? result(past, before, entry, { dollarVol: null }).horizons : dayResult(past, before, entry, { dollarVol: null });
    for (const h of T[track].horizons) if (track === 'intraday' || (i >= T.swing.minHistory + h && k % Math.ceil(h / N.every) === 0)) add(`${track}|${h}|${minute}`, r[h]);
  }
  return out;
}
// all stocks together. ok = both minutes show enough moves of enough stocks, few without U, and a share of strong moves within the method's limits
export function rulerCheck(list) {
  const out = {}; for (const track of Object.keys(T)) for (const h of T[track].horizons) {
    const at = MINUTES.map((minute) => { const l = list.map((x) => x[`${track}|${h}|${minute}`]).filter(Boolean), sum = (k) => l.reduce((a, x) => a + x[k], 0), moves = sum('moves'), noU = sum('noU'), n = moves - noU, up = n ? sum('up') / n : null, down = n ? sum('down') / n : null, strong = n ? (sum('up') + sum('down')) / n : null;
      const why = l.length < N.stocks || moves < N.moves ? 'too-few' : noU > N.noU * moves ? 'no-u' : strong < N.strong[0] ? 'too-long' : strong > N.strong[1] ? 'too-short' : null; return { minute, stocks: l.length, moves, noU, short: sum('short'), up, down, strong, far: n ? sum('far') / n : null, why }; });
    out[`${track}|${h}`] = { ok: at.every((x) => !x.why), at };
  }
  return out;
}
