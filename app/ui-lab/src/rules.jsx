// The strategy builder: conditions inside groups inside groups, to any depth. It writes the
// exact document the engine tests, and offers everything the engine can do; the choices and
// limits come from the server's list, not from here.
import React, { createContext, useContext, useState } from 'react';
import { cls } from './lib.js';
import Sheet from './sheet.jsx';
import { sayValue, sayRule, sayGroup, nameOf } from '../../ui-shared/say.js';

export const Ctx = createContext({ meta: null, problems: [] });
const useMeta = () => useContext(Ctx).meta;
const clone = (x) => JSON.parse(JSON.stringify(x));
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
// the problems that belong to this exact place (and to its fields, unless a card below shows them)
function Problems({ at, deep = false }) {
  const { problems } = useContext(Ctx), l = problems.filter((p) => p.path === at || (deep && p.path.startsWith(at + '.')));
  return [...new Map(l.map((p) => [p.message, p])).values()].map((p) => <div key={p.message} className={cls('prob', p.level)} role="status">{p.message}</div>);
}
// Text while typing, a number once it is one: “-”, “0.” and an empty box must survive typing.
export function Num({ value, onChange, label, step = 'any', min, max, placeholder, blank }) {
  const [t, setT] = useState(null), v = t ?? (value ?? '');
  return <label className="num"><span>{label}</span><input className="inp" type="number" inputMode="decimal" step={step} min={min} max={max} placeholder={placeholder} value={v}
    onChange={(e) => { setT(e.target.value); if (e.target.value === '') onChange(blank ? undefined : ''); else if (Number.isFinite(+e.target.value)) onChange(+e.target.value); }} onBlur={() => setT(null)} /></label>;
}
export const Pick = ({ label, value, onChange, options }) => <label className="num wide"><span>{label}</span><select className="sel" value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;

const GROUP_NAMES = { ma: 'Moving averages', osc: 'Momentum', vwap: 'VWAP', volatility: 'Volatility', extremes: 'Highs and lows', levels: 'Day levels', pivots: 'Pivots', structure: 'Structure', candle: 'Candle shape', trend: 'Trend', volume: 'Volume' };
function Indicator({ op, onChange }) {
  const meta = useMeta(), [q, setQ] = useState(''), [open, setOpen] = useState(!op.name), p = meta.primitives.find((x) => x.name === op.name || x.key === op.name), set = (o) => onChange(strip({ ...op, ...o }));
  const list = meta.primitives.filter((x) => x.group !== 'futures').filter((x) => !q || `${x.name} ${nameOf(x.name)} ${x.desc} ${GROUP_NAMES[x.group] || ''}`.toLowerCase().includes(q.toLowerCase()));
  if (open || !p) return (
    <div className="ind-list"><input className="inp" placeholder="Search indicators" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search indicators" />
      {[...new Set(list.map((x) => x.group))].map((g) => <div key={g}><h5>{GROUP_NAMES[g] || g}</h5>{list.filter((x) => x.group === g).map((x) => <button key={x.name} className={cls('ind', x.name === p?.name && 'on')} onClick={() => { onChange(strip({ kind: 'primitive', name: x.name, params: {}, offset: op.offset, hold: op.hold })); setOpen(false); }}><b>{nameOf(x.name)}</b><small>{x.desc}</small></button>)}</div>)}
      {!list.length && <p className="muted">No indicator has that name.</p>}</div>);
  return (
    <div className="ind-set">
      <button className="ind on" onClick={() => setOpen(true)}><b>{nameOf(p.name)}</b><small>{p.desc} Tap to change.</small></button>
      <div className="nums">
        {p.lines && <Pick label="Line" value={op.sub || p.lines[0]} onChange={(v) => set({ sub: v })} options={p.lines.map((x) => [x, x.replace(/_/g, ' ')])} />}
        {p.inputs === 'source' && <Pick label="Of" value={op.source || 'close'} onChange={(v) => set({ source: v })} options={meta.sources.map((s) => [s, s])} />}
        {p.params.map((x) => (x.kind === 'int' || x.kind === 'float' ? <Num key={x.name} label={x.name.replace(/_/g, ' ')} min={x.min} max={x.max} step={x.kind === 'int' ? 1 : 'any'} value={op.params?.[x.name] ?? x.default} onChange={(v) => set({ params: { ...op.params, [x.name]: v } })} />
          : <label key={x.name} className="num"><span>{x.name.replace(/_/g, ' ')}</span><input className="inp" value={op.params?.[x.name] ?? x.default ?? ''} onChange={(e) => set({ params: { ...op.params, [x.name]: e.target.value } })} /></label>))}
      </div>
    </div>);
}

// One value: a price, an indicator, a number, a sum of two values, or (when selling) the trade itself.
function Value({ op, onChange, exit, depth = 0 }) {
  const meta = useMeta(), set = (o) => onChange(strip({ ...op, ...o }));
  const kinds = [['price', 'Price'], ['primitive', 'Indicator'], ['const', 'Number'], ...(depth < 3 ? [['expr', 'Maths']] : []), ...(exit ? [['trade', 'This trade']] : [])];
  const start = (k) => ({ price: { kind: 'price', source: 'close' }, const: { kind: 'const', value: 0 }, trade: { kind: 'trade', field: 'pnl_pct' }, primitive: { kind: 'primitive', name: '', params: {} }, expr: { kind: 'expr', operator: 'mul', left: op.kind === 'expr' ? { kind: 'price', source: 'close' } : clone(op), right: { kind: 'const', value: 1 } } }[k]);
  return (
    <div className="value">
      <div className="ranges wrap" role="group" aria-label="Kind of value">{kinds.map(([k, l]) => <button key={k} className={cls('range', op.kind === k && 'on')} aria-pressed={op.kind === k} onClick={() => op.kind !== k && onChange(start(k))}>{l}</button>)}</div>
      {op.kind === 'price' && <div className="nums"><Pick label="Price" value={op.source} onChange={(v) => set({ source: v })} options={meta.sources.map((s) => [s, s])} /></div>}
      {op.kind === 'const' && <div className="nums"><Num label="Number" value={op.value} onChange={(v) => set({ value: v })} /></div>}
      {op.kind === 'trade' && <div className="nums"><Pick label="Value" value={op.field} onChange={(v) => set({ field: v })} options={meta.tradeFields.map((f) => [f.id, f.label])} /></div>}
      {op.kind === 'primitive' && <Indicator op={op} onChange={onChange} />}
      {op.kind === 'expr' && <div className="expr"><Value op={op.left} depth={depth + 1} exit={exit} onChange={(v) => set({ left: v })} />
        <div className="ranges" role="group" aria-label="Maths">{meta.maths.map((m) => <button key={m.id} className={cls('range', op.operator === m.id && 'on')} aria-pressed={op.operator === m.id} onClick={() => set({ operator: m.id })}>{m.label}</button>)}</div>
        <Value op={op.right} depth={depth + 1} exit={exit} onChange={(v) => set({ right: v })} /></div>}
      {op.kind !== 'const' && op.kind !== 'trade' && <details className="more" open={!!(+op.offset || op.hold)}><summary>Older value</summary><div className="nums"><Num label="Candles ago" min={0} step={1} value={op.offset ?? 0} onChange={(v) => set({ offset: v || undefined })} /></div>
        <label className="chk"><input type="checkbox" checked={!!op.hold} onChange={(e) => set({ hold: e.target.checked || undefined })} /> When it has no value on a candle, use the last one</label></details>}
    </div>);
}
function ValueButton({ op, onChange, exit, title, at }) {
  const meta = useMeta(), [open, setOpen] = useState(false), { problems } = useContext(Ctx), bad = problems.some((p) => p.level === 'error' && (p.path === at || p.path.startsWith(at + '.')));
  return <><button className={cls('valbtn', bad && 'bad')} onClick={() => setOpen(true)} aria-label={`${title}: ${sayValue(op, meta)}. Change`}>{sayValue(op, meta)}</button>
    {open && <Sheet title={title} onClose={() => setOpen(false)}><p className="sheet-now">{sayValue(op, meta)}</p><Value op={op || { kind: 'price', source: 'close' }} onChange={onChange} exit={exit} /></Sheet>}</>;
}

const Tools = ({ i, count, onMove, onCopy, onRemove, what }) => <span className="tools">
  <button className="x" onClick={() => onMove(-1)} disabled={i === 0} aria-label={`Move ${what} up`}>↑</button><button className="x" onClick={() => onMove(1)} disabled={i === count - 1} aria-label={`Move ${what} down`}>↓</button>
  <button className="x" onClick={onCopy} aria-label={`Copy ${what}`} title="Copy">⧉</button><button className="x" onClick={onRemove} aria-label={`Delete ${what}`} title="Delete">✕</button></span>;

function Rule({ rule, onChange, exit, at, tools }) {
  const meta = useMeta(), def = meta.operators.find((o) => o.op === rule.op) || {}, set = (o) => onChange(strip({ ...rule, ...o })), bounce = /^bounce/.test(rule.op);
  const timed = !!(+rule.for_bars || +rule.within_bars || +rule.offset);
  return (
    <div className="rcard">
      <div className="rline">
        <ValueButton title="First value" at={`${at}.left`} op={rule.left} exit={exit} onChange={(v) => set({ left: v })} />
        <select className="sel op-sel" aria-label="Comparison" value={rule.op} onChange={(e) => { const s = meta.operators.find((o) => o.op === e.target.value); set({ op: e.target.value, right: s?.solo ? undefined : rule.right || { kind: 'const', value: 0 }, pct: s?.pct ? rule.pct ?? 1 : undefined }); }}>{meta.operators.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}</select>
        {!def.solo && <ValueButton title="Second value" at={`${at}.right`} op={rule.right} exit={exit} onChange={(v) => set({ right: v })} />}
        {def.pct && <Num label="By at least %" min={0} value={rule.pct ?? 0} onChange={(v) => set({ pct: v })} />}
        {def.solo && <Num label="Over candles" min={1} step={1} value={rule.lookback ?? 12} onChange={(v) => set({ lookback: v })} />}
      </div>
      <Problems at={at} deep />
      <div className="rfoot"><details className="more"><summary>{timed ? 'Timing ●' : 'Timing and details'}</summary>
        <div className="nums">
          {def.solo && <><Num label="Move at least %" min={0} value={rule.min_pct ?? 0} onChange={(v) => set({ min_pct: v || undefined })} /><Num label="Share of steps that way (0 to 1)" min={0} max={1} value={rule.consistency ?? 0.75} onChange={(v) => set({ consistency: v })} /></>}
          {bounce && <Num label="How close, in %" min={0} value={rule.tol_pct ?? 0.15} onChange={(v) => set({ tol_pct: v })} />}
          <Num label="True for candles in a row" min={0} step={1} value={rule.for_bars ?? 0} onChange={(v) => set({ for_bars: v || undefined })} />
          <Num label="True once in the last candles" min={0} step={1} value={rule.within_bars ?? 0} onChange={(v) => set({ within_bars: v || undefined })} />
          <Num label="True this many candles ago" min={0} step={1} value={rule.offset ?? 0} onChange={(v) => set({ offset: v || undefined })} />
        </div></details>{tools}</div>
    </div>);
}

const LOGIC = { AND: 'All of these', OR: 'Any of these', ATLEAST: 'At least some of these', THEN: 'One after another' }, JOIN = { AND: 'and', OR: 'or', ATLEAST: '·', THEN: 'then' };
export function Group({ group, onChange, exit, at, title, tools, depth = 0 }) {
  const meta = useMeta(), [shut, setShut] = useState(false), g = group || { logic: 'AND', rules: [] }, rules = g.rules || [], put = (r) => onChange({ ...g, rules: r });
  const add = (r) => { put([...rules, r]); setShut(false); }, fresh = () => ({ left: { kind: 'price', source: 'close' }, op: 'gt', right: { kind: 'primitive', name: 'sma', params: { length: 20 } } });
  const toolsFor = (i, what) => <Tools i={i} count={rules.length} what={what} onMove={(d) => { const r = rules.slice(); [r[i], r[i + d]] = [r[i + d], r[i]]; put(r); }} onCopy={() => put([...rules.slice(0, i + 1), clone(rules[i]), ...rules.slice(i + 1)])} onRemove={() => put(rules.filter((_, k) => k !== i))} />;
  return (
    <section className={cls('gcard', depth && 'inner')}>
      <div className="ghead"><button className="gtoggle" aria-expanded={!shut} onClick={() => setShut(!shut)}>{shut ? '▸' : '▾'} {title || 'Group'}</button>{tools}</div>
      {shut ? <p className="muted small">{sayGroup(g, meta) || 'No conditions yet.'}</p> : <>
        {(rules.length > 1 || g.logic === 'ATLEAST' || g.logic === 'THEN' || depth > 0) && <div className="nums"><Pick label="True when" value={g.logic || 'AND'} onChange={(v) => onChange(strip({ ...g, logic: v, k: v === 'ATLEAST' ? g.k || 1 : undefined, window: v === 'THEN' ? g.window || 10 : undefined }))} options={meta.groups.map((l) => [l, LOGIC[l] || l])} />
          {g.logic === 'ATLEAST' && <Num label="How many" min={1} step={1} value={g.k ?? 1} onChange={(v) => onChange({ ...g, k: v })} />}{g.logic === 'THEN' && <Num label="Within candles" min={1} step={1} value={g.window ?? 10} onChange={(v) => onChange({ ...g, window: v })} />}</div>}
        <Problems at={at} /><Problems at={`${at}.k`} /><Problems at={`${at}.window`} />
        {rules.map((r, i) => <React.Fragment key={i}>{i > 0 && <div className="joiner">{JOIN[g.logic || 'AND']}</div>}
          {r.logic ? <Group depth={depth + 1} title={`Group ${i + 1}`} group={r} exit={exit} at={`${at}.rules.${i}`} onChange={(x) => put(rules.map((y, k) => (k === i ? x : y)))} tools={toolsFor(i, `group ${i + 1}`)} />
            : <Rule rule={r} exit={exit} at={`${at}.rules.${i}`} onChange={(x) => put(rules.map((y, k) => (k === i ? x : y)))} tools={toolsFor(i, `condition ${i + 1}`)} />}</React.Fragment>)}
        <div className="gadd"><button className="add" onClick={() => add(fresh())}>＋ Condition</button><button className="add" onClick={() => add({ logic: g.logic === 'OR' ? 'AND' : 'OR', rules: [fresh()] })}>＋ Group</button></div></>}
    </section>);
}

const LEVELS = [['pct', 'Percent'], ['atr', 'ATR (normal daily range)'], ['points', 'Dollars']];
export function Risk({ risk, onChange }) {
  const r = risk || {}, s = r.sl, meta = useMeta(), set = (o) => onChange(strip({ ...r, ...o })), [pick, setPick] = useState(false);
  const targets = r.targets?.length ? r.targets : r.tp ? [{ fraction: 1, tp: r.tp }] : [], putT = (t) => onChange(strip({ ...r, tp: undefined, targets: t })), left = Math.max(0, +(1 - targets.reduce((a, t) => a + (+t.fraction || 0), 0)).toFixed(4));
  const anchor = { kind: 'primitive', name: s?.anchor, source: s?.source, params: s?.params, sub: s?.sub };
  return (<>
    <section className="gcard"><div className="ghead"><b>Stop</b></div>
      <div className="nums"><Pick label="Kind" value={s ? s.type : 'none'} onChange={(v) => set({ sl: v === 'none' ? null : v === 'prim' ? { type: 'prim', anchor: 'sma', params: { length: 20 } } : { type: v, value: s?.value ?? (v === 'pct' ? 8 : 2) } })} options={[['none', 'No stop'], ...LEVELS, ['prim', 'At an indicator']]} />
        {s && s.type !== 'prim' && <Num label="Distance" min={0} value={s.value} onChange={(v) => set({ sl: { ...s, value: v } })} />}</div>
      {s?.type === 'prim' && <><button className="valbtn" onClick={() => setPick(true)}>{sayValue(anchor, meta)}</button><label className="chk"><input type="checkbox" checked={!!s.freeze} onChange={(e) => set({ sl: strip({ ...s, freeze: e.target.checked || undefined }) })} /> Keep the stop where it was at entry</label>
        {pick && <Sheet title="Stop at" onClose={() => setPick(false)}><Indicator op={anchor} onChange={(o) => set({ sl: strip({ type: 'prim', anchor: o.name, source: o.source, params: o.params, sub: o.sub, freeze: s.freeze }) })} /></Sheet>}</>}
      <Problems at="risk.sl" deep />
      <details className="more" open={r.max_stop_pct != null || r.min_stop_pct != null}><summary>Skip trades with a bad stop</summary><div className="nums"><Num label="Stop closer than %" min={0} blank value={r.min_stop_pct} onChange={(v) => set({ min_stop_pct: v })} /><Num label="Stop further than %" min={0} blank value={r.max_stop_pct} onChange={(v) => set({ max_stop_pct: v })} /></div></details><Problems at="risk.min_stop_pct" /><Problems at="risk.max_stop_pct" /></section>
    <section className="gcard"><div className="ghead"><b>Targets</b></div>
      {targets.map((t, i) => { const kind = t.r_multiple != null ? 'r' : t.tp?.type || 'pct', put = (x) => putT(targets.map((y, k) => (k === i ? x : y))); return <div key={i} className="rcard"><div className="nums">
        <Num label="Sell %" min={1} max={100} value={Math.round(t.fraction * 1000) / 10} onChange={(v) => put({ ...t, fraction: v === '' ? '' : v / 100 })} />
        <Pick label="At" value={kind} onChange={(v) => put(v === 'r' ? { fraction: t.fraction, r_multiple: 2 } : { fraction: t.fraction, tp: { type: v, value: t.tp?.value ?? 5 } })} options={[['r', 'Times the risk (R)'], ...LEVELS]} />
        <Num label={kind === 'r' ? 'R' : 'Distance'} min={0} value={kind === 'r' ? t.r_multiple : t.tp?.value} onChange={(v) => put(kind === 'r' ? { ...t, r_multiple: v } : { ...t, tp: { ...t.tp, value: v } })} />
        <button className="x" onClick={() => putT(targets.filter((_, k) => k !== i))} aria-label={`Delete target ${i + 1}`}>✕</button></div><Problems at={`risk.targets.${i}`} deep /></div>; })}
      <Problems at="risk.targets" /><Problems at="risk.tp" deep />
      {targets.length > 0 && left > 0 && <p className="muted small">The other {Math.round(left * 100)}% is sold by the exit conditions, the stop or the end.</p>}
      {left > 0 && <button className="add" onClick={() => putT([...targets, s ? { fraction: left, r_multiple: 2 } : { fraction: left, tp: { type: 'pct', value: 10 } }])}>＋ Target</button>}</section>
    <section className="gcard"><details className="more" open={!!(r.cooldown_bars || r.min_hold_bars || r.max_entries_per_day || r.entry_mode === 'status')}><summary>More rules</summary><div className="nums">
      <Pick label="Buy" value={r.entry_mode || 'edge'} onChange={(v) => set({ entry_mode: v })} options={[['edge', 'Only when the conditions first become true'], ['status', 'Any time they are true']]} />
      <Num label="Wait candles after selling" min={0} step={1} value={r.cooldown_bars ?? 0} onChange={(v) => set({ cooldown_bars: v || undefined })} /><Num label="Hold at least candles" min={0} step={1} value={r.min_hold_bars ?? 0} onChange={(v) => set({ min_hold_bars: v || undefined })} /><Num label="Most entries a day" min={1} step={1} blank placeholder="no limit" value={r.max_entries_per_day} onChange={(v) => set({ max_entries_per_day: v })} />
      <Pick label="If one candle touches both" value={r.stop_first === false ? 'target' : 'stop'} onChange={(v) => set({ stop_first: v === 'target' ? false : undefined })} options={[['stop', 'Count the stop first (safe)'], ['target', 'Count the target first (hopeful)']]} /></div></details>
      {['cooldown_bars', 'min_hold_bars', 'max_entries_per_day', 'entry_mode'].map((k) => <Problems key={k} at={`risk.${k}`} />)}</section>
  </>);
}

// Each condition of a signal with the values it compared.
const show = (x) => (x == null ? 'no value' : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('en-US') : (+x).toFixed(2));
export function Checks({ tree, meta, depth = 0 }) {
  if (!tree) return null;
  return <ul className={cls('checks', depth && 'in')}>{(tree.rules || []).map((r, i) => (r.logic ? <li key={i} className={r.met ? 'yes' : 'no'}><b>{r.met ? '✓' : '✗'}</b> {LOGIC[r.logic]}<Checks tree={r} meta={meta} depth={depth + 1} /></li>
    : <li key={i} className={r.unknown ? 'unk' : r.met ? 'yes' : 'no'}><b aria-label={r.unknown ? 'not known' : r.met ? 'met' : 'not met'}>{r.unknown ? '?' : r.met ? '✓' : '✗'}</b> {sayRule(r.rule, meta)} <small>{r.right == null ? show(r.left) : `${show(r.left)} against ${show(r.right)}`}</small></li>))}</ul>;
}
