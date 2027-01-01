// Lab's first page: where to start, and every test you ran, ready to open or compare.
import React, { useState } from 'react';
import { api } from './api.js';
import { cls } from './lib.js';
import { go } from './store.js';
import { useLoad, State, Verdict, RunLine, day, plural } from './bits.jsx';
import { TF } from '../../ui-shared/say.js';

export default function Overview({ flash }) {
  const s = useLoad(api.backtests), [pick, setPick] = useState([]), [n, setN] = useState(20), list = (s.data || []).filter((r) => !['screener-replay', 'futures'].includes(r.kind));
  const toggle = (id) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 6 ? [...p, id] : p));
  const remove = async (r) => { if (!window.confirm(`Delete the test “${r.name}”? This cannot be undone.`)) return; try { await api.deleteBacktest(r.id); flash('Deleted'); s.load(); } catch (e) { flash(String(e.message || e)); } };
  return (<>
    <div className="starts">
      <a className="start" href="#/strategy/new"><b>1. Build a strategy</b><span>Say when to buy, when to sell and where the stop is.</span></a>
      <a className="start" href="#/test"><b>2. Test it</b><span>On the stocks one of your screeners really found.</span></a>
      <a className="start" href="#/playbooks"><b>3. Keep it as a Playbook</b><span>Radar then tells you when a stock fits it.</span></a>
    </div>
    <div className="shead"><h2>Your tests</h2>{pick.length > 0 && <span className="muted small">{pick.length} picked</span>}<button className="btn sm" disabled={pick.length < 2} onClick={() => go(`/compare?ids=${pick.map(encodeURIComponent).join(',')}`)}>Compare</button></div>
    <State s={s} what="your tests" />
    {s.data && !list.length && <div className="empty">No tests yet. Start with step 1, or <a href="#/test">test a strategy</a> you already have.</div>}
    <div className="rows">{list.slice(0, n).map((r) => (
      <div key={r.id} className={cls('row', pick.includes(r.id) && 'on')}>
        <input type="checkbox" checked={pick.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Pick ${r.name} to compare`} />
        <a href={`#/run/${encodeURIComponent(r.id)}`}><b>{r.run?.strategy?.name || r.name}</b><span className="muted small">{r.run ? `${r.run.screener?.name || plural(r.run.universe?.symbols, 'stock')} · ${TF[r.run.timeframe] || r.run.timeframe} · ${r.run.start || ''} to ${r.run.end || 'today'}` : r.name}</span>
          <span className="row-sum">{r.summary ? <><Verdict v={r.summary.verdict} /><RunLine s={r.summary} /></> : r.batch ? <span className="muted small">{r.tested.length} of {r.parts} parts tested</span> : <span className="muted small">{typeof r.headline === 'string' ? r.headline : r.headline ? plural(r.headline.trades, 'trade') : ''}</span>}</span></a>
        <span className="muted small">{day(r.created_at)}</span><button className="x" onClick={() => remove(r)} aria-label={`Delete ${r.name}`}>✕</button>
      </div>))}</div>
    {list.length > n && <button className="btn" onClick={() => setN(n + 30)}>Show more</button>}
  </>);
}
