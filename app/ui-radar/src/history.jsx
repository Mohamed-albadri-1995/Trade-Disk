// Trade-Disk — History: open a screener, pick a day, and see every stock it found with its
// chart from the moment it appeared, until the end of that day or some market days later.
// Whether a screener is any good is the Evaluation's question; here you look for yourself.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { BigChart } from './bigchart.jsx';
import { EVERY, FOLLOW, clock, foundLabel, foundText, longDay, money, pct, read, shapes, sorted } from './findview.js';

const tone = (v) => (v > 0 ? 'positive' : v < 0 ? 'negative' : '');
const last = { screen: '', follow: 0, order: 'time' };           // what was looked at, while the app is open
const TALL = 168, MORE = 30;

function Small({ v, chart, w, name, day }) {
  const s = useMemo(() => shapes(chart.bars, v, w, TALL), [chart, v, w]), end = chart.bars.at(-1)[4];
  const candles = (p, faint) => <g opacity={faint ? 0.35 : 1}>{[['up', 'var(--green)'], ['down', 'var(--red)']].map(([k, c]) => <g key={k}><path d={p[k][0]} stroke={c} fill="none" /><path d={p[k][1]} fill={c} /></g>)}</g>;
  const at = v.f < 0 ? null : Math.max(1, s.r(s.bw * v.f)), yEnd = s.y(end); let yBase = v.base ? s.y(v.base) : null;
  if (yBase != null && Math.abs(yBase - yEnd) < 13) yBase = yEnd + (yBase >= yEnd ? 13 : -13);      // the two prices never on top of each other
  return (
    <svg className="hi-svg" width={w} height={TALL} role="img" aria-label={`${name}: ${foundText(v)}, ${pct(v.now)} after that`}>
      {s.days.map((x) => <line key={x} className="hi-day" x1={x} x2={x} y1="16" y2={TALL - 16} />)}
      {candles(s.before, true)}{candles(s.after)}
      {v.base != null && v.b >= 0 && <line className="hi-base" x1={s.r(s.bw * v.b)} x2={s.end} y1={s.y(v.base)} y2={s.y(v.base)} />}
      {at != null && <line className="hi-mark" x1={at} x2={at} y1="16" y2={TALL - 16} />}
      {at != null && <text className="hi-found" x={Math.min(at, s.end - 104)} y="11">{foundLabel(v, day)}</text>}
      {yBase != null && <text className="hi-price" x={s.end + 5} y={yBase + 4}>{money(v.base)}</text>}
      <text className="hi-last" x={s.end + 5} y={yEnd + 4}>{money(end)}</text>
      {s.ticks.map((t) => <text key={t.text} className="hi-tick" x={t.x + 2} y={TALL - 4}>{t.text}</text>)}
    </svg>
  );
}

function Result({ v, follow, left }) {
  if (v.now == null) return null;
  return <span className="hi-res"><strong className={tone(v.now)}>{pct(v.now)}</strong>{v.soFar && <small>{follow ? `so far, ${Math.max(0, follow - left)} of ${follow} day${follow > 1 ? 's' : ''}` : 'so far today'}</small>}</span>;
}
const Facts = ({ v }) => <span className="hi-facts">{foundText(v)}{v.e > 0 && <> · price {money(v.e)} at {clock(v.m)}</>}</span>;
const Reach = ({ v }) => (v.up == null ? null : <span className="hi-reach"><span>Highest {pct(v.up)}</span><span>Lowest {pct(v.dn)}</span></span>);

function Card({ r, day, follow, got, w, ask, onOpen }) {
  const el = useRef(null), chart = got?.charts[r.ticker], v = useMemo(() => read(r, day, follow, chart, got?.left), [r, day, follow, chart, got]);
  // ask for the candles shortly before the card comes into view
  useEffect(() => {
    if (chart || !el.current) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); ask(r.ticker); } }, { rootMargin: '500px' });
    io.observe(el.current); return () => io.disconnect();
  }, [chart, ask, r.ticker]);
  return (
    <button ref={el} className="card hi-card" data-ticker={r.ticker} onClick={() => onOpen(r.ticker)} aria-label={`Open the chart of ${r.ticker}`}>
      <span className="hi-top"><b>{r.ticker}</b><i>{r.name}</i><Result v={v} follow={follow} left={got?.left || 0} /></span>
      <Facts v={v} />
      {chart?.bars.length ? <Small v={v} chart={chart} w={w} name={r.ticker} day={day} /> : <span className="hi-none" style={{ height: TALL }}>{!chart ? 'Loading the chart…' : chart.failed ? 'Yahoo has no prices for this stock now. Open it to try again, or to choose other candles.' : got.left > follow ? 'No prices yet today. The market opens at 09:30 New York time.' : 'No prices for this day.'}</span>}
      <Reach v={v} />
    </button>
  );
}

// Fetches candles for the cards that ask, a few stocks per request and two requests at once.
function useCandles(day, follow) {
  const key = `${day}|${follow}`, [all, setAll] = useState({}), line = useRef([]), busy = useRef(0), now = useRef(key);
  useEffect(() => { now.current = key; line.current = []; }, [key]);
  const pump = useCallback(() => {
    if (busy.current >= 2 || !line.current.length) return;
    const names = line.current.splice(0, 6), k = now.current, [d, n] = k.split('|'); busy.current++;
    const put = (a) => setAll((x) => ({ ...x, [k]: { ...(x[k] || { days: [], left: 0 }), ...a, charts: { ...x[k]?.charts, ...a.charts } } }));
    api.registerCharts(d, n, names).then(put)
      .catch(() => put({ charts: Object.fromEntries(names.map((t) => [t, { bars: [], failed: true }])) }))
      .finally(() => { busy.current--; pump(); });
    pump();
  }, []);
  const ask = useCallback((t) => { if (now.current !== key || line.current.includes(t)) return; line.current.push(t); setTimeout(pump, 40); }, [key, pump]);
  return [all[key], ask];
}

export function History({ evaluation }) {
  const [screens, setScreens] = useState(null), [screen, setScreen] = useState(last.screen), [days, setDays] = useState([]), [day, setDay] = useState('');
  const [rows, setRows] = useState(null), [follow, setFollow] = useState(last.follow), [order, setOrder] = useState(last.order), [open, setOpen] = useState(null), [shown, setShown] = useState(MORE), [err, setErr] = useState(null);
  const box = useRef(null), end = useRef(null), asked = useRef(''), top = useRef(0), was = useRef(''), [w, setW] = useState(340);
  const [got, ask] = useCandles(day, follow);
  Object.assign(last, { screen, follow, order });
  const fail = (e) => setErr(String(e.message || e));

  useEffect(() => { api.registerScreens().then((s) => { setScreens(s || []); setScreen((x) => ((s || []).some((q) => q.screen === x) ? x : s?.[0]?.screen || '')); }).catch(fail); }, []);
  // a slow answer for an earlier choice is dropped
  useEffect(() => {
    if (!screens || !screen) return;
    asked.current = screen; setRows(null); setDays([]); setDay(''); setErr(null);
    api.registerDays(screen).then((d) => { if (asked.current !== screen) return; setDays(d || []); const same = (d || []).find((x) => x.day === was.current) || d?.[0]; if (same) setDay(same.day); else setRows([]); }).catch(fail);
  }, [screens, screen]);
  useEffect(() => {
    if (!day) return undefined;
    let on = true; was.current = day; setRows(null); setOpen(null); setShown(MORE); setErr(null);
    api.registerDay(screen, day).then((r) => on && setRows(r || [])).catch((e) => { if (on) { fail(e); setRows([]); } });
    return () => { on = false; };
  }, [day]); // eslint-disable-line
  // the width of one card's inside, for the charts
  useLayoutEffect(() => {
    const el = box.current; if (!el) return undefined;
    const fit = () => { const c = el.querySelector('.hi-card'); if (c?.clientWidth) setW(c.clientWidth - 24); };
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); return () => ro.disconnect();
  }, [rows, open]);
  useEffect(() => {
    if (!end.current) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShown((n) => n + MORE); }, { rootMargin: '900px' });
    io.observe(end.current); return () => io.disconnect();
  }, [rows, shown, order, open]);

  const list = useMemo(() => sorted(rows || [], order, follow), [rows, order, follow]);
  const i = days.findIndex((d) => d.day === day), s = (screens || []).find((x) => x.screen === screen), k = list.findIndex((r) => r.ticker === open), one = list[k];
  const go = (t) => { if (!open) top.current = window.scrollY; if (got?.charts[t]?.failed) ask(t); setOpen(t); window.scrollTo(0, 0); };
  const back = () => { setOpen(null); requestAnimationFrame(() => window.scrollTo(0, top.current)); };
  useEffect(() => { if (one && !got?.charts[one.ticker]) ask(one.ticker); }, [one, got, ask]);

  const until = (
    <div className="hi-until" role="group" aria-label="Follow each stock until">
      {FOLLOW.map(([n, label]) => <button key={n} aria-pressed={follow === n} data-follow={n} onClick={() => setFollow(n)}>{label}</button>)}
    </div>);

  return (
    <section className="screen active hi">
      {one && (<div className="hi-one">
        <div className="hi-steps"><button className="ghost dt-back" onClick={back}>← Back to the list</button><span><button className="ghost" disabled={k <= 0} onClick={() => go(list[k - 1].ticker)}>‹ Previous</button><button className="ghost" disabled={k >= list.length - 1} onClick={() => go(list[k + 1].ticker)}>Next ›</button></span></div>
        <One key={one.ticker} r={one} day={day} follow={follow} got={got} screen={s?.name} until={until} />
      </div>)}
      <div hidden={!!one}>
        <div className="page-head"><div><h1>History</h1><p className="subtitle">Every stock a screener found, with its chart from the moment it appeared.</p></div></div>
        {screens?.length > 0 && <>
          <div className="hi-pick">
            <label>Screener<select className="select" value={screen} onChange={(e) => setScreen(e.target.value)}>
              {[['now', 'Your screeners'], ['old', 'Old desk (stopped)']].map(([g, title]) => (screens.some((x) => x.group === g) ? <optgroup key={g} label={title}>{screens.filter((x) => x.group === g).map((x) => <option key={x.screen} value={x.screen}>{x.name}</option>)}</optgroup> : null))}</select></label>
            <label>Order<select className="select" value={order} onChange={(e) => setOrder(e.target.value)}><option value="time">Time found</option><option value="best">Highest result first</option><option value="worst">Lowest result first</option></select></label>
          </div>
          <div className="hi-days">
            <button className="ghost" aria-label="Earlier day" disabled={i < 0 || i >= days.length - 1} onClick={() => setDay(days[i + 1].day)}>‹</button>
            <select className="select" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value)}>{days.map((d) => <option key={d.day} value={d.day}>{longDay(d.day)} · {d.n} stock{d.n === 1 ? '' : 's'}</option>)}</select>
            <button className="ghost" aria-label="Later day" disabled={i <= 0} onClick={() => setDay(days[i - 1].day)}>›</button>
          </div>
          <p className="hi-ask">Follow each stock from the moment it was found until:</p>
          {!one && until}
          {follow > 0 && got?.left > 0 && <p className="hi-note">{got.left === 1 ? 'The last market day is' : `${got.left} of these market days are`} still to come, so these charts are not complete yet.</p>}
        </>}
        {err && <div className="empty"><b>Could not load this</b>{err}</div>}
        {!screens ? !err && <div className="empty"><b>Loading…</b></div> : !screens.length ? <div className="empty"><b>Nothing recorded yet</b>Stocks appear here after the first scan.</div>
          : !rows ? !err && <div className="empty"><b>Loading…</b></div> : !rows.length ? !err && <div className="empty"><b>No stocks on this day</b></div> : null}
        <div className="hi-list" ref={box}>{list.slice(0, shown).map((r) => <Card key={r.ticker} r={r} day={day} follow={follow} got={got} w={w} ask={ask} onOpen={go} />)}</div>
        {rows?.length > shown && <div ref={end} className="hi-none">Loading more…</div>}
        {rows?.length > 0 && <>
          {i < days.length - 1 && <button className="ghost hi-next" onClick={() => { setDay(days[i + 1].day); window.scrollTo(0, 0); }}>Earlier: {longDay(days[i + 1].day)} ›</button>}
          <p className="hi-note">Times are New York time. The dashed line is the first price after the stock was found, from 09:35 on; every % is counted from there, before costs.{evaluation && ' These are 5-minute prices and the Evaluation uses 1-minute prices, so small differences are normal.'}</p>
          {s?.group === 'now' && <a className="sc-test" href={`/lab/?screen=${encodeURIComponent(screen)}`}>Test a strategy on {s.name} →</a>}
        </>}
      </div>
    </section>
  );
}

// one stock, large
function One({ r, day, follow, got, screen, until }) {
  const chart = got?.charts[r.ticker], v = useMemo(() => read(r, day, follow, chart, got?.left), [r, day, follow, chart, got]);
  return (
    <div className="hi-big">
      <span className="hi-top"><h1>{r.ticker}</h1><i>{r.name}</i><Result v={v} follow={follow} left={got?.left || 0} /></span>
      <span className="hi-facts">{screen} found it on <b>{longDay(day)}{v.found == null ? '' : ` at ${clock(v.found)}`}</b> New York time.{v.e > 0 && <> First price after that: <b>{money(v.e)}</b> at {clock(v.m)}.</>}</span><Reach v={v} />
      {until}
      <BigChart r={r} day={day} follow={follow} until={got?.days.at(-1) || day} chart={chart} v={v} every={EVERY[chart?.every]} />
    </div>
  );
}
