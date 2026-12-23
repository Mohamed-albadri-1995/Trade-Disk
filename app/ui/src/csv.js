// Trade-Disk — read a trades CSV. Handles quoted fields ("1,200"), $ and thousands
// separators, US dates (12/23/2026 → 2026-12-23) and the common column names.
export function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
// null when blank or not a number — never 0 by accident
export function num(v) {
  const s = String(v ?? '').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  return s === '' || !Number.isFinite(+s) ? null : +s;
}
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
