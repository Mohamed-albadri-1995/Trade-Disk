// Small shared pieces of the Lab pages.
import React, { useState, useEffect, useCallback } from 'react';
import { cls, pct, signed } from './lib.js';
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) : '');
export const plural = (n, w) => `${Number(n || 0).toLocaleString('en-US')} ${w}${+n === 1 ? '' : 's'}`;
export function useLoad(fn, deps = []) {
  const [s, set] = useState({ data: null, err: null, busy: true });
  const load = useCallback(() => { let on = true; set((x) => ({ ...x, busy: true, err: null })); fn().then((data) => on && set({ data, err: null, busy: false })).catch((e) => on && set((x) => ({ ...x, err: String(e.message || e), busy: false }))); return () => { on = false; }; }, deps); // eslint-disable-line
  useEffect(load, [load]); return { ...s, load, set: (data) => set({ data, err: null, busy: false }) };
}
export const State = ({ s, what = 'this' }) => (s.err ? <div className="err card">{s.err} <button className="linkbtn" onClick={s.load}>Try again</button></div> : s.busy && !s.data ? <p className="muted">Loading {what}…</p> : null);
export const Tile = ({ label, value, tone, hint }) => <div className="tile"><small>{label}</small><b className={tone > 0 ? 'pos' : tone < 0 ? 'neg' : ''}>{value}</b>{hint && <em>{hint}</em>}</div>;
export const Verdict = ({ v }) => (v ? <span className={cls('verdict', v.tone || 'wait')}>{v.label}</span> : null);
export const Head = ({ title, children, back }) => <div className="phead">{back && <a className="back" href={back[0]}>‹ {back[1]}</a>}<h1>{title}</h1><div className="phead-act">{children}</div></div>;
export const RunLine = ({ s }) => (!s ? null : <span className="muted small">{plural(s.trades, 'trade')}{s.trades ? <> · <span className={s.avg > 0 ? 'pos' : s.avg < 0 ? 'neg' : ''}>{pct(s.avg, 2)}</span> each{s.avgR != null ? ` · ${signed(s.avgR, 2)} R` : ''}</> : ''}</span>);
// points: [{ x: text, y: number }]
export function Line({ points, unit = '%', base = 0, label }) {
  if (points.length < 2) return <p className="muted small">Too few trades to draw a line.</p>;
  const W = 600, H = 170, ys = points.map((p) => p.y), lo = Math.min(base, ...ys), hi = Math.max(base, ...ys), r = hi - lo || 1, y = (v) => 10 + (H - 20) * (1 - (v - lo) / r), x = (i) => (i / (points.length - 1)) * W, end = points.at(-1).y, f = (v) => (unit === '$' ? `${Math.round(v) < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}` : `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}${unit}`);
  return <figure className="line"><div className="line-y"><span style={{ top: 0 }}>{f(hi)}</span>{lo < base && hi > base && <span style={{ top: `${100 * y(base) / H}%` }}>{f(base)}</span>}<span style={{ top: '100%' }}>{f(lo)}</span></div>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ends at ${f(end)}`}><line x1="0" x2={W} y1={y(base)} y2={y(base)} className="zero" /><polyline points={points.map((p, i) => `${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')} className={end >= base ? 'up' : 'dn'} /></svg>
    <figcaption><span>{points[0].x}</span><span>{points.at(-1).x}</span></figcaption></figure>;
}
