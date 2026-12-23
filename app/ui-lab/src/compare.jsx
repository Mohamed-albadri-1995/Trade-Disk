// Two to six tests side by side, with what differs between them said first.
import React from 'react';
import { api } from './api.js';
import { fmt, pct, signed } from './lib.js';
import { useLoad, State, Head, Verdict } from './bits.jsx';
import { TF } from '../../ui-shared/say.js';
import { ASSUME } from './assume.js';

export default function Compare({ q }) {
  const ids = (q.get('ids') || '').split(',').filter(Boolean).map(decodeURIComponent), s = useLoad(() => api.compare(ids), [ids.join()]), d = s.data;
  if (!d) return <><Head title="Compare tests" back={['#/', 'Tests']} /><State s={s} what="the tests" /></>;
  const set = { screener: (r) => r.run?.screener?.name || (r.run?.universe?.symbols ? `${r.run.universe.symbols} stocks` : '—'), strategy: (r) => (r.run ? `${r.run.strategy.name}${r.run.strategy.version ? ` v${r.run.strategy.version}` : ' (not saved)'}` : '—'), timeframe: (r) => TF[r.run?.timeframe] || '—', period: (r) => (r.run ? `${r.run.start || ''} to ${r.run.end || 'today'}` : '—'), provider: (r) => r.run?.provider || '—', eligibility: (r) => ({ watch: 'any time after', event: 'some days', refresh: 'some days, again on each find', same_day: 'same day' }[r.run?.eligibility?.policy] || '—') + (r.run?.eligibility?.alreadyTrue === 'enter' ? ', also if already true' : ''), entryAssumption: (r) => ASSUME.find((a) => a.id === r.run?.entryAssumption)?.label || '—', cost: (r) => (r.run?.cost?.model === 'auto' ? 'estimated' : r.run ? `${(r.run.cost?.bps || 0) / 100}% each way` : '—'), accounting: (r) => (r.run?.accounting?.mode === 'account' ? 'one account' : 'same size'), complete: (r) => (r.run?.status === 'completed' ? 'yes' : 'no') };
  const num = [['Trades', (x) => x.trades], ['Days with trades', (x) => x.days], ['Average trade', (x) => pct(x.avg, 2), (x) => x.avg], ['Average R', (x) => (x.avgR == null ? '—' : signed(x.avgR, 2)), (x) => x.avgR], ['Won', (x) => `${fmt(x.winRate, 0)}%`], ['Better than SPY by', (x) => (x.spy ? pct(x.spy.beat, 2) : '—'), (x) => x.spy?.beat], ['Largest drop', (x) => (x.dropR != null ? `${fmt(x.dropR, 1)} R` : `${fmt(x.drop, 1)}%`)], ['If costs double', (x) => pct(x.cost?.double, 2), (x) => x.cost?.double], ['Last part of the period', (x) => (x.check?.after?.average == null ? '—' : pct(x.check.after.average, 2)), (x) => x.check?.after?.average], ['Good parts out of 4', (x) => (x.blocks || []).filter((b) => b.trades && b.avg > 0).length], ['Gain compared with luck', (x) => x.dayT ?? '—']];
  return (<><Head title="Compare tests" back={['#/', 'Tests']} />
    {d.warnings.map((w) => <div key={w} className="note warnish">{w}</div>)}{d.fair && <div className="note">Only {d.differ.length ? d.differ.map((x) => x.label.toLowerCase()).join(' and ') : 'nothing'} differs, so these can be compared.</div>}
    <div className="tbl-scroll wide"><table className="trades cmp"><thead><tr><th></th>{d.runs.map((r) => <th key={r.id}><a href={`#/run/${encodeURIComponent(r.id)}`}>{r.run?.strategy?.name || r.name}</a></th>)}</tr></thead><tbody>
      {d.differ.map((x) => <tr key={x.key} className="diff"><td>{x.label}</td>{d.runs.map((r) => <td key={r.id}>{set[x.key](r)}</td>)}</tr>)}
      <tr><td>Result</td>{d.runs.map((r) => <td key={r.id}><Verdict v={r.summary?.verdict} /></td>)}</tr>
      {num.map(([l, f, tone]) => <tr key={l}><td>{l}</td>{d.runs.map((r) => { const x = r.summary?.trades ? r.summary : null, t = x && tone?.(x); return <td key={r.id} className={t > 0 ? 'pos' : t < 0 ? 'neg' : ''}>{x ? f(x) : '—'}</td>; })}</tr>)}</tbody></table></div>
    <p className="muted small">Every trade counts the same here, after costs. A small difference between two tests is usually luck.</p></>);
}
