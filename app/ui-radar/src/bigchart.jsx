// Trade-Disk — one find, large (design/05-qp/CHART.md §3.6): the candles of the History list to
// drag and zoom, that day minute by minute, or the daily chart, with indicators from the REAL
// qp library. Every indicator here is computed by the qp-compute service (the Python
// qp/primitives, pinned) through our /api/lab/compute proxy — the SAME code the live algo
// imports, so the chart can never disagree with a backtest or a trade. The picker offers the
// full catalog (all primitives).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import QpChart from './qpchart.jsx';
import { registerFocus, candleFacts } from './chartview.js';
import { foundLabel, longDay, money, newYork, onScale } from './findview.js';

const COLORS = ['--cyan', '--yellow', '--purple', '--orange', '--green', '--blue'];
// indicators that draw ON the price scale; everything else drops into the oscillator pane.
const PRICE_GROUPS = new Set(['ma', 'vwap', 'levels', 'pivots', 'structure', 'extremes']);
const isPriceKey = (meta) => !!meta && (PRICE_GROUPS.has(meta.group) || meta.key === 'volatility.bb' || meta.key === 'volatility.bb_ema');

// r: the stock (/register-day); chart: its candles in the list; v: what they say (findview.js)
// until: the last market day of the chosen time. No view shows anything later: the find is the reference point, not today.
export function BigChart({ r, day, follow, until, chart, v, every }) {
  const pick = useMemo(() => ({ ticker: r.ticker, day, firstSeenMin: r.firstSeenMin, firstSeen: r.firstSeen }), [r, day]);
  const [tf, setTf] = useState('list');                   // 'list' = the same candles as in the list
  const [more, setMore] = useState({ bars: [], loading: false, msg: null });
  const [cat, setCat] = useState([]);                     // the qp primitive catalog
  const [inds, setInds] = useState([{ id: 1, key: 'vwap.session', params: {}, color: '--cyan' }, { id: 2, key: 'ma.ema', params: { length: 9 }, color: '--yellow' }, { id: 3, key: 'ma.ema', params: { length: 20 }, color: '--purple' }]);
  const [series, setSeries] = useState([]);               // computed series from qp-compute
  const [addKey, setAddKey] = useState('ma.ema'); const [addParams, setAddParams] = useState({ length: 20 });
  const nextId = useRef(4);

  const metaByKey = useMemo(() => Object.fromEntries(cat.map((p) => [p.key, p])), [cat]);
  const groups = useMemo(() => { const g = {}; for (const p of cat) (g[p.group] ||= []).push(p); return g; }, [cat]);
  const addMeta = metaByKey[addKey];

  useEffect(() => {
    api.primitives().then((x) => setCat((x.primitives || []).filter((p) => !p.compute_tf))).catch(() => {});  // fixed-tf primitives need special bars; hide for now
  }, []);
  useEffect(() => { setTf('list'); }, [follow]);

  const listed = useMemo(() => (chart?.bars || []).map(([t, o, h, l, c, vol]) => ({ t, o, h, l, c, v: vol })), [chart]);
  const close = useMemo(() => listed.filter((b) => newYork(b.t).day === day).at(-1)?.c, [listed, day]);
  const bars = useMemo(() => (tf === 'list' ? listed : onScale(more.bars, day, close)), [tf, listed, more.bars, day, close]);
  const loading = tf === 'list' ? !chart : more.loading, msg = tf === 'list' ? null : more.msg;
  // the other candles are fetched when they are chosen
  useEffect(() => {
    if (tf === 'list') return undefined;
    let on = true; const put = (x) => on && setMore({ bars: [], loading: false, msg: null, ...x });
    put({ loading: true });
    (tf === 'D' ? api.bars(r.ticker) : api.intradayBars(r.ticker, day, tf))
      .then((x) => put({ bars: (x.bars || []).filter((b) => tf !== 'D' || newYork(b.t).day <= until), msg: x.error || (x.rateLimited ? 'Polygon free limit (≈5/min) hit — wait a moment, then pick the candles again.' : (x.bars || []).length ? null : 'No candles for this day.') }))
      .catch((e) => put({ msg: String(e.message || e) }));
    return () => { on = false; };
  }, [tf, r.ticker, day, until]);

  // compute every indicator through the REAL qp library (qp-compute) on the loaded bars
  useEffect(() => {
    if (!bars.length || !inds.length) { setSeries([]); return; }
    let on = true;
    api.compute(bars, inds.map((i) => ({ id: String(i.id), key: i.key, params: i.params || {}, source: 'close' })))
      .then((r) => { if (on) setSeries(r.series || []); })
      .catch(() => { if (on) setSeries([]); });
    return () => { on = false; };
  }, [bars, inds]);

  function onAddKey(k) { setAddKey(k); const m = metaByKey[k]; setAddParams(Object.fromEntries((m?.params || []).map((p) => [p.name, p.default]))); }
  function addInd() { setInds((x) => [...x, { id: nextId.current++, key: addKey, params: { ...addParams }, color: COLORS[x.length % COLORS.length] }]); }
  const delInd = (id) => setInds((x) => x.filter((i) => i.id !== id));
  const label = (i) => { const m = metaByKey[i.key]; const nm = m?.name || i.key; const ps = Object.values(i.params || {}).filter((v) => v != null); return nm + (ps.length ? ' ' + ps.join('·') : ''); };

  const { priceOverlays, oscOverlays } = useMemo(() => {
    const byId = Object.fromEntries(inds.map((i) => [String(i.id), i]));
    const price = [], osc = [];
    for (const sr of series) {
      const ind = byId[String(sr.id)]; if (!ind || sr.error) continue;
      const dest = isPriceKey(metaByKey[sr.key] || metaByKey[ind.key]) ? price : osc;
      if (sr.lines) { for (const [nm, vals] of Object.entries(sr.lines)) dest.push({ color: ind.color, dashed: !/mid/i.test(nm), series: vals }); }
      else if (sr.values) dest.push({ color: ind.color, series: sr.values });
    }
    return { priceOverlays: price, oscOverlays: osc };
  }, [series, inds, metaByKey]);

  const many = tf === 'list' && follow > 0;                // the candles of several days
  const at = tf === 'list' ? { index: v.f } : registerFocus(bars, pick, tf), focus = at && at.index >= 0 && bars.length ? { index: at.index, label: `▼ ${foundLabel(v, day)}` } : null;
  const facts = tf !== 'D' && !many && !loading ? candleFacts(bars, day) : null;
  // the first price after it was found, as a line
  const base = tf === 'list' && v.base != null && v.b >= 0 ? [{ color: '--muted', dashed: true, series: bars.map((_, i) => (i >= v.b ? v.base : null)) }] : [];

  return (
    <div className="reg-chartwrap">
      <div className="ranges" role="group" aria-label="Candles">{[['list', every || '5 minutes'], ['1', '1 minute'], ['15', '15 minutes'], ['D', 'Daily']].filter(([id]) => id !== '15' || !follow).map(([id, l]) => <button key={id} className={'range' + (tf === id ? ' on' : '')} aria-pressed={tf === id} data-tf={id} onClick={() => setTf(id)}>{l}</button>)}</div>
      <div className="reg-indbar">
        {inds.map((i) => <span key={i.id} className="reg-chip" style={{ borderColor: `var(${i.color})` }}><i style={{ background: `var(${i.color})` }} />{label(i)}<button onClick={() => delInd(i.id)} aria-label={`Remove ${label(i)}`}>✕</button></span>)}
        <span className="reg-add">
          <select value={addKey} onChange={(e) => onAddKey(e.target.value)} title="qp library primitive">
            {Object.entries(groups).map(([g, ps]) => <optgroup key={g} label={g}>{ps.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</optgroup>)}
          </select>
          {(addMeta?.params || []).map((p) => (
            <input key={p.name} type="number" title={p.name} value={addParams[p.name] ?? p.default ?? ''} step={p.kind === 'float' ? 'any' : 1} min={p.min ?? undefined}
              onChange={(e) => setAddParams((x) => ({ ...x, [p.name]: p.kind === 'float' ? parseFloat(e.target.value) : parseInt(e.target.value, 10) }))} />
          ))}
          <button onClick={addInd} disabled={!addKey}>+ Add</button>
        </span>
      </div>
      {facts && (facts.wrongDay
        ? <p className="err reg-facts">⚠ These candles are from {facts.date}, not {day}. Do not use them.</p>
        : <p className="reg-facts"><b>{facts.date}</b>, {facts.from} to {facts.to} New York time. In market hours: open {money(facts.open)}, high {money(facts.high)}, low {money(facts.low)}, close {money(facts.close)}.{tf === 'list' ? '' : ' Shaded parts are before the open and after the close.'}</p>)}
      {(many || tf === 'D') && bars.length > 0 && <p className="reg-facts">{tf === 'D' ? 'Daily candles up to' : `${longDay(day)} to`} <b>{longDay(newYork(bars.at(-1).t).day)}</b>, nothing later.</p>}
      {bars.length ? <QpChart bars={bars} priceOverlays={[...base, ...priceOverlays]} oscOverlays={oscOverlays} height={430} intraday={tf !== 'D' && !many} times={tf !== 'D'} focus={focus} initialCount={tf === 'D' ? 120 : tf === '1' ? 180 : 0} />
        : <div className="reg-chart-empty muted">{loading ? 'Loading…' : (msg || 'No prices.')}</div>}
      <div className="muted small reg-foot">{bars.length > 0 && `Prices: ${tf === '1' || tf === '15' ? 'Polygon' : tf === 'list' && !follow ? 'saved by Radar' : 'Yahoo'}. Indicators: qp library (Python). Drag or swipe to move, scroll or pinch to zoom.`}</div>
    </div>
  );
}
