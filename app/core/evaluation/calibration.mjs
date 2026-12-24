// Screener Evaluation — is U a fair ruler at the minute we really enter? Shown by recorded prices.
// Nobody can declare this. Freezing needs the prices themselves, and the answer is calculated from
// them here, every time, with the very numbers that are being frozen.
//
// evidence: { track: 'swing', source, universe: { id, asOf, symbols: [...] },
//             stocks: [{ symbol, sessions: [{ day, close, prices: { '575': [price, seconds] } }] }] }
//   universe  the market list the stocks were taken from, dated before the moves that are measured,
//             so companies that later disappeared are in it. Nearly all of them must have prices.
//   prices    the first trade from that New York minute on, with its own time. A daily opening price
//             carries 09:30 and is refused.
// What this cannot know is whether the recorded prices are true. The evidence is a file in the
// repository, so it can be read and compared with its source.
import { METHOD } from './method.mjs';
import { baseline, swingWindows } from './movement.mjs';
import { isSession, nextSession, secondsAt } from './time.mjs';

const memo = new Map(), begins = (day, minute) => { const k = `${day}|${minute}`; if (!memo.has(k)) memo.set(k, secondsAt(day, minute)); return memo.get(k); };

export function calibrate(evidence, { method = METHOD, until = null } = {}) {
  const need = method.validation, bad = [], stop = (why) => ({ ok: false, problems: [why], results: {} });
  if (!evidence || typeof evidence !== 'object' || !Array.isArray(evidence.stocks) || !evidence.stocks.length) return stop('there are no recorded prices');
  if (evidence.track !== 'swing') return stop(`there is no calibration for ${evidence.track} yet`);
  if (typeof evidence.source !== 'string' || !evidence.source.trim()) return stop('the source of the prices is not named');
  const list = evidence.universe, names = evidence.stocks.map((s) => s.symbol); if (!list?.id || !list.asOf || !isSession(list.asOf) || !Array.isArray(list.symbols)) return stop('the stocks do not come from a dated market list');
  if (new Set(names).size < names.length) return stop('a stock is there twice'); const known = new Set(list.symbols); if (names.some((n) => !known.has(n))) return stop('a stock is not in the market list');
  if (names.length < need.listed * known.size) return stop(`only ${names.length} of ${known.size} listed stocks have prices`);
  const minutes = [...new Set(evidence.stocks.flatMap((s) => (s.sessions || []).flatMap((x) => Object.keys(x.prices || {}))))].map(Number).sort((a, b) => a - b);
  if (minutes.some((m) => !Number.isInteger(m) || m < method.entry.openMinute)) return stop('a price from before 09:35'); if (!minutes.includes(method.entry.openMinute) || minutes.length < need.minutes) return stop('prices at 09:35 and at a later minute are needed');
  for (const { symbol, sessions: l } of evidence.stocks) for (let i = 0; i < (l?.length ?? 0); i++) {
    const x = l[i]; if (i ? x.day !== nextSession(l[i - 1].day) : !isSession(x.day)) return stop(`${symbol}: a session is missing before ${x.day}`); if (until && x.day > until) return stop(`${symbol}: prices from after the freezing date`); if (!(x.close > 0)) return stop(`${symbol}: no close on ${x.day}`);
    for (const [m, p] of Object.entries(x.prices || {})) { if (p === null) continue; const late = Array.isArray(p) ? p[1] - begins(x.day, +m) : NaN; if (!(p[0] > 0) || !(late >= 0 && late < need.late * 60)) return stop(`${symbol}: the price for minute ${m} on ${x.day} was not traded at that minute`); }
  }
  const results = {};
  for (const minute of minutes) for (const h of method.tracks.swing.horizons) {
    const r = { moves: 0, stocks: 0, strong: 0, noU: 0 }, step = Math.max(h, need.every);        // moves of one stock never overlap
    for (const { sessions: l } of evidence.stocks) {
      const by = new Map(l.map((x) => [x.day, x.prices?.[minute]?.[0] ?? null])); let any = false;
      for (let i = method.tracks.swing.minHistory + h; i + h < l.length; i += step) {
        const day = l[i].day, p = by.get(day); if (!(day > list.asOf) || !(p > 0)) continue;
        const b = baseline(swingWindows(l, h, { session: day, minute }, (d) => by.get(d), method.tracks.swing), { track: 'swing', before: day, method }); r.moves++; any = true;
        if (!(b.U > 0)) { r.noU++; continue; } if (Math.abs(Math.log(l[i + h].close / p)) >= method.bands.strong * b.U) r.strong++;
      }
      if (any) r.stocks++;
    }
    const share = r.moves > r.noU ? r.strong / (r.moves - r.noU) : null, at = `minute ${minute}, ${h} sessions`; results[at] = { ...r, share };
    if (r.stocks < need.stocks || r.moves < need.moves) bad.push(`${at}: ${r.moves} moves of ${r.stocks} stocks, ${need.moves} of ${need.stocks} needed`);
    else if (r.noU > need.noU * r.moves) bad.push(`${at}: too many stocks without U`); else if (share < need.strong[0] || share > need.strong[1]) bad.push(`${at}: ${(100 * share).toFixed(1)}% of moves are strong`);
  }
  return { ok: !bad.length, problems: bad, results };
}
