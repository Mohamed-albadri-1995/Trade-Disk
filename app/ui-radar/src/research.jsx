// Trade-Disk — Research: is a screener worth using, for day trades, for holding, or not at
// all? One screener choice and one period on top; four views of them below. The server does
// the maths (core/research.mjs); this only shows it.
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { RegisterView } from './registers.jsx';

const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`);
const tone = (v) => (v > 0 ? 'positive' : v < 0 ? 'negative' : '');

// one bar per day: how far that day's finds beat (up) or lagged (down) the market
function Days({ daily }) {
  const max = Math.max(1, ...daily.map((d) => Math.min(8, Math.abs(d.excess)))), w = 100 / daily.length;
  return (
    <svg className="sc-days" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Daily result against the market">
      <line x1="0" x2="100" y1="20" y2="20" stroke="var(--line)" strokeWidth=".4" />
      {daily.map((d, i) => { const h = Math.min(8, Math.abs(d.excess)) / max * 19; return (
        <rect key={d.day} x={i * w + w * 0.12} width={w * 0.76} y={d.excess >= 0 ? 20 - h : 20} height={Math.max(0.4, h)} fill={d.excess >= 0 ? 'var(--green)' : 'var(--red)'}><title>{`${d.day}: ${pct(d.excess)} · ${d.n} stocks`}</title></rect>); })}
    </svg>
  );
}

const V = { little: 'Needs more time', edge: 'Proven', hint: 'Promising', avoid: 'Loses', none: 'No advantage' };
const atr = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);

const Row = ({ k, v, t, tip }) => <div><dt title={tip}>{k}</dt><dd className={t == null ? '' : tone(t)}>{v}</dd></div>;

function Overview({ r }) {
  const best = r.holds.filter((h) => h.verdict !== 'little').sort((a, b) => b.t - a.t)[0];
  return (<>
    <p>{r.final.why}{r.otherRules ? ` ${r.otherRules} finds made with older rules are not counted.` : ''}</p>
    <dl className="sc-one">
      <Row k="Sold the same day" v={`${pct(r.avgDayPct)} · ${V[r.verdict]}`} t={r.avgDayPct} />
      <Row k={best ? `Held ${best.h} day${best.h > 1 ? 's' : ''} (its best)` : 'Held longer'} v={best ? `${pct(best.avg)} · ${V[best.verdict]}` : V.little} t={best?.avg} />
      <Row k="Stocks found" v={`${r.perDay.toFixed(1)} a day`} />
      <Row k="Trading cost" v={`${r.costPct.toFixed(2)}% a trade`} />
    </dl>
  </>);
}

function SameDay({ r }) {
  return (<>
    <div className="sc-main"><strong className={tone(r.avgDayPct)}>{pct(r.avgDayPct)}</strong><span>against the market on an average day · {V[r.verdict]}</span></div>
    <Days daily={r.daily} />
    <dl>
      <Row k="Stocks / days" v={`${r.picks} / ${r.days}`} />
      <Row k="Made money" v={`${r.winPct}%`} />
      <Row k="Typical stock" v={pct(r.medianPickPct)} t={r.medianPickPct} />
      <Row k="Without best day" v={pct(r.withoutBestDayPct)} t={r.withoutBestDayPct} />
      <Row k="First half" v={pct(r.firstHalfPct)} t={r.firstHalfPct} />
      <Row k="Second half" v={pct(r.secondHalfPct)} t={r.secondHalfPct} />
      <Row k="Best point after" v={r.minutesToBest == null ? '—' : `${Math.round(r.minutesToBest)} min`} />
      <Row k="+2% before −1%" v={`${r.dayReach[1].before1}%`} />
      <Row k="If sold short" v={pct(r.shortPct)} t={r.shortPct} />
      <Row k="Strength (t)" v={r.t ?? '—'} tip="How many times larger than its own noise the result is. Around 0 is luck; beyond 3.3 is hard to explain by luck." />
      <Row k="New days" v={r.freshDays ? `${pct(r.freshPct)} (${r.freshDays})` : 'none yet'} t={r.freshPct} />
    </dl>
  </>);
}

function Held({ r }) {
  return (<>
    <div className="dt-scroll"><table className="dt-mini"><thead><tr><th>Held</th><th>Against market</th><th>Answer</th><th>Typical stock</th><th>Against sector</th><th>Best / worst point*</th></tr></thead>
      <tbody>{r.holds.map((h) => <tr key={h.h}><td>{h.h === 1 ? '1 day' : `${h.h} days`}</td>{h.picks ? <><td className={tone(h.avg)}>{pct(h.avg)}</td><td>{V[h.verdict]}{h.verdict === 'little' ? ` (${h.blocks} of ${h.needBlocks} periods)` : ''}</td><td className={tone(h.median)}>{pct(h.median)}</td><td className={tone(h.sector)}>{pct(h.sector)}</td><td>{atr(h.up)} / {atr(h.down)}</td></> : <td colSpan={5}>Nothing finished yet</td>}</tr>)}</tbody></table></div>
    <p>{r.episodes} separate finds: a stock that stays on the list counts once. Days are market days. *In the stock’s own normal daily moves (ATR).</p>
    <details><summary>How far they rose</summary><div className="dt-scroll"><table className="dt-mini"><thead><tr><th>Rise</th><th>In 5 days</th><th>In 10 days</th><th>In 20 days</th><th>Before falling 1 move</th></tr></thead>
      <tbody>{r.reach.map((x) => <tr key={x.atr}><td>{x.atr} moves</td>{[x.in5, x.in10, x.in20, x.first].map((v, i) => <td key={i}>{v == null ? '—' : v + '%'}</td>)}</tr>)}</tbody></table></div><p>One move is the stock’s normal daily range (ATR) before you bought. The last column is within 10 days; when both happened on one day, the fall is counted first.</p></details>
  </>);
}

const VIEWS = [['overview', 'Overview'], ['day', 'Same day'], ['held', 'Held longer'], ['history', 'History']];
const NOTE = {
  overview: 'Would buying what each screener finds have made money? Results are after estimated trading costs and compared with SPY from the same minute.',
  day: 'Bought at the first price after the stock appeared, in market hours, from 09:35 New York time. Sold at that day’s close.',
  held: 'The same buy, sold at the close 1, 5, 10 or 20 market days later.',
  history: 'Every stock the screener found, day by day, with its chart.',
};
const back = (days) => new Date(Date.now() - days * 86400e3).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

export function Research() {
  const [view, setView] = useState('overview'), [screen, setScreen] = useState('');
  const [span, setSpan] = useState('all'), [custom, setCustom] = useState({ from: '', to: '' });
  const [data, setData] = useState(null), [err, setErr] = useState(null), [screens, setScreens] = useState(null);
  const { from, to } = span === 'all' ? { from: '', to: '' } : span === 'custom' ? custom : { from: back(+span), to: '' };
  useEffect(() => { api.registerScreens().then((s) => setScreens(s || [])).catch((e) => setErr(String(e.message || e))); }, []);
  useEffect(() => { let on = true; setErr(null); api.research({ from, to }).then((d) => on && setData(d)).catch((e) => on && setErr(String(e.message || e))); return () => { on = false; }; }, [from, to]);

  const old = (screens || []).find((s) => s.screen === screen)?.group === 'old';
  const list = (data?.rows || []).filter((r) => !screen || r.key === screen), Body = { overview: Overview, day: SameDay, held: Held }[view];
  return (
    <section className="screen active rs">
      <div className="page-head"><div><h1>Research</h1><p className="subtitle">{NOTE[view]}</p></div></div>
      <div className="rs-pick">
        <label>Screener<select className="select" value={screen} onChange={(e) => setScreen(e.target.value)}><option value="">All screeners</option>
          {[['now', 'Your screeners'], ['old', 'Old desk (stopped, history only)']].map(([g, title]) => ((screens || []).some((s) => s.group === g) ? <optgroup key={g} label={title}>{screens.filter((s) => s.group === g).map((s) => <option key={s.screen} value={s.screen}>{s.name}</option>)}</optgroup> : null))}</select></label>
        <label>Period<select className="select" value={span} onChange={(e) => setSpan(e.target.value)}><option value="all">Everything recorded</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="custom">Choose dates</option></select></label>
        {span === 'custom' && <><label>From<input className="input" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label><label>To<input className="input" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label></>}
      </div>
      <div className="rs-views" role="tablist">{VIEWS.map(([id, label]) => <button key={id} role="tab" aria-selected={view === id} data-view={id} onClick={() => setView(id)}>{label}</button>)}</div>
      {err && <div className="empty"><b>Could not load this</b>{err}</div>}
      {view === 'history' ? (!screens ? !err && <div className="empty"><b>Loading…</b></div> : !screens.length ? <div className="empty"><b>Nothing recorded yet</b>Stocks appear here after the first scan.</div>
        : <>{!screen && <p className="subtitle sc-note">Showing {screens[0].name}. Choose another screener above.</p>}<RegisterView screens={screens} screen={screen || screens[0].screen} from={from} to={to} /></>)
        : !data ? !err && <div className="empty"><b>Working it out…</b>Reading every recorded stock and what it did next.</div>
          : !list.length ? <div className="empty"><b>No results here</b>{old ? 'This screener stopped before results were measured. Open History to see what it found.' : 'Results are worked out after the market closes. Try a longer period.'}{screen && !old && <p><a className="sc-test" href={`/lab/?screen=${encodeURIComponent(screen)}`}>Test a strategy on this →</a></p>}</div>
            : <>
              <p className="subtitle sc-note">{data.from} to {data.to}, {data.sessions} market days. {data.partial ? 'The label on each screener still uses everything recorded, not only this period.' : `A final answer needs ${data.fullSessions}.`}{view === 'day' && data.late ? ` ${data.late} finds after 15:30 are left out.` : ''}</p>
              <div className="sc-list">{list.map((r) => (
                <section key={r.key} className="card sc-card" data-verdict={r.final.key}>
                  <header><h2>{r.name}</h2><span className={`sc-pill sc-${r.final.key}`}>{r.final.label}</span></header>
                  <Body r={r} />
                  <a className="sc-test" href={`/lab/?screen=${encodeURIComponent(r.key)}`}>Test a strategy on this →</a>
                </section>))}</div>
              <p className="subtitle sc-note">{view === 'day' ? `“New days” are market days from ${data.freshFrom}, after these rules were fixed; nothing is called proven without them. Shorting leaves out the fee for borrowing the stock. ` : ''}This tests plain buying with no stop. Test your own entry and exit in the Lab. Past results do not promise future ones.</p>
            </>}
    </section>
  );
}
