// Trade-Disk — Radar's futures side: the markets with the ready-made screeners, and one market looked at closely. Stocks and
// futures never share a list: the switch on top says which side is open, and this side has a colour of its own.
import React, { useEffect, useMemo, useState } from 'react';
import './futures.css';
import { api } from './api.js';
import QpChart from './qpchart.jsx';
import { longDay, shortDay } from './findview.js';
import { newYork } from '../../core/futuresDay.mjs';
import { averageLine, clockText, dollars, ladder, longer, meanLine, ofLastDay, percent, priceText, quickLine, sized, tagsOf, times, yourClock } from './futview.js';

export function KindBar({ kind, onKind }) {
  return <div className={`kindbar ${kind}`}><div className="kindswitch" role="group" aria-label="Stocks or futures">{[['stocks', 'Stocks'], ['futures', 'Futures']].map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(k)}>{label}</button>)}</div>
    <span>{kind === 'futures' ? 'Gold, oil, indexes, currencies and more. Dollars are for 1 contract.' : 'US companies.'}</span></div>;
}

// reads again every minute while the page is in front
function useLive(read, key) {
  const [s, set] = useState({ data: null, err: null });
  useEffect(() => {
    let on = true; set({ data: null, err: null });
    const go = () => read().then((data) => on && set({ data, err: null })).catch((e) => on && set((x) => ({ ...x, err: String(e.message || e) })));
    go(); const id = setInterval(() => { if (!document.hidden) go(); }, 60000); return () => { on = false; clearInterval(id); };
  }, [key]); // eslint-disable-line
  return s;
}
const Seg = ({ label, value, set, list }) => <div className="ftseg" role="group" aria-label={label}>{list.map(([k, text]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}>{text}</button>)}</div>;
const SIZES = [['micro', 'Micro'], ['standard', 'Standard']];
const tone = (x) => (x > 0 ? 'positive' : x < 0 ? 'negative' : '');
// when the market opens again, in New York's time
function Status({ d, late }) {
  if (d.open) return <p className="ftstatus"><i className="on" />Market open. Prices are {late} minutes late.</p>;
  const n = newYork(d.next), you = yourClock(d.next); return <p className="ftstatus"><i />Market closed, these are its last prices. Opens {longDay(n.day).slice(0, -5)}, {clockText(n.min)} New York time{you ? ` (${you} your time)` : ''}.</p>;
}

// Today's move against a normal day: the middle is yesterday's close, the two marks are one normal day down and up
function Move({ c }) {
  const m = Math.max(-2, Math.min(2, c.move || 0)), w = Math.abs(m) * 25;
  return <span className="ftmove" aria-hidden="true"><i className={m > 0 ? 'up' : 'down'} style={{ left: `${m > 0 ? 50 : 50 - w}%`, width: `${w}%` }} /><b style={{ left: '25%' }} /><b className="mid" style={{ left: '50%' }} /><b style={{ left: '75%' }} /></span>;
}

function Card({ c, size, onOpen }) {
  const k = sized(c, size);
  return (
    <button type="button" className="ftcard" onClick={() => onOpen(c.key)} aria-label={`Open ${c.name}`}>
      <span className="ftmark">{k.key}</span>
      <span className="ftname"><b>{c.name}</b><small>{c.contract ? `${k.key}${c.contract.letter} · ${c.contract.month}` : k.key}</small></span>
      <span className="ftprice"><b>{priceText(c.price, c)}</b><small className={tone(c.change)}>{priceText(c.change, c, true)} · {percent(c.pct)}</small></span>
      <Move c={c} />
      <span className="ftline"><span><b>{times(c.move)}</b> a normal day</span><span>1 {k.key}: <b className={tone(c.change)}>{dollars(c.change * k.point, true)}</b></span></span>
      <span className="fttags">{tagsOf(c).map(([kind, text]) => <em key={text} className={kind}>{text}</em>)}</span>
    </button>);
}

function Board({ size, setSize, onOpen }) {
  const { data: d, err } = useLive(api.futures, 'board'), [pick, setPick] = useState('all'), [group, setGroup] = useState('all');
  const list = useMemo(() => (d?.markets || []).filter((c) => (pick === 'all' || d.finds[pick]?.some((f) => f.key === c.key)) && (group === 'all' || c.group === group)).sort((a, b) => Math.abs(b.move || 0) - Math.abs(a.move || 0)), [d, pick, group]);
  const scr = d?.screeners.find((s) => s.key === pick);
  return (<>
    <div className="page-head ft"><div><div className="eyebrow">Futures</div><h1>Futures screener</h1><p>{d ? `${d.markets.length} markets, the biggest move first.` : 'The markets, the biggest move first.'}</p></div><Seg label="Contract size" value={size} set={setSize} list={SIZES} /></div>
    {err && <p className="err">{d ? 'The prices could not be read again. These are the last ones.' : 'The prices could not be read. It is tried again every minute.'}</p>}
    {!d ? !err && <p className="muted">Loading the markets…</p> : <>
      <Status d={d} late={d.late} />
      <div className="ftchips" role="group" aria-label="Screeners"><button type="button" aria-pressed={pick === 'all'} onClick={() => setPick('all')}>All <b>{d.markets.length}</b></button>{d.screeners.map((s) => <button key={s.key} type="button" aria-pressed={pick === s.key} onClick={() => setPick(s.key)}>{s.name} <b>{d.finds[s.key].length}</b></button>)}</div>
      <div className="ftbar"><p>{scr ? scr.about : 'The bar shows today’s move. Its two marks are one normal day down and one up.'}</p><select className="select" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Kind of market"><option value="all">All kinds</option>{Object.entries(d.groups).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></div>
      {list.length ? <div className="ftlist">{list.map((c) => <Card key={c.key} c={c} size={size} onOpen={onOpen} />)}</div> : <p className="ftnone">No market fits right now.</p>}
      <p className="muted small">A normal day is the average distance between the highest and the lowest price of a day, over the last 14 days.</p></>}
  </>);
}

const CANDLES = [[5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], ['D', 'Daily']], FIRST = { 5: 130, 30: 95, 60: 95, D: 125 };
function Chart({ d }) {
  const [tf, setTf] = useState(15), c = d.card, daily = tf === 'D', bars = useMemo(() => (daily ? d.daily.map(([t, o, h, l, x, v]) => ({ t, o, h, l, c: x, v })) : longer(d.bars, tf)), [d, tf]), say = (p) => priceText(p, c);
  const over = useMemo(() => (daily ? [{ name: '20-day line', color: '--cyan', series: quickLine(bars, 20) }, { name: '50-day line', color: '--yellow', series: meanLine(bars, 50) }, { name: '200-day line', color: '--purple', series: meanLine(bars, 200) }].filter((o) => o.series.some((x) => x != null)) : [{ name: 'Average price of the day (VWAP)', color: '--purple', series: averageLine(bars) }]), [bars, daily]);
  const lines = daily ? [] : [{ price: c.before.high, label: 'Day before: high', color: '--muted' }, { price: c.before.low, label: 'Day before: low', color: '--muted' }, { price: d.levels?.night?.high, label: 'Night: high', color: '--cyan' }, { price: d.levels?.night?.low, label: 'Night: low', color: '--cyan' }];
  return (
    <section className="panel ftbox"><div className="fthead"><h2>Chart</h2><Seg label="Candles" value={tf} set={setTf} list={CANDLES} /></div>
      {bars.length ? <QpChart key={tf} bars={bars} priceOverlays={over} lines={lines} say={say} open={[d.day[0] - 570, d.day[1] - 570]} times={!daily} height={340} initialCount={FIRST[tf] || ofLastDay(bars)} /> : <p className="ftnone">No candles right now.</p>}
      <p className="ftkey">{over.map((o) => <span key={o.name}><i style={{ background: `var(${o.color})` }} />{o.name}</span>)}{!daily && <span><u />Night, shaded</span>}</p></section>);
}

function Levels({ d, k }) {
  const c = d.card, rows = ladder(c, d.levels);
  return (
    <section className="panel ftbox"><div className="fthead"><h2>Price levels</h2><small>{d.levels ? longDay(d.levels.day) : ''}</small></div>
      <table className="ftladder"><thead><tr><th>Level</th><th>Price</th><th>Away</th><th>1 {k.key}</th></tr></thead><tbody>
        {rows.map((r) => (r.now ? <tr key="now" className="now"><td>Price now</td><td>{priceText(r.price, c)}</td><td /><td /></tr> : <tr key={r.price}><td>{r.name}</td><td>{priceText(r.price, c)}</td><td>{priceText(r.away, c, true)}</td><td>{dollars(r.away * k.point, true)}</td></tr>))}</tbody></table></section>);
}

function Hours({ d, k }) {
  const c = d.card, h = d.hours, top = Math.max(...h.map((x) => x.move)), best = [...h].sort((a, b) => b.move - a.move).slice(0, 3).map((x) => x.hour), [on, setOn] = useState(null), x = h.find((y) => y.hour === on) || h.find((y) => y.hour === best[0]);
  if (!h.length) return null; const from = (y) => `${clockText(y.hour * 60)} to ${clockText(y.hour * 60 + 60)}`, now = Math.floor(Date.now() / 1000), you = yourClock(now + (x.hour * 60 - newYork(now).min) * 60)?.slice(4);
  return (
    <section className="panel ftbox"><div className="fthead"><h2>When it moves</h2><small>New York time</small></div>
      <p className="ftsay"><b>{from(x)}</b>{you ? ` (from ${you} your time)` : ''}: {priceText(x.move, c)} points on average, <b>{dollars(x.move * k.point)}</b> for 1 {k.key}.</p>
      <div className="fthours" role="group" aria-label="Average move in each hour">{h.map((y) => <button key={y.hour} type="button" aria-pressed={x.hour === y.hour} className={best.includes(y.hour) ? 'best' : ''} onClick={() => setOn(y.hour)} onMouseEnter={() => setOn(y.hour)} aria-label={`${from(y)}: ${dollars(y.move * k.point)}`}><i style={{ height: `${(y.move / top) * 100}%` }} /><span>{y.hour % 3 === 0 ? y.hour : ''}</span></button>)}</div>
      <p className="muted small">The average distance between high and low of each hour, over the last two months. The three strongest hours are darker.</p></section>);
}

function Market({ symbol, size, setSize, onBack }) {
  const { data: d, err } = useLive(() => api.futuresMarket(symbol), symbol), back = <button type="button" className="ghost ftback" onClick={onBack}>← Futures screener</button>;
  if (!d) return <>{back}{err ? <p className="err">The prices could not be read. It is tried again every minute.</p> : <p className="muted">Loading…</p>}</>;
  const c = d.card, k = sized(c, size), n = c.contract, $ = (x) => dollars(x * k.point), trend = { up: 'Up', down: 'Down', mixed: 'Mixed' }[c.trend] || '—', above = Object.values(c.lines).filter((x) => x != null && c.price > x).length;
  return (<>
    {back}
    <section className="panel fthero"><div className="fttop"><span className="ftmark">{k.key}</span><div><h1>{c.name}</h1><p>{d.group}{n ? ` · ${k.key}${n.letter} · ${n.month}` : ''}</p></div></div>
      <div className="ftbig"><strong>{priceText(c.price, c)}</strong><span className={tone(c.change)}>{priceText(c.change, c, true)} · {percent(c.pct)}</span></div>
      <div className="ftone"><span>1 {k.key}: <b className={tone(c.change)}>{dollars(c.change * k.point, true)}</b> {d.open ? 'today' : 'that day'}</span>{c.micro && <Seg label="Contract size" value={size} set={setSize} list={SIZES} />}</div>
      <Status d={d} late={10} /></section>
    <div className="fttiles">
      <div className="panel"><small>A normal day</small><b>{$(c.normal)}</b><span>{priceText(c.normal, c)} points, high to low</span></div>
      <div className="panel"><small>{d.open ? 'So far today' : 'That day'}</small><b>{times(c.used)}</b><span>a normal day: {priceText(c.high - c.low, c)} points, {$(c.high - c.low)}</span></div>
      <div className="panel"><small>Volume</small><b>{times(c.busy)}</b><span>its usual volume</span></div>
      <div className="panel"><small>Trend</small><b className={c.trend === 'up' ? 'positive' : c.trend === 'down' ? 'negative' : ''}>{trend}</b><span>above {above} of 3 lines (20, 50, 200 days)</span></div></div>
    <div className="ftgrid"><div><Chart d={d} /><Hours d={d} k={k} /></div><div><Levels d={d} k={k} />
      <section className="panel ftbox"><div className="fthead"><h2>The contract</h2></div><dl className="ftfacts">
        <div><dt>1 point</dt><dd>{dollars(k.point)}</dd></div><div><dt>Smallest step (tick)</dt><dd>{priceText(c.tick, c)} = {dollars(c.tick * k.point)}</dd></div>
        {n && <div><dt>Traded now</dt><dd>{k.key}{n.letter}, {n.month}</dd></div>}{n && <div><dt>Its last day</dt><dd>{longDay(n.last)}</dd></div>}{n?.moved && <div><dt>Most trading moved to</dt><dd>{n.moved.month}</dd></div>}
        <div><dt>Busy hours</dt><dd>{clockText(d.day[0])} to {clockText(d.day[1])}</dd></div>
        <div><dt>{c.micro ? 'Standard and micro' : 'Micro contract'}</dt><dd>{c.micro ? `1 ${c.key} = ${Math.round(c.point / c.micro.point)} ${c.micro.key}` : 'None on this list'}</dd></div></dl></section></div></div>
    <p className="muted small">Prices: TradingView, 10 minutes late. Candles: Yahoo, {n ? `contract ${d.source.split('.')[0]}` : d.source}{d.last ? `, until ${shortDay(newYork(d.last).day)}, ${clockText(newYork(d.last).min + 5)}` : ''} New York time.</p>
  </>);
}

const SIZE = 'radar-futures-size';
export function Futures({ start = null }) {
  const [open, setOpen] = useState(start), [size, set] = useState(() => localStorage.getItem(SIZE) || 'micro'), setSize = (s) => { localStorage.setItem(SIZE, s); set(s); }, go = (s) => { setOpen(s); window.scrollTo(0, 0); };
  return open ? <Market key={open} symbol={open} size={size} setSize={setSize} onBack={() => go(null)} /> : <Board size={size} setSize={setSize} onOpen={go} />;
}
