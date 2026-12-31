// Trade-Disk — Tradovate's own files, read into trades. "Performance" (or "Position History") has one line for every
// buy matched with a sell, with the result in dollars; "Cash History" has the fees. One trade is everything from flat
// back to flat, so the lines of a trade that was entered or left in pieces are put together, and a turn from long to
// short is two trades. The dollars are the broker's; prices and dollars must agree or the line is refused. Pure: no
// database, no clock.
import { csvRows, num } from './csv.mjs';
import { parts } from './calendar.mjs';
import { isCrypto, pointValue } from './futures.mjs';

const NY = 'America/New_York', HOUR = 3600e3, round = (x, d = 2) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d;
const PAIR = { symbol: ['symbol', 'contract', 'contractname'], qty: ['pairedqty', 'qty', 'quantity'], buy: ['buyprice'], sell: ['sellprice'], pnl: ['pnl', 'pl', 'profitloss', 'realizedpnl', 'realizedpl'], tb: ['boughttimestamp', 'boughttime', 'buytime', 'buytimestamp'], ts: ['soldtimestamp', 'soldtime', 'selltime', 'selltimestamp'], b: ['buyfillid'], s: ['sellfillid'], account: ['account', 'accountname', 'accountid'] };
const CASH = { at: ['timestamp', 'time', 'datetime'], delta: ['delta', 'change'], type: ['cashchangetype', 'changetype', 'type'], symbol: ['contract', 'symbol', 'contractname'], account: PAIR.account };

// how far a clock in that zone is ahead of UTC at this moment, in ms; the same for a whole hour
const ahead = new Map();
function offset(zone, ms) {
  const h = Math.floor(ms / HOUR), k = `${zone}|${h}`; if (ahead.has(k)) return ahead.get(k);
  const at = h * HOUR, p = parts(zone, new Date(at)), v = Date.parse(`${p.date}T00:00:00Z`) + (p.hh * 60 + p.mm) * 60000 - at; if (ahead.size > 50000) ahead.clear(); ahead.set(k, v); return v;
}
// '12/29/2026 17:32:05' as a clock in that zone showed it → the moment, or null
export function stamp(text, zone, dayFirst = false) {
  const s = String(text || '').trim(); if (/^\d{4}-\d\d-\d\dT?.*(Z|[+-]\d\d:?\d\d)$/.test(s)) { const t = Date.parse(s.replace(' ', 'T')); return Number.isFinite(t) ? t : null; }
  let m = /^(\d{4})-(\d\d)-(\d\d)[ T,]+(\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*([AP]M)?$/i.exec(s), y, mo, d; if (m) [, y, mo, d] = m; else { m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T,]+(\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*([AP]M)?$/i.exec(s); if (!m) return null; [, mo, d, y] = m; if (dayFirst) [mo, d] = [d, mo]; }
  let h = +m[4]; if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0); const local = Date.UTC(+y, mo - 1, +d, h, +m[5], +(m[6] || 0)), back = new Date(local); if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== +d) return null;
  let t = local; for (let i = 0; i < 3; i++) t = local - offset(zone, t); return t;
}
export const newYork = (ms) => { const s = new Date(ms + offset(NY, ms)).toISOString(); return { date: s.slice(0, 10), time: s.slice(11, 16), day: new Date(`${s.slice(0, 10)}T12:00:00Z`).getUTCDay(), min: +s.slice(11, 13) * 60 + +s.slice(14, 16) }; };
// CME's futures rest from Friday 17:00 to Sunday 18:00 New York, and every evening from 17:00 to 18:00
const shut = (ms) => { const { day, min } = newYork(ms), e = 17 * 60; return day === 6 || (day === 5 && min >= e) || (day === 0 && min < e + 60) || (day >= 1 && day <= 4 && min >= e && min < e + 60); };

function table(text) {
  const rows = csvRows(text); if (!rows.length) return null; const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const read = (cols, need) => { const at = Object.fromEntries(Object.entries(cols).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1])); return need.every((k) => at[k] >= 0) ? rows.slice(1).map((r, i) => ({ line: i + 2, ...Object.fromEntries(Object.entries(at).map(([k, j]) => [k, j >= 0 ? (r[j] || '').trim() : ''])) })) : null; };
  const pairs = read(PAIR, ['symbol', 'qty', 'buy', 'sell', 'pnl', 'tb', 'ts']); if (pairs) return { pairs }; const cash = read(CASH, ['at', 'delta', 'type']); return cash ? { cash } : { unknown: rows[0].join(', ').slice(0, 200) };
}

// The files' texts → matched lines and fee lines, with every time as a moment. zones: tried in this order when none is chosen.
export function readFiles(texts, { zone = null, zones = [NY] } = {}) {
  const raw = [], cash = [], bad = [], unknown = [], accounts = new Set();
  texts.forEach((text, f) => { const t = table(text); if (!t || t.unknown) return unknown.push(t?.unknown || 'an empty file'); for (const r of t.pairs || []) { r.f = f; raw.push(r); if (r.account) accounts.add(r.account); } for (const r of t.cash || []) { cash.push(r); if (r.account) accounts.add(r.account); } });
  const dayFirst = [...raw.flatMap((r) => [r.tb, r.ts]), ...cash.map((r) => r.at)].some((s) => { const m = /^(\d{1,2})\//.exec(s); return m && +m[1] > 12; });
  const good = raw.map((r) => ({ ...r, symbol: r.symbol.toUpperCase(), qty: num(r.qty), buy: num(r.buy), sell: num(r.sell), pnl: num(r.pnl) })).filter((r) => { const why = !r.symbol ? 'no contract' : !(r.qty > 0) ? 'the number of contracts' : r.buy == null || r.sell == null ? 'a price' : r.pnl == null ? 'the result' : stamp(r.tb, NY, dayFirst) == null || stamp(r.ts, NY, dayFirst) == null ? 'a time' : null; if (why) bad.push({ line: r.line, why }); return !why; });
  // in the wrong zone some trades would fall into the hours when the exchange is shut
  const odd = (z) => good.filter((r) => !isCrypto(r.symbol) && (shut(stamp(r.tb, z, dayFirst)) || shut(stamp(r.ts, z, dayFirst)))).length, chosen = zone || zones.find((z) => odd(z) === 0) || zones[0];
  const seen = new Map(), pairs = good.map((r) => {
    let key = r.b && r.s ? `${r.b}-${r.s}` : [r.symbol, r.qty, r.buy, r.sell, r.tb, r.ts].join('|'); if (!(r.b && r.s)) { const k = `${r.f}|${key}`, n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > 1) key += `#${n}`; }
    return { key, line: r.line, symbol: r.symbol, qty: r.qty, buy: r.buy, sell: r.sell, pnl: r.pnl, tb: stamp(r.tb, chosen, dayFirst), ts: stamp(r.ts, chosen, dayFirst) };
  });
  // what one point is worth: the exchange's value as soon as one line agrees with it, else what the broker's own dollars say
  const worth = new Map(); for (const s of new Set(pairs.map((p) => p.symbol))) { const l = pairs.filter((p) => p.symbol === s && p.buy !== p.sell).sort((a, b) => Math.abs(b.sell - b.buy) * b.qty - Math.abs(a.sell - a.buy) * a.qty).slice(0, 25).map((p) => p.pnl / (p.qty * (p.sell - p.buy))).sort((a, b) => a - b), v = l[l.length >> 1], known = pointValue(s); worth.set(s, !l.length ? known || 1 : known && l.some((x) => Math.abs(x / known - 1) < 0.01) ? known : round(v, 6)); }
  const agrees = (p) => Math.abs(p.pnl - p.qty * (p.sell - p.buy) * worth.get(p.symbol)) <= Math.max(0.02, Math.abs(p.pnl) * 0.002), fine = pairs.filter((p) => { const ok = worth.get(p.symbol) > 0 && agrees(p); if (!ok) bad.push({ line: p.line, why: 'the result does not fit the prices' }); return ok; });
  const fees = cash.filter((r) => /fee|commission/i.test(r.type)).map((r) => ({ at: stamp(r.at, chosen, dayFirst), symbol: r.symbol.toUpperCase(), amount: -(num(r.delta) ?? NaN) })).filter((r) => r.at != null && Number.isFinite(r.amount));
  return { pairs: fine, fees, worth, bad: bad.sort((a, b) => a.line - b.line), unknown, accounts: [...accounts], zone: chosen, odd: odd(chosen), hasFees: fees.length > 0 };
}

const ids = (key) => (/^\d+-\d+$/.test(key) ? key.split('-').map(Number) : null), order = (a, b) => a[0] - b[0] || a[1] - b[1];
// The lines of one account → its trades. Two lines belong to one trade when the second was opened before the first was closed.
export function tradesOf(pairs) {
  const out = [], by = new Map(); for (const p of pairs) { const [b, s] = ids(p.key) || [0, 0], buy = [p.tb, b], sell = [p.ts, s], long = order(buy, sell) <= 0; (by.get(p.symbol) || by.set(p.symbol, []).get(p.symbol)).push({ p, long, from: long ? buy : sell, to: long ? sell : buy }); }
  for (const l of by.values()) { let g = null; for (const x of l.sort((a, b) => order(a.from, b.from) || order(a.to, b.to))) { if (g && g.long === x.long && order(x.from, g.to) < 0) { g.pairs.push(x.p); if (order(x.to, g.to) > 0) g.to = x.to; } else { g = { long: x.long, from: x.from, to: x.to, pairs: [x.p] }; out.push(g); } } }
  return out.map((g) => { const qty = g.pairs.reduce((a, p) => a + p.qty, 0), avg = (k) => round(g.pairs.reduce((a, p) => a + p[k] * p.qty, 0) / qty, 10); return { symbol: g.pairs[0].symbol, side: g.long ? 'Long' : 'Short', qty, entry: avg(g.long ? 'buy' : 'sell'), exit: avg(g.long ? 'sell' : 'buy'), gross: round(g.pairs.reduce((a, p) => a + p.pnl, 0)), from: g.from[0], to: g.to[0], pairs: g.pairs, fees: null }; }).sort((a, b) => a.from - b.from || (a.symbol < b.symbol ? -1 : 1));
}

// Every fee line goes to the trade that had a fill in that second, shared by contracts when two had (a turn from long to
// short); else to the trade that was open then. Only a trade whose every fill has a fee line gets its fees: a part of them
// would look like all of them. The others stay without: unknown, not zero. Returns the money that fits no such trade.
export function placeFees(trades, fees) {
  const at = new Map(), add = (t, sec, qty) => { const k = `${t.symbol}|${sec}`, m = at.get(k) || at.set(k, new Map()).get(k); m.set(t, (m.get(t) || 0) + qty); }; for (const t of trades) for (const p of t.pairs) { add(t, Math.round(p.tb / 1000), p.qty); add(t, Math.round(p.ts / 1000), p.qty); }
  const symbols = [...new Set(trades.map((t) => t.symbol))], paid = new Map(), met = new Map(); let left = 0;
  for (const f of fees) {
    const sec = Math.round(f.at / 1000), names = f.symbol ? [f.symbol] : symbols; let hit = null; for (const d of [0, 1, -1, 2, -2]) { hit = names.map((s) => at.get(`${s}|${sec + d}`)).find(Boolean); if (hit) { for (const t of hit.keys()) (met.get(t) || met.set(t, new Set()).get(t)).add(sec + d); break; } }
    if (!hit) { const t = trades.find((x) => names.includes(x.symbol) && f.at >= x.from - 5000 && f.at <= x.to + 5000); if (t) hit = new Map([[t, 1]]); } if (!hit) { left += f.amount; continue; }
    const all = [...hit.values()].reduce((a, b) => a + b, 0); for (const [t, q] of hit) paid.set(t, (paid.get(t) || 0) + f.amount * q / all);
  }
  for (const t of trades) { const need = new Set(t.pairs.flatMap((p) => [Math.round(p.tb / 1000), Math.round(p.ts / 1000)])).size, all = (met.get(t)?.size || 0) >= need; t.fees = all ? round(paid.get(t)) : null; if (!all) left += paid.get(t) || 0; } return round(left);
}
