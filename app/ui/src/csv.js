// Trade-Disk — read a trades CSV. Handles quoted fields ("1,200"), $ and thousands
// separators, US dates (12/23/2026 → 2026-12-23) and the common column names.
import { csvRows, num } from '../../core/csv.mjs';
export { csvRows, num };
export function isoDate(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}
export function parseCsvTrades(text) {
  const rows = csvRows(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const col = { symbol: idx('symbol', 'ticker'), side: idx('side', 'direction'), qty: idx('qty', 'quantity', 'shares'), entry: idx('entry', 'entry price', 'avg entry'),
    exit: idx('exit', 'exit price', 'avg exit'), date: idx('date', 'open date', 'entry date'), fees: idx('fees', 'commission'), stop: idx('stop', 'stop loss'), target: idx('target'), setup: idx('setup'), type: idx('assettype', 'asset type') };
  const at = (c, k) => (col[k] >= 0 ? (c[col[k]] || '').trim() : '');
  return rows.slice(1).filter((c) => at(c, 'symbol')).map((c) => ({
    symbol: at(c, 'symbol'), side: /^s/i.test(at(c, 'side')) ? 'Short' : 'Long', assetType: at(c, 'type') || 'stock',
    qty: Math.abs(num(at(c, 'qty')) ?? 0), entry: num(at(c, 'entry')) ?? 0, exit: num(at(c, 'exit')), fees: num(at(c, 'fees')), stop: num(at(c, 'stop')), target: num(at(c, 'target')),
    date: isoDate(at(c, 'date')) || new Date().toISOString().slice(0, 10), setup: at(c, 'setup') || null, adherence: 'Unknown', account: 'Manual / CSV',
  }));
}
