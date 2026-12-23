// Radar — which of your Playbooks fit this stock, and which of their conditions are met on the
// last finished candle. Information only: you decide, and you place the trade at your broker.
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { sayRule, TF } from '../../ui-shared/say.js';

const STATUS = { draft: 'Draft', testing: 'Testing', paper: 'Paper', proven: 'Proven' };
const STATE = { signal: ['Entry condition met', 'yes'], already: ['Was already true', 'wait'], waiting: ['Waiting', 'wait'], expired: ['Too late', 'off'], unavailable: ['Not known', 'off'] };
const num = (x) => (x == null ? 'no value' : (+x).toFixed(2)), hhmm = (m) => `${String(Math.floor((570 + m) / 60)).padStart(2, '0')}:${String((570 + m) % 60).padStart(2, '0')}`;
const Tree = ({ g }) => <ul className="pb-checks">{g.rules.map((r, i) => (r.logic ? <li key={i}><b className={r.met ? 'pos' : 'neg'}>{r.met ? '✓' : '✗'}</b> {{ OR: 'Any of these', AND: 'All of these', ATLEAST: `At least ${r.k} of these`, THEN: 'One after another' }[r.logic]}<Tree g={r} /></li>
  : <li key={i}><b className={r.unknown ? '' : r.met ? 'pos' : 'neg'} aria-label={r.unknown ? 'not known' : r.met ? 'met' : 'not met'}>{r.unknown ? '?' : r.met ? '✓' : '✗'}</b> {sayRule(r.rule)} <small>{r.right == null ? num(r.left) : `${num(r.left)} against ${num(r.right)}`}</small></li>))}</ul>;

export default function Playbooks({ ticker }) {
  const [s, set] = useState({ list: null, err: null }), [n, again] = useState(0);
  useEffect(() => { let on = true; set({ list: null, err: null }); api.playbookMatch(ticker).then((list) => on && set({ list, err: null })).catch(() => on && set({ list: null, err: true })); return () => { on = false; }; }, [ticker, n]);
  if (s.err) return <div className="pb-panel muted">Your Playbooks could not be checked. <button className="ghost" onClick={() => again(n + 1)}>Try again</button></div>;
  if (!s.list?.length) return null;
  const record = (p) => { try { sessionStorage.setItem('td-record', JSON.stringify({ symbol: ticker, side: p.strategy.side === 'short' ? 'Short' : 'Long', links: { playbook: { id: p.id, name: p.name }, strategy: { id: p.strategy.id, name: p.strategy.name, version: p.strategy.version }, screener: { id: p.screenerId, name: p.screener }, event: `${p.found.day}|${p.screenerId}|${ticker}`, plan: p.plan ? { ...p.plan, at: p.asOf } : null } })); } catch { /* opens an empty form */ } window.location.href = `/journal/?new=1&symbol=${encodeURIComponent(ticker)}`; };
  return (
    <section className="pb-panel" aria-label="Playbooks"><div className="pb-top"><h2>Playbooks for {ticker}</h2><button className="ghost" onClick={() => again(n + 1)}>Check again</button></div>
      {s.list.map((p) => { const [label, tone] = STATE[p.state] || STATE.unavailable; return (
        <article key={p.id} className="pb"><div className="pb-top"><a href={`/lab/#/playbook/${encodeURIComponent(p.id)}`}><b>{p.name}</b></a><span className={`pb-state ${tone}`}>{label}</span></div>
          <p className="muted">{STATUS[p.status]} · {p.strategy.side === 'short' ? 'Short' : 'Long'} · {TF[p.timeframe]} candles · found by {p.screener} {p.found.today ? 'today' : `on ${p.found.day}`}{p.found.min != null ? ` at ${hhmm(p.found.min)} New York` : ''}</p>
          {p.why && <p className="muted">{p.why}</p>}{p.state === 'already' && <p className="muted">The conditions were true before the last candle. The tests only bought when they first became true.</p>}
          {p.rulesChanged && <p className="pb-warn">This screener’s rules changed after the tests, so the results below may not apply.</p>}
          {p.conditions && <details open={p.state === 'signal'}><summary>{p.conditions.rules.filter((r) => r.met).length} of {p.conditions.rules.length} conditions met{p.asOf ? `, candle of ${new Date(p.asOf * 1000).toLocaleString('en-GB', { timeZone: 'America/New_York', day: 'numeric', month: 'short', ...(p.timeframe === 'daily' ? {} : { hour: '2-digit', minute: '2-digit' }) })}` : ''}</summary><Tree g={p.conditions} /></details>}
          {p.plan && <p>Plan from the strategy: price at the signal {num(p.plan.reference)}{p.plan.stop != null ? `, stop ${num(p.plan.stop)}` : ', no stop'}{p.plan.targets.map((t) => `, target ${num(t.price)}`).join('')}.</p>}
          <p className="muted">{p.evidence ? `In its test: ${p.evidence.trades} trades on ${p.evidence.days} days, ${p.evidence.avg > 0 ? '+' : ''}${p.evidence.avg}% each after costs (${String(p.evidence.verdict || '').toLowerCase()}).` : 'No test result.'}</p>
          <button className="ghost" onClick={() => record(p)}>Record actual trade</button></article>); })}
    </section>);
}
