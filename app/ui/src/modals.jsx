import React, { useState } from 'react';
import { fmt, money, signed, fmtDate, price, ASSETS, slippage } from './lib.js';
import { pointValue, productOf, usualFees } from '../../core/futures.mjs';
import { marketOf } from '../../core/futuresMarkets.mjs';

const nyTime = sec => new Date(sec * 1000).toLocaleString('en-GB', { timeZone: 'America/New_York', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const px = (v, lt = 2) => '$' + fmt(v, v < 10 ? 4 : lt);

const REASONS = ['', 'Stop', 'Target', 'Exit conditions', 'End of day', 'My own decision', 'News', 'Mistake'];
const linkOf = b => (b ? { playbook: { id: b.id, name: b.name }, strategy: { id: b.config.strategy.id, name: b.config.strategy.name, version: b.config.strategy.version }, screener: { id: b.config.screener.id, name: b.config.screener.name } } : null);
const BookPick = ({ books, value, name, onChange }) => <select value={value || ''} onChange={e => onChange(e.target.value)}><option value="">None</option>{value && !books.some(b => b.id === value) && <option value={value}>{name || value}</option>}{books.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>;

// The plan beside what really happened. Plan prices come from the strategy, never from a broker.
function PlanCompare({ t }) {
  const l = t.links, p = l?.plan, slip = slippage(t), rows = p ? [['Entry', p.reference, t.entry, slip == null ? '' : `${fmt(Math.abs(slip), 2)}% ${slip > 0 ? 'worse' : 'better'}`], ['Stop', p.stop, t.stop, ''], ['Target', p.targets?.[0]?.price, t.target, '']] : [];
  return <div className="linkcard"><b>{l.playbook ? <a href={`/lab/#/playbook/${encodeURIComponent(l.playbook.id)}`}>{l.playbook.name}</a> : 'Based on'}</b>
    <p className="muted">{[l.strategy && `Strategy ${l.strategy.name}${l.strategy.version ? `, version ${l.strategy.version}` : ''}`, l.screener && `found by ${l.screener.name}${l.event ? ` on ${l.event.split('|')[0]}` : ''}`].filter(Boolean).join(' · ')}</p>
    {rows.length > 0 && <table className="table"><thead><tr><th></th><th>Plan</th><th>Real</th><th></th></tr></thead><tbody>{rows.map(([k, a, b, c]) => <tr key={k}><td>{k}</td><td className="n">{a == null ? '—' : price(t.assetType, a)}</td><td className="n">{b == null ? '—' : price(t.assetType, b)}</td><td>{c}</td></tr>)}</tbody></table>}</div>;
}

/* ---------------------------------------------------- trade detail (view + edit) */
export function TradeDetailModal({ trade: t, setups, books = [], onClose, onSave }) {
  const [tab, setTab] = useState('Overview');
  const [f, setF] = useState({ setup: t.setup, adherence: t.adherence || 'Unknown', emotions: t.emotions || 'Focused', stop: t.stop ?? '', target: t.target ?? '', fees: t.fees ?? 0, notes: t.notes || '', exit: t.exit ?? '', entryTime: t.entryTime || '', exitDate: t.exitDate || '', exitTime: t.exitTime || '', exitReason: t.exitReason || '', links: t.links });
  const open = t.status === 'Open', future = t.assetType === 'future', market = future ? marketOf(productOf(t.symbol)) : null, p = v => price(t.assetType, v);
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));

  return (
    <div className="modalback" onClick={e => { if (e.target.classList.contains('modalback')) onClose(); }}>
      <div className="modal">
        <div className="modalhead"><div><div className="mk">Trade record · {t.id}</div><h3>{t.symbol} · {t.side}</h3></div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="detailhero">
          <div><div className="muted" style={{ fontSize: 'var(--fs-sm)' }}>{fmtDate(t.date)}{t.duration != null ? ` · ${t.duration >= 1440 ? `${fmt(t.duration / 1440, 1)} days` : `${t.duration} min`}` : ''}{open ? ' · Open position' : ''} · {ASSETS[t.assetType]}</div>
            <h2>{t.symbol} <span className="chip">{t.setup}</span></h2>
            <div className="muted" style={{ fontSize: 'var(--fs-sm)' }}>{t.account} · {t.source}</div></div>
          <div style={{ textAlign: 'right' }}>
            <div className={'bigpnl ' + (open ? 'neutral' : t.net >= 0 ? 'positive' : 'negative')}>{open ? 'Open' : money(t.net)}</div>
            <div className="stat-f">{open ? 'Quote unavailable' : (t.tags.includes('fees missing') ? 'Before fees: not known yet · ' : 'Net after ' + money(t.fees) + ' fees · ') + (t.movePct === null ? '' : signed(t.movePct, v => fmt(v, 2) + '% move'))}</div></div>
        </div>
        <div className="detailstats">
          <div className="detailstat"><small>Gross P&L</small><b className={t.gross >= 0 ? 'positive' : 'negative'}>{open ? '—' : money(t.gross)}</b></div>
          <div className="detailstat"><small>Realized R</small><b>{t.r == null ? (open ? '—' : 'Needs stop') : fmt(t.r, 2) + 'R'}</b></div>
          <div className="detailstat"><small>Initial risk</small><b>{t.initialRisk ? money(t.initialRisk) : '—'}</b></div>
          <div className="detailstat"><small>{future ? 'Contracts' : 'Quantity'}</small><b>{future ? `${Number(t.qty)} · $${Number(t.mult).toLocaleString('en-US')} a point` : fmt(t.qty, t.qty < 10 ? 3 : 0) + (t.mult > 1 ? ' × ' + t.mult : '')}</b></div>
          <div className="detailstat"><small>Entry avg</small><b>{p(t.entry)}</b></div>
          <div className="detailstat"><small>Exit avg</small><b>{open ? '—' : p(t.exit)}</b></div>
        </div>
        <div className="tabs">{['Overview', 'Edit', 'Entry snapshot', 'Executions', 'History'].map(x =>
          <button key={x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>{x}</button>)}</div>
        <div className="modalbody">
          {tab === 'Overview' && (<>
            {t.links && <PlanCompare t={t} />}
            <div className="kv">
              <div><small>Recorded (UTC)</small><b className="n">{t.createdAt}</b></div>
              <div><small>Last updated (UTC)</small><b className="n">{t.updatedAt}</b></div>
              <div><small>Bought or sold short</small><b className="n">{t.date}{t.entryTime ? ` ${t.entryTime}` : ''}</b></div>
              <div><small>Closed</small><b className="n">{open ? 'Still open' : t.exitDate ? `${t.exitDate}${t.exitTime ? ` ${t.exitTime}` : ''}` : 'Date not recorded'}</b></div>
              {t.exitReason && <div><small>Why it was closed</small><b>{t.exitReason}</b></div>}
              <div><small>Side</small><b>{t.side}</b></div>
              <div><small>Status</small><b>{t.status}</b></div>
              <div><small>Stop loss</small><b className="n">{t.stop ? p(t.stop) : '—'}</b></div>
              <div><small>Target</small><b className="n">{t.target ? p(t.target) : '—'}</b></div>
              <div><small>Planned reward:risk</small><b className="n">{t.plannedRR ? t.plannedRR.toFixed(1) + ':1' : '—'}</b></div>
              <div><small>Fees</small><b className="n">{t.tags.includes('fees missing') ? 'Not known' : money(t.fees)}</b></div>
            </div>
            {market && <p style={{ marginTop: 16 }}><a className="btn ghost small" href={`/radar/?market=${market.key}`} target="_blank" rel="noreferrer">📈 Open {market.name} in Radar</a></p>}
            {!future && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}><a className="btn ghost small" href={`/lab/?symbol=${encodeURIComponent(t.symbol)}`} target="_blank" rel="noreferrer">📈 Open {t.symbol} in the Lab</a><span className="roflag">qp chart</span></div>}
            <div className="notice" style={{ marginTop: 14 }}><b>Provenance:</b> source — {t.source || 'manual'}. An entry-time snapshot and MAE/MFE need verified intraday bars and aren't captured yet — they show as unknown, never inferred.</div>
          </>)}
          {tab === 'Edit' && (<>
            <p className="stat-f">{open ? 'To close this trade, enter its exit price and save.' : 'Clear the exit price to re-open the trade.'}</p>
            <div className="formgrid" style={{ marginTop: 10 }}>
              <div className="field"><label>Setup</label><select value={f.setup} onChange={e => set('setup', e.target.value)}>{setups.map(s => <option key={s}>{s}</option>)}</select></div>
              <div className="field"><label>Rule adherence</label><select value={f.adherence} onChange={e => set('adherence', e.target.value)}>{['Good', 'Average', 'Poor', 'Unknown'].map(x => <option key={x}>{x}</option>)}</select></div>
              <div className="field"><label>Exit price <span className="muted">(blank = open)</span></label><input type="number" step="any" min="0" value={f.exit} onChange={e => set('exit', e.target.value)} /></div>
              {f.exit !== '' && <><div className="field"><label>Exit date</label><input type="date" min={t.date} value={f.exitDate} onChange={e => set('exitDate', e.target.value)} /></div>
              <div className="field"><label>Exit time</label><input type="time" value={f.exitTime} onChange={e => set('exitTime', e.target.value)} /></div>
              <div className="field"><label>Why you closed it</label><select value={f.exitReason} onChange={e => set('exitReason', e.target.value)}>{REASONS.map(x => <option key={x} value={x}>{x || 'Not said'}</option>)}</select></div></>}
              <div className="field"><label>Entry time</label><input type="time" value={f.entryTime} onChange={e => set('entryTime', e.target.value)} /></div>
              {(books.length > 0 || f.links?.playbook) && <div className="field"><label>Playbook</label><BookPick books={books} value={f.links?.playbook?.id} name={f.links?.playbook?.name} onChange={id => set('links', id === t.links?.playbook?.id ? t.links : linkOf(books.find(b => b.id === id)))} /></div>}
              <div className="field"><label>Stop</label><input type="number" step=".0001" value={f.stop} onChange={e => set('stop', e.target.value)} /></div>
              <div className="field"><label>Target</label><input type="number" step=".0001" value={f.target} onChange={e => set('target', e.target.value)} /></div>
              <div className="field"><label>Fees</label><input type="number" step=".01" value={f.fees} onChange={e => set('fees', e.target.value)} /></div>
              <div className="field"><label>Emotional state</label><select value={f.emotions} onChange={e => set('emotions', e.target.value)}>{['Focused', 'Confident', 'Anxious', 'FOMO', 'Frustrated', 'Tired', 'Unknown'].map(x => <option key={x}>{x}</option>)}</select></div>
            </div>
            <div className="field full" style={{ marginTop: 12 }}><label>Notes</label><textarea value={f.notes} onChange={e => set('notes', e.target.value)} /></div>
            <button className="btn primary" style={{ marginTop: 12 }} onClick={() => onSave(t.id, f)}>Save changes</button>
          </>)}
          {tab === 'Entry snapshot' && <div className="empty"><b>No entry-time snapshot yet</b>Capturing the price structure and market state as known at the entry minute needs verified intraday bars, which aren't wired in yet. When they are, MAE and MFE are measured between entry and exit — never inferred.</div>}
          {tab === 'Executions' && t.fills && <div className="tablewrap"><table className="table"><thead><tr><th>Bought (New York)</th><th>Price</th><th>Sold (New York)</th><th>Price</th><th>Contracts</th><th>Result</th></tr></thead><tbody>{t.fills.map(([key, qty, buy, sell, tb, ts, pnl]) => <tr key={key}><td className="n">{nyTime(tb)}</td><td className="n">{p(buy)}</td><td className="n">{nyTime(ts)}</td><td className="n">{p(sell)}</td><td className="n">{qty}</td><td className={'n ' + (pnl >= 0 ? 'positive' : 'negative')}>{money(pnl)}</td></tr>)}</tbody></table></div>}
          {tab === 'Executions' && !t.fills && <div className="empty"><b>One buy, one sell</b>The single fills are kept only for trades that came from Tradovate’s file.</div>}
          {tab === 'History' && (<><div className="kv">
            <div><small>Created</small><b className="n">{t.createdAt}</b></div>
            <div><small>Updated</small><b className="n">{t.updatedAt}</b></div>
            <div><small>Source</small><b>{t.source}</b></div>
            <div><small>Import batch</small><b className="n">{t.batch || '—'}</b></div>
          </div><p className="muted" style={{ fontSize: 'var(--fs-sm)', marginTop: 10 }}>A production audit history needs persisted, immutable change events. This preview stores the trade's created/updated stamps.</p></>)}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ new trade */
const KINDS = [['stock', 'Stock'], ['future', 'Futures'], ['other', 'Other']], LAST = 'journal-last-kind';
const lastKind = () => { try { return localStorage.getItem(LAST) === 'future' ? 'future' : 'stock'; } catch { return 'stock'; } };
const plain = v => new Intl.NumberFormat('en-US', { maximumFractionDigits: 7 }).format(v);
// What one point of a futures contract is worth, and the trade worked out in front of the trader: points × contracts × dollars a point
function PointOf({ symbol }) {
  const worth = pointValue(symbol);
  return <p className="fieldhint">{worth ? `1 point of ${productOf(symbol)} is $${plain(worth)} for one contract.` : `${symbol ? `${symbol.toUpperCase()} is not known. ` : ''}Write the contract as your broker does, for example MESH7.`}</p>;
}
function SumOf({ f }) {
  const worth = pointValue(f.symbol), n = Number(f.qty), points = (f.exit - f.entry) * (f.side === 'Short' ? -1 : 1); if (!worth || f.entry === '' || f.exit === '' || !(n > 0)) return null;
  return <p className="fieldhint sum">{points < 0 ? '−' : ''}{plain(Math.abs(points))} points × {plain(n)} × ${plain(worth)} = <b className={points < 0 ? 'negative' : 'positive'}>{signed(points * n * worth, money)}</b> before fees</p>;
}
export function NewTradeModal({ setups, books = [], start, onClose, onAdd }) {
  const [f, setF] = useState({ symbol: start?.symbol || '', side: start?.side || 'Long', assetType: start ? 'stock' : lastKind(), qty: '', entry: '', exit: '', stop: '', target: '', fees: '', date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), entryTime: '', exitDate: '', exitTime: '', exitReason: '', setup: setups[0] || '', adherence: 'Unknown', notes: '', links: start?.links || null });
  const [err, setErr] = useState(null), [busy, setBusy] = useState(false), set = (k, v) => setF(s => ({ ...s, [k]: v })), plan = f.links?.plan, target = plan?.targets?.[0]?.price, future = f.assetType === 'future', stock = f.assetType === 'stock';
  const pick = k => { set('assetType', k === 'other' ? 'option' : k); try { localStorage.setItem(LAST, k); } catch { /* private window: not remembered */ } };
  // a name with a number in it, such as MESH7, can only be a futures contract
  const name = v => setF(s => ({ ...s, symbol: v, assetType: s.assetType === 'stock' && /\d/.test(v) && pointValue(v) ? 'future' : s.assetType }));
  const submit = async e => { e.preventDefault(); if (!f.symbol || !f.qty || !f.entry) { setErr(future ? 'Fill in the contract, how many you traded and the price you got.' : 'Fill in the symbol, the quantity and the price you really paid.'); return; } setBusy(true); setErr(null); try { await onAdd(f); } catch (x) { setErr(String(x.message || x)); setBusy(false); } };
  const box = (label, k, props = {}) => <div className="field"><label htmlFor={'nt-' + k}>{label}</label><input id={'nt-' + k} value={f[k]} onChange={e => set(k, e.target.value)} {...props} /></div>, num = { type: 'number', step: 'any', min: 0, inputMode: 'decimal' };
  return (
    <div className="modalback" onClick={e => { if (e.target.classList.contains('modalback')) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Record a trade">
        <div className="modalhead"><div><div className="mk">Journal</div><h3>Record a trade you made</h3></div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="modalbody">
          <form id="newTradeForm" onSubmit={submit}>
            <div className="kindpick" role="group" aria-label="What did you trade?">{KINDS.map(([k, label]) => <button key={k} type="button" className={k} aria-pressed={k === 'other' ? !stock && !future : k === f.assetType} onClick={() => pick(k)}>{label}</button>)}</div>
            {f.links?.playbook && <div className="linkcard"><b>{f.links.playbook.name}</b><p className="muted">{f.links.strategy?.name} version {f.links.strategy?.version}, found by {f.links.screener?.name}</p>
              {plan && <p>The plan: price at the signal {px(plan.reference)}{plan.stop != null ? `, stop ${px(plan.stop)}` : ''}{target != null ? `, target ${px(target)}` : ''}. Write the price you really got below. <button type="button" className="inline-link" onClick={() => setF(s => ({ ...s, stop: plan.stop ?? '', target: target ?? '' }))}>Use the plan’s stop and target</button></p>}</div>}
            <div className="formgrid">
              {!stock && !future && <div className="field"><label>Asset class</label><select value={f.assetType} onChange={e => set('assetType', e.target.value)}>{['option', 'forex', 'crypto'].map(k => <option key={k} value={k}>{ASSETS[k]}</option>)}</select></div>}
              {box(future ? 'Contract' : 'Symbol', 'symbol', { placeholder: future ? 'e.g. MESH7' : 'e.g. NVDA', autoCapitalize: 'characters', onChange: e => name(e.target.value) })}
              <div className="field"><label>Side</label><select value={f.side} onChange={e => set('side', e.target.value)}><option>Long</option><option>Short</option></select></div>
              {future && <PointOf symbol={f.symbol} />}
              {box(future ? 'How many contracts' : 'Quantity', 'qty', num)}{box('Entry price you got', 'entry', num)}{box('Entry date (New York)', 'date', { type: 'date' })}{box('Entry time (New York)', 'entryTime', { type: 'time' })}
              {box('Stop', 'stop', num)}{box('Target', 'target', num)}
              {box('Exit price (blank = still open)', 'exit', num)}{f.exit !== '' && <>{box('Exit date', 'exitDate', { type: 'date', min: f.date })}{box('Exit time', 'exitTime', { type: 'time' })}<div className="field"><label>Why you closed it</label><select value={f.exitReason} onChange={e => set('exitReason', e.target.value)}>{REASONS.map(x => <option key={x} value={x}>{x || 'Not said'}</option>)}</select></div></>}
              {future && <SumOf f={f} />}
              {box('Fees', 'fees', { ...num, placeholder: future && pointValue(f.symbol) && f.qty > 0 ? `about ${fmt(usualFees(f.symbol, Number(f.qty)))} if blank` : 'estimated if blank' })}
              {(books.length > 0 || f.links?.playbook) && <div className="field"><label>Playbook</label><BookPick books={books} value={f.links?.playbook?.id} name={f.links?.playbook?.name} onChange={id => set('links', id && id === start?.links?.playbook?.id ? start.links : linkOf(books.find(b => b.id === id)))} /></div>}
              <div className="field"><label>Setup</label><select value={f.setup} onChange={e => set('setup', e.target.value)}>{setups.map(s => <option key={s}>{s}</option>)}</select></div>
              <div className="field"><label>Did you follow the plan?</label><select value={f.adherence} onChange={e => set('adherence', e.target.value)}>{[['Unknown', 'Not said'], ['Good', 'Yes'], ['Average', 'Partly'], ['Poor', 'No']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            </div>
            <div className="field full" style={{ marginTop: 12 }}><label>Notes</label><textarea value={f.notes} onChange={e => set('notes', e.target.value)} placeholder="What was the plan? What did you see?" /></div>
            {err && <p className="formerr" role="alert">{err}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save trade'}</button><button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
          </form>
        </div>
      </div>
    </div>
  );
}
