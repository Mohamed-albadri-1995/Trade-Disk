// Trade-Disk — the Data tab: the account's database, table by table, exactly as stored but
// readable. Pick a table and it opens as a grid: every column (JSON opened up), a frozen
// first column, and sorting and filtering from each column's own name. Read-only.
import React, { useState, useEffect, useRef } from 'react';
import { api } from './api.js';
import { StockDay } from './stockday.jsx';
import { nameOf, plain, isBars, HIDE, columnName, quiet, cell } from './datafmt.js';

function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

// ── one record in full: every field, nested parts as titled blocks ──
function ListTable({ items, inside }) {
  const [all, setAll] = useState(false);
  const cols = [...new Set(items.flatMap((x) => Object.keys(x)))].filter((k) => !HIDE.has(k));
  const seen = all ? items : items.slice(0, 8);
  return (
    <>
      <div className="dt-scroll"><table className="dt-mini"><thead><tr>{cols.map((c) => <th key={c}>{nameOf(c, inside)}</th>)}</tr></thead>
        <tbody>{seen.map((x, i) => <tr key={i}>{cols.map((c) => <td key={c}>{x[c] && typeof x[c] === 'object' ? JSON.stringify(x[c]) : plain(x[c], c, inside)}</td>)}</tr>)}</tbody></table></div>
      {items.length > 8 && <button className="ghost dt-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
    </>
  );
}
function Fields({ value, inside = '' }) {
  const entries = Object.entries(value).filter(([k]) => !HIDE.has(k));
  const isPart = (v) => v && typeof v === 'object' && !(Array.isArray(v) && v.every((x) => x == null || typeof x !== 'object'));
  const flat = entries.filter(([, v]) => !isPart(v)), parts = entries.filter(([, v]) => isPart(v));
  return (
    <>
      {flat.length > 0 && <dl className="dt-fields">{flat.map(([k, v]) => <div key={k}><dt>{nameOf(k, inside)}</dt><dd>{Array.isArray(v) ? (v.length ? v.map((x) => plain(x, k, inside)).join(', ') : '—') : plain(v, k, inside)}</dd></div>)}</dl>}
      {parts.map(([k, v]) => (
        <section key={k} className="dt-part"><h3>{nameOf(k, inside)}</h3>
          {Array.isArray(v) ? (v.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? <ListTable items={v} inside={isBars(v) ? 'bars' : k} /> : <Fields value={Object.fromEntries(v.map((x, i) => [i + 1, x]))} inside={k} />)
            : <Fields value={v} inside={k === 'card' ? 'card' : k} />}
        </section>))}
    </>
  );
}

function Record({ table, row, title, onBack }) {
  const [rec, setRec] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { let on = true; api.dataRecord(table, row._key).then((r) => { if (on) (r.error ? setErr(r.error) : setRec(r.record)); }).catch((e) => { if (on) setErr(String(e.message || e)); }); return () => { on = false; }; }, [table, row]);
  return (
    <div className="dt">
      <button className="ghost dt-back" onClick={onBack}>← Back to the list</button>
      <h1>{title}</h1>
      {err ? <div className="empty"><b>Could not open this record</b>{err}</div> : !rec ? <div className="empty"><b>Opening…</b></div> : <div className="card dt-record"><Fields value={rec} /></div>}
    </div>
  );
}

// ── the table itself: every column, sorted and filtered from its own header ──
const OPS = { text: [['has', 'contains'], ['is', 'is exactly'], ['full', 'is filled in'], ['empty', 'is empty']], num: [['min', 'at least'], ['max', 'at most'], ['full', 'is filled in'], ['empty', 'is empty']],
  time: [['min', 'from day'], ['max', 'up to day']], day: [['is', 'on day'], ['min', 'from day'], ['max', 'up to day']], bool: [['yes', 'is Yes'], ['no', 'is No']] };
const opName = (type, op) => (OPS[type] || OPS.text).find((o) => o[0] === op)?.[1] || op;
const remember = { get: (t) => { try { return JSON.parse(localStorage.getItem('td-cols-' + t)); } catch { return null; } }, set: (t, v) => { try { localStorage.setItem('td-cols-' + t, JSON.stringify(v)); } catch { /* private mode */ } } };

function ColumnMenu({ col, name, table, sort, onSort, onFilter, onHide, onClose, screeners }) {
  const ops = screeners ? [['is', 'is']] : OPS[col.type] || OPS.text;
  const [op, setOp] = useState(ops[0][0]); const [v, setV] = useState('');
  const needs = ['has', 'is', 'min', 'max'].includes(op), date = ['time', 'day'].includes(col.type);
  const words = col.type === 'num' ? ['Smallest first', 'Largest first'] : date ? ['Oldest first', 'Newest first'] : col.type === 'bool' ? ['No first', 'Yes first'] : ['A to Z', 'Z to A'];
  const apply = (e) => { e.preventDefault(); if (needs && !v) return; onFilter({ c: col.id, op, v, type: col.type, show: screeners?.find((s) => s.key === v)?.name }); };
  return (
    <form className="gr-menu" onSubmit={apply}>
      <header><div><b>{name}</b><code>{table}.{col.id.replace(/->/g, '.')}</code></div><button type="button" className="ghost" onClick={onClose} aria-label="Close">✕</button></header>
      <div className="gr-row">{[['asc', words[0]], ['desc', words[1]]].map(([d, w]) => <button key={d} type="button" className="ghost" aria-pressed={sort.c === col.id && sort.d === d} onClick={() => onSort(d)}>{w}</button>)}
        <button type="button" className="ghost" onClick={onHide}>Hide column</button></div>
      <div className="gr-row"><span>Show only rows where it</span>
        <select className="select" aria-label="Condition" value={op} onChange={(e) => setOp(e.target.value)}>{ops.map(([o, w]) => <option key={o} value={o}>{w}</option>)}</select>
        {needs && (screeners ? <select className="select" aria-label="Screener" value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose…</option>{screeners.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
          : <input className="input" aria-label="Value" type={date ? 'date' : 'text'} inputMode={col.type === 'num' ? 'decimal' : undefined} value={v} onChange={(e) => setV(e.target.value)} />)}
        <button className="primary" disabled={needs && !v}>Filter</button></div>
    </form>
  );
}

function Grid({ table, onToast }) {
  const [data, setData] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1); const [text, setText] = useState(''); const [q, setQ] = useState(''); const [filters, setFilters] = useState([]); const [sort, setSort] = useState({ c: '', d: 'desc' });
  const [menu, setMenu] = useState(null); const [picking, setPicking] = useState(false); const [shown, setShown] = useState(() => remember.get(table) || {}); const [open, setOpen] = useState(null);
  const box = useRef(null);
  const by = { ...(q ? { q } : {}), ...(filters.length ? { f: JSON.stringify(filters.map(({ c, op, v }) => ({ c, op, v }))) } : {}), ...(sort.c ? { sort: sort.c, dir: sort.d } : {}) }, key = JSON.stringify(by);
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    let on = true; setBusy(true); setErr(null);
    api.dataRows(table, { page, size: 50, ...by }).then((r) => { if (on) { if (r.error) setErr(r.error); else { setData(r); if (box.current) box.current.scrollTop = 0; } } }).catch((e) => { if (on) setErr(String(e.message || e)); }).finally(() => { if (on) setBusy(false); });
    return () => { on = false; };
  }, [table, page, key]); // eslint-disable-line
  const isOn = (id) => shown[id] ?? !quiet(id);
  const toggle = (id, v) => { const n = { ...shown, [id]: v }; setShown(n); remember.set(table, n); };
  const save = async (format) => {
    setSaving(true);
    try { const r = await api.dataExport(table, format, by); if (r.error) throw new Error(r.error); download(r.filename, r.content, r.mime); onToast?.(`Saved ${r.rows.toLocaleString('en-US')} rows${r.cut ? ' (the most one file can hold; filter by day for the rest)' : ''}.`); }
    catch (e) { onToast?.(String(e.message || e)); } finally { setSaving(false); }
  };
  if (open) return open.stock ? <StockDay query={open.query} onBack={() => setOpen(null)} /> : <Record table={table} row={open} title={open.title} onBack={() => setOpen(null)} />;
  if (!data) return err ? <div className="empty"><b>Could not load this table</b>{err}</div> : <div className="empty"><b>Loading…</b></div>;
  const cols = data.columns.filter((c) => isOn(c.id)), hidden = data.columns.length - cols.length, name = (id) => columnName(id, table), menuCol = data.columns.find((c) => c.id === menu);
  const openRow = (r, k) => setOpen(data.stock ? { stock: true, query: { ticker: k.ticker || '', day: k.day || '', screener: k.screener || '', at: k.taken_at || '' } } : { _key: k, title: cell(r[cols[0]?.id], cols[0]?.type) || data.label });
  const first = data.total ? (data.page - 1) * data.size + 1 : 0, last = Math.min(data.total, data.page * data.size), num = (x) => x.toLocaleString('en-US');
  return (
    <>
      <p className="subtitle gr-about">{data.about} <code>{table}</code></p>
      <div className="gr-bar">
        {data.find && <input className="input" type="search" placeholder={`Search ${columnName(data.find, table).toLowerCase()}`} aria-label={`Search ${columnName(data.find, table)}`} value={text} onChange={(e) => setText(e.target.value)} />}
        {data.screeners && <button className="ghost" onClick={() => { setMenu(data.screenerCol); setPicking(false); }}>Screener</button>}
        <button className="ghost" aria-expanded={picking} onClick={() => { setPicking(!picking); setMenu(null); }}>Columns{hidden ? ` (${hidden} hidden)` : ''}</button>
        <button className="ghost" disabled={saving} onClick={() => save('csv')}>CSV ↓</button><button className="ghost" disabled={saving} onClick={() => save('json')}>JSON ↓</button>
      </div>
      {(filters.length > 0 || sort.c) && <div className="gr-chips">
        {filters.map((f, i) => <button key={i} onClick={() => { setFilters(filters.filter((_, k) => k !== i)); setPage(1); }}>{name(f.c)} {opName(f.type, f.op)} {f.show || f.v} ✕</button>)}
        {sort.c && <button onClick={() => { setSort({ c: '', d: 'desc' }); setPage(1); }}>Sorted by {name(sort.c)} {sort.d === 'asc' ? '↑' : '↓'} ✕</button>}</div>}
      {menuCol && <ColumnMenu key={menuCol.id} col={menuCol} name={name(menuCol.id)} table={table} sort={sort} screeners={menuCol.id === data.screenerCol ? data.screeners : null} onClose={() => setMenu(null)}
        onSort={(d) => { setSort({ c: menuCol.id, d }); setPage(1); setMenu(null); }} onHide={() => { toggle(menuCol.id, false); setMenu(null); }} onFilter={(f) => { setFilters([...filters.filter((x) => !(x.c === f.c && x.op === f.op)), f]); setPage(1); setMenu(null); }} />}
      {picking && <div className="gr-menu"><header><b>Columns to show</b><button className="ghost" aria-label="Close" onClick={() => setPicking(false)}>✕</button></header>
        <div className="gr-pick">{data.columns.map((c) => <label key={c.id}><input type="checkbox" checked={isOn(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />{name(c.id)}</label>)}</div>
        <div className="gr-row"><button className="ghost" onClick={() => { const n = Object.fromEntries(data.columns.map((c) => [c.id, true])); setShown(n); remember.set(table, n); }}>Show every column</button><button className="ghost" onClick={() => { setShown({}); remember.set(table, {}); }}>Back to normal</button></div></div>}
      {err && <p className="err">⚠ {err}</p>}
      <div ref={box} className={`gr-box${busy ? ' dt-busy' : ''}`} tabIndex={0} role="region" aria-label={`${data.label} table`}>
        <table className="gr"><thead><tr>{cols.map((c) => (
          <th key={c.id} className={c.type === 'num' ? 'gr-n' : ''} aria-sort={sort.c === c.id ? (sort.d === 'asc' ? 'ascending' : 'descending') : undefined}>
            <button onClick={() => { setMenu(menu === c.id ? null : c.id); setPicking(false); }}>{name(c.id)}{sort.c === c.id ? (sort.d === 'asc' ? ' ↑' : ' ↓') : ''}<i aria-hidden="true">▾</i></button></th>))}</tr></thead>
          <tbody>{data.rows.map((r, i) => (
            <tr key={JSON.stringify(data.keys[i])}>{cols.map((c, j) => { const v = cell(r[c.id], c.type); return (
              <td key={c.id} className={[c.type === 'num' ? 'gr-n' : '', v.length > 34 ? 'gr-long' : ''].join(' ')}>{j === 0 ? <button className="dt-open" onClick={() => openRow(r, data.keys[i])}>{v || 'Open'}</button> : v}</td>); })}</tr>))}</tbody></table>
        {!data.rows.length && <div className="empty"><b>{filters.length || q ? 'No rows match' : 'This table is empty'}</b></div>}
      </div>
      <div className="dt-pager"><button className="ghost" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>← Previous</button>
        <span>Rows {num(first)} to {num(last)} of {num(data.total)}</span>
        <button className="ghost" disabled={last >= data.total || busy} onClick={() => setPage(page + 1)}>Next →</button></div>
      <p className="dt-count">Tap a column’s name to sort, filter or hide it. Tap the first column to open the whole row. Times are New York time.</p>
    </>
  );
}

export function DataView({ onToast, onBack }) {
  const [list, setList] = useState(null); const [err, setErr] = useState(null);
  const [sel, setSel] = useState(() => { try { return localStorage.getItem('td-table') || 'radar_register'; } catch { return 'radar_register'; } });
  useEffect(() => { api.dataTables().then((r) => (r.error ? setErr(r.error) : setList(r.tables || []))).catch((e) => setErr(String(e.message || e))); }, []);
  const go = (t) => { setSel(t); try { localStorage.setItem('td-table', t); } catch { /* private mode */ } };
  if (!list) return <section id="data" className="screen active"><div className="dt"><h1>Database</h1><div className="empty"><b>{err ? 'Could not load your tables' : 'Loading…'}</b>{err}</div></div></section>;
  const cur = list.some((t) => t.table === sel) ? sel : list[0].table, groups = [...new Set(list.map((t) => t.group))];
  return (
    <section id="data" className="screen active">
      <div className="dt gr-layout">
        <nav className="gr-side" aria-label="Tables">{groups.map((g) => <React.Fragment key={g}><h2>{g}</h2>{list.filter((t) => t.group === g).map((t) => (
          <button key={t.table} data-table={t.table} aria-current={t.table === cur} onClick={() => go(t.table)}>{t.label}<em>{t.count.toLocaleString('en-US')}</em></button>))}</React.Fragment>)}</nav>
        <div className="gr-main">
          <button className="ghost gr-back" onClick={onBack}>← Settings</button>
          <h1>Database</h1>
          <label className="gr-select">Table<select className="select" value={cur} onChange={(e) => go(e.target.value)}>{groups.map((g) => <optgroup key={g} label={g}>{list.filter((t) => t.group === g).map((t) => <option key={t.table} value={t.table}>{t.label} ({t.count.toLocaleString('en-US')})</option>)}</optgroup>)}</select></label>
          <Grid key={cur} table={cur} onToast={onToast} />
        </div>
      </div>
    </section>
  );
}
