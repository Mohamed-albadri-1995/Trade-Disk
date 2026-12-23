// Trade-Disk — the full page for one stock on one day (sections from core/stockDay.mjs).
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { show, toneOf } from './datafmt.js';
import QpChart from './qpchart.jsx';
import { registerFocus } from './chartview.js';

function Table({ t }) {
  const [all, setAll] = useState(false);
  const rows = all ? t.rows : t.rows.slice(0, 8);
  return (
    <>
      {t.name && <h3>{t.name}</h3>}
      <div className="dt-scroll"><table className="dt-mini"><thead><tr>{t.cols.map(([k, l], i) => <th key={k + i}>{l}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{t.cols.map(([k, , kind], j) => <td key={k + j} className={toneOf(r[k], kind)}>{show(r[k], kind)}</td>)}</tr>)}</tbody></table></div>
      {t.rows.length > 8 && <button className="ghost dt-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${t.rows.length}`}</button>}
    </>
  );
}

export function StockDay({ query, onBack }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { let on = true; api.dataStock(query).then((r) => { if (on) (r.error ? setErr(r.error) : setD(r)); }).catch((e) => { if (on) setErr(String(e.message || e)); }); return () => { on = false; }; }, [query]);
  const back = <button className="ghost dt-back" onClick={onBack}>← Back to the list</button>;
  if (err) return <div className="dt">{back}<div className="empty"><b>Could not open this stock</b>{err}</div></div>;
  if (!d) return <div className="dt">{back}<div className="empty"><b>Opening…</b></div></div>;
  const c = d.card || {}, bars = d.result?.bars || [];
  return (
    <div className="dt">
      {back}
      <h1>{d.ticker}</h1>
      <p className="subtitle">{[d.name, show(d.day, 'day')].filter(Boolean).join(' · ')}</p>
      {c.p != null && <div className="sd-top"><strong>{show(c.p, 'money')}</strong><b className={toneOf(c.c, 'pct')}>{show(c.c, 'pct')}</b><span>{d.cardAt ? `at ${show(d.cardAt, 'time')}` : ''}</span></div>}
      {d.sections.map((s) => (
        <section key={s.title} className="card sd-part">
          <h2>{s.title}</h2>
          {s.about && <p>{s.about}</p>}
          {s.rows.length > 0 && <dl className="dt-fields">{s.rows.map(([n, v, kind]) => <div key={n}><dt>{n}</dt><dd className={toneOf(v, kind)}>{show(v, kind)}</dd></div>)}</dl>}
          {s.chart && <><h3>Price every 5 minutes</h3><QpChart bars={bars} height={300} intraday focus={registerFocus(bars, { day: d.day, firstSeenMin: d.firstSeenMin, firstSeen: d.firstSeen }, '5')} /></>}
          {s.table && <Table t={s.table} />}
          {s.news && s.news.map((n, i) => <p key={i} className="sd-news"><a href={/^https:\/\//.test(n.url || '') ? n.url : undefined} target="_blank" rel="noreferrer">{n.title}</a> <span>{n.source}</span></p>)}
        </section>))}
      {d.missing.length > 0 && <p className="dt-count">Not available from the free data sources: {d.missing.join(', ')}.</p>}
    </div>
  );
}
