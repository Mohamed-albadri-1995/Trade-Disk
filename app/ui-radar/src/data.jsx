// Trade-Disk — the Data tab: everything the tool has saved for this account, in plain
// words. A list of records → its lines (cards on a phone, a table on a wide screen) →
// one line in full. Read-only.
import React, { useState, useEffect } from 'react';
import { api } from './api.js';
import { StockDay } from './stockday.jsx';
import { show, toneOf, nameOf, plain, isBars, HIDE } from './datafmt.js';

function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
const lines = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'line' : 'lines'}`;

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

// ── the lines of one kind of record ──
function Lines({ table, onBack, onToast }) {
  const [data, setData] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1); const [text, setText] = useState(''); const [q, setQ] = useState(''); const [day, setDay] = useState(''); const [scr, setScr] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    let on = true; setBusy(true); setErr(null);
    api.dataRows(table, { page, size: 50, q, day, screener: scr }).then((r) => { if (on) (r.error ? setErr(r.error) : setData(r)); }).catch((e) => { if (on) setErr(String(e.message || e)); }).finally(() => { if (on) setBusy(false); });
    return () => { on = false; };
  }, [table, page, q, day, scr]);
  const save = async (format) => {
    setSaving(true);
    try { const r = await api.dataExport(table, format, { q, day, screener: scr }); if (r.error) throw new Error(r.error); download(r.filename, r.content, r.mime); onToast?.(`Saved ${lines(r.rows)}${r.cut ? ' (the most one file can hold; pick a day for the rest)' : ''}.`); }
    catch (e) { onToast?.(String(e.message || e)); } finally { setSaving(false); }
  };
  const goBack = () => setOpen(null);
  if (open && data.stock) return <StockDay query={open._q} onBack={goBack} />;
  if (open) return <Record table={table} row={open} title={show(open[data.columns[0].key], data.columns[0].kind)} onBack={goBack} />;
  const openRow = (r) => { const k = r._key; setOpen({ ...r, _q: { ticker: k.ticker || '', day: k.day || '', screener: k.screener || '', at: k.taken_at || '' } }); window.scrollTo(0, 0); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1, filtered = q || day || scr;
  return (
    <div className="dt">
      <button className="ghost dt-back" onClick={onBack}>← All data</button>
      <h1>{data?.label || 'Loading…'}</h1>
      {data && <p className="subtitle">{data.about}</p>}
      {data && (
        <div className="dt-tools">
          {data.canFind && <label>Find<input className="input" type="search" placeholder={`Find by ${data.findIn.toLowerCase()}`} value={text} onChange={(e) => setText(e.target.value)} /></label>}
          {data.screeners && <label>Screener<select className="select" value={scr} onChange={(e) => { setScr(e.target.value); setPage(1); }}><option value="">All screeners</option>{data.screeners.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>}
          {data.hasDay && <label>Only this day<input className="input" type="date" value={day} onChange={(e) => { setDay(e.target.value); setPage(1); }} /></label>}
          {filtered && <button className="ghost" onClick={() => { setText(''); setQ(''); setDay(''); setScr(''); setPage(1); }}>Clear</button>}
        </div>)}
      {err ? <div className="empty"><b>Could not load this</b>{err}</div> : !data ? <div className="empty"><b>Loading…</b></div>
        : !data.rows.length ? <div className="empty"><b>{filtered ? 'Nothing matches' : 'Nothing here yet'}</b>{filtered ? 'Try another name or day.' : ''}</div> : (
          <div className={busy ? 'dt-busy' : ''}>
            <p className="dt-count">{lines(data.total)}. Tap one to see everything in it.</p>
            <table className="dt-lines">
              <thead><tr>{data.columns.map((c) => <th key={c.key} className={['money', 'signed', 'pct', 'times', 'num'].includes(c.kind) ? 'dt-num' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>{data.rows.map((r) => (
                <tr key={JSON.stringify(r._key)} onClick={() => openRow(r)}>
                  {data.columns.map((c, i) => (
                    <td key={c.key} data-label={c.label} className={[['money', 'signed', 'pct', 'times', 'num'].includes(c.kind) ? 'dt-num' : '', toneOf(r[c.key], c.kind)].join(' ')}>
                      {i === 0 ? <button className="dt-open" onClick={(e) => { e.stopPropagation(); openRow(r); }}>{show(r[c.key], c.kind)}</button> : <span>{show(r[c.key], c.kind)}</span>}
                    </td>))}
                </tr>))}</tbody>
            </table>
            <div className="dt-pager">
              <button className="ghost" disabled={page <= 1 || busy} onClick={() => { setPage(page - 1); window.scrollTo(0, 0); }}>← Newer</button>
              <span>Page {data.page.toLocaleString('en-US')} of {pages.toLocaleString('en-US')}</span>
              <button className="ghost" disabled={page >= pages || busy} onClick={() => { setPage(page + 1); window.scrollTo(0, 0); }}>Older →</button>
            </div>
            <div className="dt-save"><span>Save {filtered ? 'these lines' : 'to your phone or computer'}:</span>
              <button className="ghost" disabled={saving} onClick={() => save('csv')}>Spreadsheet (CSV)</button>
              <button className="ghost" disabled={saving} onClick={() => save('json')}>Everything (JSON)</button></div>
          </div>)}
    </div>
  );
}

export function DataView({ onToast }) {
  const [list, setList] = useState(null); const [err, setErr] = useState(null); const [sel, setSel] = useState(null);
  useEffect(() => { api.dataTables().then((r) => (r.error ? setErr(r.error) : setList(r.tables || []))).catch((e) => setErr(String(e.message || e))); }, []);
  const go = (t) => { setSel(t); window.scrollTo(0, 0); };
  if (sel) return <section id="data" className="screen active"><Lines key={sel} table={sel} onBack={() => go(null)} onToast={onToast} /></section>;
  const groups = [...new Set((list || []).map((t) => t.group))];
  return (
    <section id="data" className="screen active">
      <div className="dt">
        <h1>Your data</h1>
        <p className="subtitle">Everything the tool has saved for you. Pick one to look inside.</p>
        {err ? <div className="empty"><b>Could not load your data</b>{err}</div> : !list ? <div className="empty"><b>Loading…</b></div>
          : groups.map((g) => (
            <section key={g} className="dt-group"><h2>{g}</h2>
              <div className="dt-cards">{list.filter((t) => t.group === g).map((t) => (
                <button key={t.table} data-table={t.table} disabled={!t.count} onClick={() => go(t.table)}><span><b>{t.label}</b><em>{t.count ? lines(t.count) : 'Empty'}</em></span><small>{t.about}</small></button>))}</div>
            </section>))}
      </div>
    </section>
  );
}
