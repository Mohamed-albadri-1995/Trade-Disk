// Trade-Disk — TradeLab price chart. Our own qp chart: candles, the engine's own indicator
// values and entry/exit markers. Prices, moving averages and levels share the price scale; RSI has
// its own pane; anything else (volume averages, ranges) would squash the candles and is left out.
import React from 'react';
import QpChart from './qpchart.jsx';
import { OVERLAY_COLORS } from './lib.js';
import { nameOf } from '../../ui-shared/say.js';

export default function CandleChart({ bars = [], overlays = {}, trades = [], levels = [], height = 420, intraday = false, focus = null, initialCount = 0, open, say }) {
  const last = bars.map((b) => b.c).filter((x) => x > 0), lo = Math.min(...last) / 3, hi = Math.max(...last) * 3, price = [], osc = [], skipped = [], legend = [];
  Object.entries(overlays).forEach(([k, s], i) => {
    const color = OVERLAY_COLORS[i % OVERLAY_COLORS.length], name = k.split(/[_{]/)[0], label = k === 'sl' ? 'Stop line' : nameOf(k.replace(/_\{.*$/, '').split('.')[0]) + (Object.values(JSON.parse(/\{.*\}$/.exec(k)?.[0] || '{}')).length ? ' ' + Object.values(JSON.parse(/\{.*\}$/.exec(k)[0])).join(',') : ''), v = (s || []).filter((x) => x != null);
    if (name === 'rsi') osc.push({ color, series: s }); else if (v.length && v.every((x) => x > lo && x < hi)) price.push({ color, series: s }); else { skipped.push(label); return; }
    legend.push([label, color]);
  });
  for (const l of levels) if (l.price != null) { price.push({ color: l.color, dashed: true, series: bars.map((b) => (b.t >= l.from && b.t <= l.to ? l.price : null)) }); legend.push([l.label, l.color]); }
  const markers = [];
  for (const t of trades || []) {
    if (t.entry_ts) markers.push({ t: t.entry_ts, dir: t.side === 'short' ? 'down' : 'up', color: '--blue' });
    if (t.exit_ts) markers.push({ t: t.exit_ts, dir: t.side === 'short' ? 'up' : 'down', color: t.ret > 0 ? '--green' : '--red' });
  }
  return <><QpChart bars={bars} priceOverlays={price} oscOverlays={osc} markers={markers} height={height} intraday={intraday} focus={focus} initialCount={initialCount} {...(open ? { open } : {})} {...(say ? { say } : {})} />
    {(legend.length > 0 || skipped.length > 0) && <div className="legend">{legend.map(([l, c], i) => <span key={i}><i style={{ background: c.startsWith('--') ? `var(${c})` : c }} />{l}</span>)}{skipped.length > 0 && <span className="muted">Not drawn (different scale): {skipped.join(', ')}</span>}</div>}</>;
}
