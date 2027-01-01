// Trade-Disk — History: open a screener, pick a day, and see every stock it found with its
// chart from the moment it appeared, until the end of that day or some market days later.
// Whether a screener is any good is the Evaluation's question; here you look for yourself.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { BigChart } from './bigchart.jsx';
import { CANDLES, FOLLOW, NAME, USUAL, clock, foundLabel, foundText, longDay, money, noChart, pct, read, shapes, sorted, source } from './findview.js';

const tone = (v) => (v > 0 ? 'positive' : v < 0 ? 'negative' : '');
const last = { screen: '', follow: 0, order: 'time', size: {} };   // what was looked at, while the app is open; size: the candles chosen, per time followed
const TALL = 168, MORE = 30;

function Small({ v, w, name, day }) {
  const s = useMemo(() => shapes(v, w, TALL), [v, w]), end = v.bars.at(-1)[4];
  const candles = (p, faint) => <g opacity={faint ? 0.35 : 1} strokeWidth={s.thin}>{[['up', 'var(--green)'], ['down', 'var(--red)']].map(([k, c]) => <g key={k}><path d={p[k][0]} stroke={c} fill="none" /><path d={p[k][1]} fill={c} /></g>)}</g>;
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

// The candles a chart is drawn from. What it still lacks is asked for: at once, or (with el, a
// card of the list) shortly before the card comes into view; again later where it has to wait.
function useChart(r, got, size, ask, el) {
  const [chart, lacks] = source(got?.charts[r.ticker], got?.fine[r.ticker], size);
  useEffect(() => {
    if (!lacks) return undefined;
    let io; const go = () => ask(r.ticker, lacks, !el);
    const id = setTimeout(() => {
      if (!el) return go();
      io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '500px' }); if (el.current) io.observe(el.current);
      return undefined;
    }, (chart?.wait || 0) * 1000);
    return () => { clearTimeout(id); io?.disconnect(); };
  }, [chart, lacks, ask, r.ticker, el]);
  return chart;
}

function Card({ r, day, follow, size, got, w, ask, onOpen }) {
  const el = useRef(null), chart = useChart(r, got, size, ask, el), v = useMemo(() => read(r, day, follow, chart, got?.left, size), [r, day, follow, chart, got?.left, size]);
  return (
    <button ref={el} className="card hi-card" data-ticker={r.ticker} onClick={() => onOpen(r.ticker)} aria-label={`Open the chart of ${r.ticker}`}>
      <span className="hi-top"><b>{r.ticker}</b><i>{r.name}</i><Result v={v} follow={follow} left={got?.left || 0} /></span>
      <Facts v={v} />
      {v.bars.length ? <Small v={v} w={w} name={r.ticker} day={day} /> : <span className="hi-none" style={{ height: TALL }}>{noChart(chart, got?.left > follow)}</span>}
      <Reach v={v} />
    </button>
  );
}

// Fetches candles for the cards that ask, a few stocks per request and two requests at once: the
// ordinary ones ('plain') and the 1-minute ones ('fine'). rows: the stocks of the day; those found
// before the open get their candles from then on. first: the open stock goes before the list.
function useCandles(day, follow, rows) {
  const key = `${day}|${follow}`, [all, setAll] = useState({}), line = useRef([]), busy = useRef(0), out = useRef(new Set()), now = useRef(key), early = useRef(new Set());
  useEffect(() => { now.current = key; line.current = []; }, [key]);
  useEffect(() => { early.current = new Set((rows || []).filter((r) => r.firstSeenMin != null && r.firstSeenMin < 0).map((r) => r.ticker)); }, [rows]);
  const pump = useCallback(() => {
    if (busy.current >= 2 || !line.current.length) return;
    const kind = line.current[0][1], names = line.current.filter((x) => x[1] === kind).slice(0, 6).map((x) => x[0]), k = now.current, [d, n] = k.split('|'), fine = kind === 'fine';
    line.current = line.current.filter((x) => x[1] !== kind || !names.includes(x[0])); busy.current++; for (const t of names) out.current.add(`${k}|${t}|${kind}`);
    const put = ({ charts, every, ...a }) => setAll((x) => { const was = x[k] || { days: [], left: 0, charts: {}, fine: {} }, to = fine ? 'fine' : 'charts'; return { ...x, [k]: { ...was, ...a, ...(fine || !every ? {} : { every: Math.min(every, was.every || every) }), [to]: { ...was[to], ...charts } } }; });
    api.registerCharts(d, n, names, { fine, early: names.filter((t) => early.current.has(t)) }).then(put)
      .catch(() => put({ charts: Object.fromEntries(names.map((t) => [t, { bars: [], failed: true }])) }))
      .finally(() => { busy.current--; for (const t of names) out.current.delete(`${k}|${t}|${kind}`); pump(); });
    pump();
  }, []);
  const ask = useCallback((t, kind, first) => {
    if (now.current !== key || out.current.has(`${key}|${t}|${kind}`)) return;
    const rest = line.current.filter((x) => x[0] !== t || x[1] !== kind); line.current = first ? [[t, kind], ...rest] : [...rest, [t, kind]]; setTimeout(pump, 40);
  }, [key, pump]);
  return [all[key], ask];
}

export function History({ evaluation, start }) {
  const [screens, setScreens] = useState(null), [screen, setScreen] = useState(last.screen || start?.screen || ''), [days, setDays] = useState([]), [day, setDay] = useState('');
  const [rows, setRows] = useState(null), [follow, setFollow] = useState(last.follow), [order, setOrder] = useState(last.order), [sizes, setSizes] = useState(last.size), [open, setOpen] = useState(null), [shown, setShown] = useState(MORE), [err, setErr] = useState(null);
  const box = useRef(null), end = useRef(null), asked = useRef(''), top = useRef(0), was = useRef((!last.screen && start?.day) || ''), [w, setW] = useState(340);
  const [got, ask] = useCandles(day, follow, rows);
  Object.assign(last, { screen, follow, order, size: sizes });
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

  // what only matched when Radar was opened at another time is no find of the screener: it stands apart, below the finds
  const list = useMemo(() => { const l = sorted(rows || [], order, follow); return [...l.filter((r) => !r.other), ...l.filter((r) => r.other)]; }, [rows, order, follow]);
  const i = days.findIndex((d) => d.day === day), s = (screens || []).find((x) => x.screen === screen), k = list.findIndex((r) => r.ticker === open), one = list[k];
  // the candles: as chosen, or as usual; of a day long ago the shortest ones there are at once
  const least = follow > 1 ? got?.every || 0 : 0, picked = sizes[follow], fits = (n) => n === 'D' || n >= least, usual = Math.max(USUAL[follow], got?.every || 0), size = CANDLES[follow].includes(picked) && fits(picked) ? picked : usual;
  const go = (t) => { if (!open) top.current = window.scrollY; const [chart, lacks] = source(got?.charts[t], got?.fine[t], size); if (chart?.failed && !lacks) ask(t, chart === got.fine[t] ? 'fine' : 'plain', true); setOpen(t); window.scrollTo(0, 0); };
  const back = () => { setOpen(null); requestAnimationFrame(() => window.scrollTo(0, top.current)); };

  const until = (
    <div className="hi-until" role="group" aria-label="Follow each stock until">
      {FOLLOW.map(([n, label]) => <button key={n} aria-pressed={follow === n} data-follow={n} onClick={() => setFollow(n)}>{label}</button>)}
    </div>);
  // the large chart has the daily candles for every time followed: they show what came before the find
  const candles = (list, on) => (<>
    <p className="hi-ask">Candles:</p>
    <div className="hi-until hi-size" role="group" aria-label="Candles">
      {list.map((n) => <button key={n} aria-pressed={on === n} data-tf={n} disabled={!fits(n)} onClick={() => setSizes((x) => ({ ...x, [follow]: n }))}>{NAME[n]}</button>)}
    </div>
    {!list.every(fits) && <p className="hi-note">Days more than 60 days ago have candles under 1 hour only for “End of day” and “1 day”.</p>}
  </>);

  return (
    <section className="screen active hi">
      {one && (<div className="hi-one">
        <div className="hi-steps"><button className="ghost dt-back" onClick={back}>← Back to the list</button><span><button className="ghost" disabled={k <= 0} onClick={() => go(list[k - 1].ticker)}>‹ Previous</button><button className="ghost" disabled={k >= list.length - 1} onClick={() => go(list[k + 1].ticker)}>Next ›</button></span></div>
        <One key={one.ticker} r={one} day={day} follow={follow} size={size} daily={picked === 'D'} got={got} ask={ask} screen={s?.name}>{until}{candles([...new Set([...CANDLES[follow], 'D'])], picked === 'D' ? 'D' : size)}</One>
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
          {!one && until}{!one && candles(CANDLES[follow], size)}
          {follow > 0 && got?.left > 0 && <p className="hi-note">{got.left === 1 ? 'The last market day is' : `${got.left} of these market days are`} still to come, so these charts are not complete yet.</p>}
        </>}
        {err && <div className="empty"><b>Could not load this</b>{err}</div>}
        {!screens ? !err && <div className="empty"><b>Loading…</b></div> : !screens.length ? <div className="empty"><b>Nothing recorded yet</b>Stocks appear here after the first scan.</div>
          : !rows ? !err && <div className="empty"><b>Loading…</b></div> : !rows.length ? !err && <div className="empty"><b>No stocks on this day</b></div> : null}
        <div className="hi-list" ref={box}>{list.slice(0, shown).map((r, j) => <React.Fragment key={r.ticker}>
          {r.other && !list[j - 1]?.other && <div className="hi-apart"><h2>Not its finds</h2><p>These matched when Radar was opened at another time. They do not count for {s?.name}.</p></div>}
          <Card r={r} day={day} follow={follow} size={size} got={got} w={w} ask={ask} onOpen={go} />
        </React.Fragment>)}</div>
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
function One({ r, day, follow, size, daily, got, ask, screen, children }) {
  const chart = useChart(r, got, size, ask), v = useMemo(() => read(r, day, follow, chart, got?.left, size, true), [r, day, follow, chart, got?.left, size]);
  return (
    <div className="hi-big">
      <span className="hi-top"><h1>{r.ticker}</h1><i>{r.name}</i><Result v={v} follow={follow} left={got?.left || 0} /></span>
      <span className="hi-facts">{r.other ? `It matched ${screen} when Radar was opened on` : `${screen} found it on`} <b>{longDay(day)}{v.found == null ? '' : ` at ${clock(v.found)}`}</b> New York time.{r.other && ' That is not one of its times, so it does not count as its find.'}{v.e > 0 && <> First price after that: <b>{money(v.e)}</b> at {clock(v.m)}.</>}</span><Reach v={v} />
      {children}
      <BigChart r={r} day={day} follow={follow} until={got?.days.at(-1) || day} v={v} size={daily ? 'D' : size} by={chart?.by} empty={noChart(chart, got?.left > follow)} />
    </div>
  );
}
