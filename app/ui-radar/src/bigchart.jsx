// Trade-Disk — one find, large (design/05-qp/CHART.md §3.6): the candles of the History list to
// drag and zoom, or the daily chart, with indicators from the REAL qp library. Every indicator here is computed by the qp-compute service (the Python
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

// r: the stock (/register-day); v: its candles and what they say (findview.js: read); size: the minutes
// of a candle, or 'D' for the daily chart; by: whose prices they are; empty: why there are none
// until: the last market day of the chosen time. No view shows anything later: the find is the reference point, not today.
export function BigChart({ r, day, follow, until, v, size, by, empty }) {
  const daily = size === 'D', pick = useMemo(() => ({ ticker: r.ticker, day, firstSeenMin: r.firstSeenMin, firstSeen: r.firstSeen }), [r, day]);
  const [more, setMore] = useState({ bars: [], loading: true, msg: null });   // the daily candles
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

  const listed = useMemo(() => v.bars.map(([t, o, h, l, c, vol]) => ({ t, o, h, l, c, v: vol })), [v.bars]);
  const close = useMemo(() => listed.filter((b) => newYork(b.t).day === day).at(-1)?.c, [listed, day]);
  const bars = useMemo(() => (daily ? onScale(more.bars, day, close) : listed), [daily, listed, more.bars, day, close]);
  const loading = daily && more.loading;
  // the daily candles are fetched when they are chosen
  useEffect(() => {
    if (!daily) return undefined;
    let on = true; const put = (x) => on && setMore({ bars: [], loading: false, msg: null, ...x });
    put({ loading: true });
    api.bars(r.ticker).then((x) => put({ bars: (x.bars || []).filter((b) => newYork(b.t).day <= until), msg: x.error || null })).catch((e) => put({ msg: String(e.message || e) }));
    return () => { on = false; };
  }, [daily, r.ticker, until]);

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

  const many = !daily && follow > 0;                       // the candles of several days
  const at = daily ? registerFocus(bars, pick, 'D') : { index: Math.min(v.f, bars.length - 1) }, focus = at && at.index >= 0 && bars.length ? { index: at.index, label: `▼ ${foundLabel(v, day)}` } : null;
  const facts = !daily && !many ? candleFacts(bars, day) : null, early = !daily && v.here[0]?.day === day && v.here[0].min < 570;
  // the first price after it was found, as a line
  const base = !daily && v.base != null && v.b >= 0 ? [{ color: '--muted', dashed: true, series: bars.map((_, i) => (i >= v.b ? v.base : null)) }] : [];

  return (
    <div className="reg-chartwrap">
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
        : <p className="reg-facts"><b>{facts.date}</b>, {facts.from} to {facts.to} New York time. In market hours: open {money(facts.open)}, high {money(facts.high)}, low {money(facts.low)}, close {money(facts.close)}.{early && ' The shaded part is before the open.'}</p>)}
      {(many || daily) && bars.length > 0 && <p className="reg-facts">{daily ? 'Daily candles up to' : `${longDay(day)} to`} <b>{longDay(newYork(bars.at(-1).t).day)}</b>, nothing later.</p>}
      {bars.length ? <QpChart bars={bars} priceOverlays={[...base, ...priceOverlays]} oscOverlays={oscOverlays} height={430} intraday={!daily && !many} times={!daily} focus={focus} initialCount={daily ? 120 : size === 1 ? 180 : 0} />
        : <div className="reg-chart-empty muted">{loading ? 'Loading…' : daily ? more.msg || 'No prices.' : empty}</div>}
      <div className="muted small reg-foot">{bars.length > 0 && `Prices: ${daily ? 'Yahoo' : by === 'Radar' ? 'saved by Radar' : by}. Indicators: qp library (Python). Drag or swipe to move, scroll or pinch to zoom.`}</div>
    </div>
  );
}
