// Trade-Disk — "Does it work?": each screener judged on what actually happened after it
// found a stock. The server does the maths (core/scorecard.mjs); this only shows it.
import React, { useEffect, useState } from 'react';
import { api } from './api.js';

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

export function Scorecard() {
  const [data, setData] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { api.scorecard().then(setData).catch((e) => setErr(String(e.message || e))); }, []);
  if (err) return <div className="empty"><b>Could not load the scorecard</b>{err}</div>;
  if (!data) return <div className="empty"><b>Working it out…</b>Reading every recorded stock and what it did next.</div>;
  return (
    <>
      <div className="page-head"><div><div className="eyebrow">Evidence, not opinion</div><h1>Does it work?</h1>
        <p className="subtitle">What happened if you bought every stock each screener found, right after it appeared, and sold at the close. Buying is only during market hours, from 09:35 New York time: a stock seen earlier is bought at 09:35.</p></div></div>
      {!data.rows.length ? <div className="empty"><b>No results yet</b>Results appear after the first scheduled scans have been labelled at the close.</div> : (
        <>
          <p className="subtitle sc-note">{data.from} to {data.to}. Every figure is after a {data.cost}% round-trip cost and compared with SPY over the same minutes.{data.noBenchmark ? ` ${data.noBenchmark} stocks have no SPY prices yet and are left out.` : ''}</p>
          <div className="sc-list">
            {data.rows.map((r) => (
              <section key={r.key} className="card sc-card" data-verdict={r.verdict}>
                <header><h2>{r.name}</h2><span className={`sc-pill sc-${r.verdict}`}>{r.label}</span></header>
                <div className="sc-main"><strong className={tone(r.avgDayPct)}>{pct(r.avgDayPct)}</strong><span>against the market on an average day</span></div>
                <Days daily={r.daily} />
                <dl>
                  <div><dt>Stocks / days</dt><dd>{r.picks} / {r.days}</dd></div>
                  <div><dt>Made money</dt><dd>{r.winPct}%</dd></div>
                  <div><dt>Beat the market</dt><dd>{r.beatPct}%</dd></div>
                  <div><dt>Typical stock</dt><dd className={tone(r.medianPickPct)}>{pct(r.medianPickPct)}</dd></div>
                  <div><dt>First half</dt><dd className={tone(r.firstHalfPct)}>{pct(r.firstHalfPct)}</dd></div>
                  <div><dt>Second half</dt><dd className={tone(r.secondHalfPct)}>{pct(r.secondHalfPct)}</dd></div>
                  <div><dt>Without best day</dt><dd className={tone(r.withoutBestDayPct)}>{pct(r.withoutBestDayPct)}</dd></div>
                  <div><dt title="How many times larger than its own noise the result is. Around 0 is luck; beyond 3 is hard to explain by luck.">Strength (t)</dt><dd>{r.t ?? '—'}</dd></div>
                </dl>
                <p>{r.why}</p>
              </section>))}
          </div>
          <p className="subtitle sc-note">This tests one simple rule: buy at first sight, sell at the close, no stop. A screener that fails here can still feed a strategy with its own entry and exit; test that in the Lab. Past results do not promise future ones.</p>
        </>)}
    </>
  );
}
