// Trade-Disk — the strategy page: build it, read it back in words, and see on a chart where it
// would have bought. The chart uses the same engine as the tests. Nothing here places an order.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { ASSUME } from './assume.js';
import { cls, fmt, pct, signed } from './lib.js';
import CandleChart from './chart.jsx';
import { Ctx, Group, Risk, Checks } from './rules.jsx';
import { sayStrategy, TF } from '../../ui-shared/say.js';
import { getDraft, setDraft, go } from './store.js';
import { useLoad, State, Head, day } from './bits.jsx';

const clone = (x) => JSON.parse(JSON.stringify(x));
const BLANK = () => ({ name: '', side: 'long', fill: 'desk', entry: { logic: 'AND', rules: [] }, exit: { logic: 'OR', rules: [] }, risk: { sl: { type: 'pct', value: 8 } } });

export function Strategies({ meta, flash }) {
  const s = useLoad(api.strategies), own = (s.data || []).filter((x) => x.market !== 'futures'), live = own.filter((x) => x.stage !== 'archived'), old = own.filter((x) => x.stage === 'archived'), draft = getDraft();
  const row = (x) => <div key={x.id} className="row"><a href={`#/strategy/${encodeURIComponent(x.id)}`}><b>{x.name}</b><span className="muted small">{x.side === 'short' ? 'Short' : 'Long'} · version {x.version} · changed {day(x.updated_at)}</span></a>{x.stage === 'archived' ? <button className="btn sm" onClick={() => api.restoreStrategy(x.id).then(() => { flash('It is back in your list'); s.load(); }).catch((e) => flash(String(e.message || e)))}>Bring back</button> : <a className="btn sm" href={`#/test?strategy=${encodeURIComponent(x.id)}`}>Test</a>}</div>;
  return (<>
    <Head title="Strategies"><a className="btn primary" href="#/strategy/new">＋ New strategy</a></Head>
    {draft?.dirty && <div className="note">You have unsaved changes in “{draft.doc.name || 'New strategy'}”. <a href={`#/strategy/${draft.doc.id ? encodeURIComponent(draft.doc.id) : 'open'}`}>Continue</a></div>}
    <State s={s} what="your strategies" />
    <div className="rows">{live.map(row)}</div>{s.data && !live.length && <div className="empty">You have not saved a strategy yet. Start from an example below, or from an empty one.</div>}
    <h2>Start from an example</h2><div className="starts">{meta.templates.map((t) => <a key={t.id} className="start" href={`#/strategy/new?t=${t.id}`}><b>{t.name}</b><span>{t.about}</span></a>)}</div>
    {old.length > 0 && <details className="more"><summary>Put away ({old.length})</summary><div className="rows">{old.map(row)}</div></details>}
  </>);
}

const nice = (p) => p.replace(/\.?rules\.(\d+)/g, (_, n) => ` condition ${+n + 1}`).replace(/\.?targets\.(\d+)/g, (_, n) => ` target ${+n + 1}`).replace(/\bsl\b/, 'stop').replace(/\./g, ' ').replace(/_/g, ' ').trim();
function Versions({ id, tick, onOpen }) {
  const [list, setList] = useState([]);
  useEffect(() => { let on = true; api.versions(id).then((l) => on && setList(l)).catch(() => {}); return () => { on = false; }; }, [id, tick]);
  if (list.length < 2) return null;
  return <details className="more"><summary>Older versions ({list.length - 1})</summary><div className="rows">{list.map((v, i) => <div key={v.version} className="row"><div><b>Version {v.version}{i === 0 ? ' (newest)' : ''}</b><span className="muted small">{day(v.created_at)}{v.note ? ` · ${v.note}` : ''}{v.changed.length ? ` · changed: ${v.changed.slice(0, 3).map(nice).join(', ')}${v.changed.length > 3 ? ` and ${v.changed.length - 3} more` : ''}` : ''}</span></div>{i > 0 && <button className="btn sm" onClick={() => onOpen(v)}>Open</button>}</div>)}</div></details>;
}

export default function Workshop({ meta, flash, id, q }) {
  const [doc, setDocRaw] = useState(null), [dirty, setDirty] = useState(false), [err, setErr] = useState(null), [problems, setProblems] = useState([]), [note, setNote] = useState(''), [tick, setTick] = useState(0), [busy, setBusy] = useState(false), [view, setView] = useState(q.get('symbol') ? 'chart' : 'build');
  const setDoc = (d, dt = true) => { setDocRaw(d); setDirty(dt); setDraft({ doc: d, dirty: dt }); };
  useEffect(() => { (async () => {
    const draft = getDraft();
    if (id === 'new') { const t = meta.templates.find((x) => x.id === q.get('t')); if (draft?.dirty && !window.confirm(`You have unsaved changes in “${draft.doc.name || 'New strategy'}”. Start another one and lose them?`)) { setDocRaw(draft.doc); setDirty(true); window.history.replaceState(null, '', `#/strategy/${draft.doc.id || 'open'}`); return; } setDoc(t ? { ...clone(t.doc), id: undefined } : BLANK(), false); return; }
    if (draft && (id === 'open' || draft.doc.id === id) && (draft.dirty || id === 'open')) { setDocRaw(draft.doc); setDirty(!!draft.dirty); return; }
    if (id === 'open') { setDoc({ ...clone(meta.templates[0]?.doc || BLANK()), id: undefined }, false); return; }
    try { const s = await api.strategy(id); if (!s?.doc) throw new Error('This strategy does not exist any more.'); if (draft?.dirty && draft.doc.id !== id && !window.confirm(`You have unsaved changes in “${draft.doc.name || 'New strategy'}”. Open “${s.name}” and lose them?`)) { go(`/strategy/${draft.doc.id || 'open'}`); return; } setDoc({ ...s.doc, id }, false); } catch (e) { setErr(String(e.message || e)); }
  })(); }, []); // eslint-disable-line
  useEffect(() => { if (!dirty) return undefined; const f = (e) => { e.preventDefault(); }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, [dirty]);

  // chart
  const [symbol, setSymbol] = useState((q.get('symbol') || 'AAPL').toUpperCase()), [symIn, setSymIn] = useState(symbol), [tf, setTf] = useState('daily'), [range, setRange] = useState('1y'), [on, setOn] = useState(''), [pv, setPv] = useState(null), [pvErr, setPvErr] = useState(null), [loading, setLoading] = useState(false), [open, setOpen] = useState(null), seq = useRef(0);
  const [tall, setTall] = useState(420); useEffect(() => { const f = () => setTall(window.innerWidth <= 920 ? Math.max(300, Math.round(window.innerHeight * 0.48)) : 460); f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const key = useMemo(() => doc && JSON.stringify([doc.side, doc.fill, doc.entry, doc.exit, doc.risk]), [doc]);
  useEffect(() => { if (!key) return undefined; const n = ++seq.current, t = setTimeout(async () => {
    setLoading(true); setPvErr(null);
    try { const v = await api.validate(doc, tf === 'daily' ? undefined : tf); if (n !== seq.current) return; setProblems(v.problems || []);
      const p = await api.preview(symbol, doc, { range, timeframe: tf, day: on || undefined, fill: doc.fill, costModel: 'auto' }); if (n !== seq.current) return; if (p.error) setPvErr('Fix the marked conditions to see the chart.'); else { setPv(p); setOpen(null); }
    } catch (e) { if (n === seq.current) setPvErr(String(e.message || e)); } finally { if (n === seq.current) setLoading(false); }
  }, pv ? 700 : 0); return () => clearTimeout(t); }, [key, symbol, tf, range, on]); // eslint-disable-line

  if (err) return <div className="err card">{err} <a href="#/strategies">Back to your strategies</a></div>;
  if (!doc) return <p className="muted">Loading the strategy…</p>;
  const errors = problems.filter((p) => p.level === 'error'), last = pv?.bars?.at(-1), load = () => { const s = symIn.trim().toUpperCase(); if (s) { setSymbol(s); setSymIn(s); } };
  async function save(then) {
    if (!doc.name?.trim()) { setView('build'); flash('Give the strategy a name first'); document.getElementById('st-name')?.focus(); return; }
    setBusy(true); try { const r = await api.saveStrategy(doc, doc.id, note); const d = { ...doc, id: r.id }; setDoc(d, false); setNote(''); setTick((x) => x + 1); flash(`Saved as version ${r.version}`); if (then) go(then(r.id)); else window.history.replaceState(null, '', `#/strategy/${encodeURIComponent(r.id)}`); } catch (e) { flash(String(e.message || e)); } finally { setBusy(false); }
  }
  async function remove() { if (!window.confirm(`Delete “${doc.name}”? If a test used it, it is put away instead, so the test keeps its record.`)) return; try { const r = await api.deleteStrategy(doc.id); setDraft(null); flash(r.archived ? 'Put away, because tests used it' : 'Deleted'); go('/strategies'); } catch (e) { flash(String(e.message || e)); } }
  const sel = open != null ? pv?.trades[open] : null;
  return (<Ctx.Provider value={{ meta, problems }}>
    <Head title={doc.name || 'New strategy'} back={['#/strategies', 'Strategies']}>{dirty && <span className="muted small">Not saved</span>}</Head>
    <div className="ranges only-phone" role="tablist">{[['build', 'Build'], ['chart', 'Chart'], ['words', 'In words']].map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} className={cls('range', view === k && 'on')} onClick={() => setView(k)}>{l}</button>)}</div>
    <div className={cls('shop', `v-${view}`)}>
      <div className="shop-build">
        <div className="gcard"><div className="nums"><label className="num wide"><span>Name</span><input id="st-name" className="inp" value={doc.name || ''} placeholder="My strategy" onChange={(e) => setDoc({ ...doc, name: e.target.value })} /></label>
          <label className="num wide"><span>Direction</span><select className="sel" value={doc.side} onChange={(e) => setDoc({ ...doc, side: e.target.value })}><option value="long">Long: profit if it goes up</option><option value="short">Short: profit if it goes down</option></select></label></div></div>
        <Group title={doc.side === 'short' ? 'Sell short when' : 'Buy when'} at="entry" group={doc.entry} onChange={(g) => setDoc({ ...doc, entry: g })} />
        <Group title={doc.side === 'short' ? 'Close when' : 'Sell when'} at="exit" exit group={doc.exit} onChange={(g) => setDoc({ ...doc, exit: g })} />
        <Risk risk={doc.risk} onChange={(r) => setDoc({ ...doc, risk: r })} />
        <div className="gcard"><label className="num wide"><span>Price used in tests</span><select className="sel" value={doc.fill === 'live' ? 'close' : doc.fill || 'desk'} onChange={(e) => setDoc({ ...doc, fill: e.target.value })}>{ASSUME.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label><p className="muted small">Only for tests. It never places an order.</p></div>
        {doc.id && <Versions id={doc.id} tick={tick} onOpen={(v) => { setDoc({ ...v.doc, id: doc.id }); flash(`Version ${v.version} is open. Save to make it the newest.`); }} />}
        <div className="linkrow"><button className="linkbtn" onClick={() => { setDoc({ ...clone(doc), id: undefined, name: `${doc.name || 'Strategy'} copy` }); window.history.replaceState(null, '', '#/strategy/open'); flash('This is a copy. Save it to keep it.'); }}>Make a copy</button>{doc.id && <button className="linkbtn neg" onClick={remove}>Delete</button>}</div>
      </div>
      <div className="shop-side">
        <div className="shop-chart gcard">
          <div className="chart-bar"><input className="inp sym" value={symIn} aria-label="Stock symbol" onChange={(e) => setSymIn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} onBlur={load} />
            <div className="ranges">{[['daily', 'Day'], ['15', '15m'], ['5', '5m'], ['1', '1m']].map(([k, l]) => <button key={k} className={cls('range', tf === k && 'on')} aria-pressed={tf === k} onClick={() => setTf(k)}>{l}</button>)}</div>
            {tf === 'daily' ? <select className="sel" value={range} aria-label="How far back" onChange={(e) => setRange(e.target.value)}>{[['6mo', '6 months'], ['1y', '1 year'], ['2y', '2 years'], ['5y', '5 years']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> : <input className="inp" type="date" aria-label="Day" value={on || pv?.day || ''} onChange={(e) => setOn(e.target.value)} />}</div>
          {pvErr && <div className="prob error">{pvErr}</div>}{(pv?.notes || []).map((n) => <div key={n.message} className="prob warning">{n.message}</div>)}
          {pv ? <CandleChart bars={pv.bars} overlays={pv.overlays} trades={pv.trades} height={tall} intraday={pv.timeframe !== 'daily'} focus={sel ? { index: pv.bars.findIndex((b) => b.t === sel.entry_ts), label: 'Entry' } : null} initialCount={sel ? 60 : 0} /> : <p className="muted" style={{ height: tall }}>{loading ? 'Loading the chart…' : ''}</p>}
          {pv && <p className="muted small">{pv.symbol} {last ? fmt(last.c) : ''} · {TF[pv.timeframe]}{pv.day ? `, ${pv.day}` : ''} · {pv.provider}. {pv.trades.length ? `It would have traded ${pv.trades.length} time${pv.trades.length === 1 ? '' : 's'} here.` : 'It would not have traded here.'}{loading ? ' Updating…' : ''}</p>}
          {pv?.trades.length > 0 && <div className="rows short">{pv.trades.map((t, i) => ({ t, i })).reverse().map(({ t, i }) => <button key={i} className={cls('row trow', open === i && 'on')} onClick={() => setOpen(open === i ? null : i)}><span>{new Date(t.entry_ts * 1000).toLocaleString('en-GB', { timeZone: 'America/New_York', day: 'numeric', month: 'short', ...(pv.timeframe === 'daily' ? { year: '2-digit' } : { hour: '2-digit', minute: '2-digit' }) })}</span><span>{fmt(t.entry)} → {fmt(t.exit)}</span><b className={t.ret > 0 ? 'pos' : 'neg'}>{pct(t.ret)}</b><span className="muted">{t.r == null ? '' : `${signed(t.r, 1)} R`}</span></button>)}</div>}
          {sel && <div className="why"><b>Why it bought</b><Checks tree={sel.conditions} meta={meta} /></div>}
        </div>
        <div className="shop-words gcard"><b>In words</b><dl className="words">{sayStrategy(doc, meta).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {problems.length > 0 && <div>{[...new Set(problems.map((p) => p.message))].map((m) => <div key={m} className={cls('prob', problems.find((p) => p.message === m).level)}>{m}</div>)}</div>}</div>
      </div>
    </div>
    <div className="actbar">{doc.id && dirty && <input className="inp" placeholder="What did you change? (optional)" aria-label="What did you change?" value={note} onChange={(e) => setNote(e.target.value)} />}
      <button className="btn" disabled={busy || errors.length > 0 || (!dirty && !!doc.id)} onClick={() => save()}>{doc.id ? (dirty ? 'Save new version' : 'Saved') : 'Save'}</button>
      <button className="btn primary" disabled={busy || errors.length > 0} onClick={() => (dirty || !doc.id ? save((x) => `/test?strategy=${encodeURIComponent(x)}`) : go(`/test?strategy=${encodeURIComponent(doc.id)}`))}>{dirty || !doc.id ? 'Save and test' : 'Test it'}</button>
      {errors.length > 0 && <span className="neg small">{errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`}</span>}</div>
  </Ctx.Provider>);
}
