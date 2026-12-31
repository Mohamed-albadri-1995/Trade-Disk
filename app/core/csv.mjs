// Trade-Disk — the rows of a CSV file: quoted fields ("1,200"), and files saved again by a spreadsheet with ; or tabs.
export function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, ''), first = s.slice(0, (s.search(/[\r\n]/) + 1 || s.length + 1) - 1), count = (c) => first.split(c).length, sep = [',', ';', '\t'].reduce((a, c) => (count(c) > count(a) ? c : a));
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
// null when blank or not a number — never 0 by accident. $(41.00) and ($41.00) are minus 41.
export function num(v) {
  const s = String(v ?? '').replace(/[$,\s]/g, '').replace(/−/g, '-').replace(/^\((.*)\)$/, '-$1');
  return s === '' || !Number.isFinite(+s) ? null : +s;
}
