import React, { useMemo, useState } from 'react';
import { fmt, price } from './lib.js';

// Trade-Disk — Tradovate's own files into the Journal. The server reads them (core/tradovate.mjs) and first only says
// what it found; nothing is saved before the user taps Save. All times in the list are New York time, as everywhere here.
const usd = n => (n > 0 ? '+' : n < 0 ? '−' : '') + '$' + fmt(Math.abs(n)), tone = n => (n > 0 ? 'positive' : n < 0 ? 'negative' : 'neutral'), many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const mine = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York', city = z => z.split('/').pop().replace(/_/g, ' ');
const ZONES = [[mine, `My time (${city(mine)})`], ['America/New_York', 'New York time'], ['America/Chicago', 'Chicago time (the exchange)'], ['UTC', 'UTC']].filter(([z], i, l) => l.findIndex(x => x[0] === z) === i);
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), points = n => price('future', n);
const read = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error(`${file.name} could not be opened`)); r.readAsText(file); });

function Found({ x, zone, each, setEach, ask, busy }) {
  const [all, setAll] = useState(false), first = x.list.at(-1), show = all ? x.list : x.list.slice(0, 15), wait = useMemo(() => ({ t: null }), []);
  const at = first && new Date(first.at).toLocaleString('en-GB', { timeZone: mine, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <>
      <dl className="tdv-sums">{[['Trades', x.trades, ''], ['Before fees', usd(x.gross), tone(x.gross)], ['Fees', x.noFees === x.trades ? 'not known' : usd(-x.fees), ''], [x.noFees ? 'Result so far' : 'After fees', usd(x.net), tone(x.net)]].map(([k, v, c]) => <div key={k}><dt>{k}</dt><dd className={c}>{v}</dd></div>)}</dl>
      <p className="tdv-say">{x.lines > x.trades && `The ${x.lines} lines of the file are ${many(x.trades, 'trade')}: the pieces of one trade are put together. `}Compare “Before fees” with the gross result on Tradovate’s Performance page for the same dates. They must be the same.</p>
      <div className="tdv-ask">
        <label>The times in the file are<select value={zone || x.zone} onChange={e => ask({ zone: e.target.value })} disabled={busy}>{ZONES.map(([z, l]) => <option key={z} value={z}>{l}</option>)}</select></label>
        <span>{at && <>First trade: {first.symbol}, {at} on your clock. Wrong? Choose another.</>}</span>
      </div>
      {(x.noFees > 0 || each !== '') && <div className="tdv-ask">
        <label>Fees per contract, buying and selling together<input type="number" min="0" step="any" inputMode="decimal" placeholder="for example 1.50" value={each} onChange={e => { const v = e.target.value; setEach(v); clearTimeout(wait.t); wait.t = setTimeout(() => ask({ each: v }), 600); }} /></label>
        <span>{x.hasFees ? `${many(x.noFees, 'trade')} found no fees in your Cash History file.` : 'Not needed when you also choose the Cash History file. Left empty, the results are before fees.'}</span>
      </div>}
      {x.odd > 0 && <div className="notice"><b>Is the time right?</b> {many(x.odd, 'trade')} would fall in hours when the exchange is closed.</div>}
      {x.feesLeft !== 0 && <div className="notice"><b>{usd(-x.feesLeft)} of fees</b> in the Cash History file belong to no trade in these files, for example because its dates are longer.</div>}
      {x.badLines > 0 && <div className="notice"><b>{many(x.badLines, 'line')} left out:</b> {x.bad.slice(0, 4).map(b => `line ${b.line} (${b.why})`).join(', ')}{x.badLines > 4 && ' …'}. The other lines are fine.</div>}
      <p className="tdv-head">Newest first, New York time</p>
      <ul className="tdv-list">{show.map((t, i) => <li key={i} className={t.state}>
        <b>{t.symbol}</b><span>{t.side} {t.qty}{t.state === 'same' ? ' · already saved' : t.state === 'changed' ? ' · will be completed' : ''}</span><i className={tone(t.net)}>{usd(t.net)}</i>
        <small>{day(t.date)} {t.entryTime}–{t.exitDate !== t.date && `${day(t.exitDate)} `}{t.exitTime}</small><small>{points(t.entry)} → {points(t.exit)}</small><small className="r">{t.missing ? 'before fees' : `fees $${fmt(t.fees)}`}</small></li>)}</ul>
      {x.list.length > show.length && <button className="btn ghost small" onClick={() => setAll(true)}>Show all {x.list.length}</button>}
    </>
  );
}

export function Tradovate({ ctx }) {
  const [files, setFiles] = useState([]), [x, setX] = useState(null), [zone, setZone] = useState(null), [each, setEach] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(null), [done, setDone] = useState(null);
  const go = async (o) => { setBusy(true); setErr(null); try { const r = await ctx.onTradovate({ files: o.files || files, zone: o.zone === undefined ? zone : o.zone, zones: ZONES.map(z => z[0]), perContract: o.each === undefined ? each : o.each, save: !!o.save }); if (!r.trades) throw new Error(r.unknown.length ? 'This is not a Tradovate file I know. Take the CSV of “Performance”, and “Cash History” for the fees. Its columns are: ' + r.unknown[0] + '.' : r.hasFees ? 'These are only fees. Choose the Performance file too, with the same dates.' : 'There are no closed trades in this file.'); return r; } catch (e) { setErr(String(e.message || e)); return null; } finally { setBusy(false); } };
  const choose = async e => { const l = [...e.target.files]; e.target.value = ''; if (!l.length) return; setDone(null); setErr(null); try { const t = await Promise.all(l.map(read)); setFiles(t); setZone(null); setEach(''); setX(await go({ files: t, zone: null, each: '' })); } catch (z) { setErr(String(z.message || z)); } };
  const ask = async o => { if (o.zone !== undefined) setZone(o.zone); const r = await go(o); if (r) setX(r); }, news = x ? x.added + x.changed : 0;
  const save = async () => { const r = await go({ save: true, zone: zone || x.zone }); if (r) { setDone(r); setX(null); setFiles([]); } }, see = () => { ctx.setFilters({ ...ctx.filters, account: 'Tradovate' }); ctx.onNav('trades'); };
  return (
    <section className="panel tdv" aria-label="Tradovate">
      <div className="panelhead"><div><div className="paneltitle">Tradovate</div><div className="paneldesc">Your real trades, with the broker’s own dollars</div></div></div>
      <div className="panelbody">
        {!x && !done && <ol className="tdv-steps">
          <li>On a computer, sign in at <b>trader.tradovate.com</b>. For a prop firm account, use the login the firm gave you for Tradovate. The phone app does not have this file; without a computer, try that address in the phone’s browser with “Desktop site” switched on.</li>
          <li>Open the list with your account and click the <b>gear</b> next to it. This opens Account Reports.</li>
          <li>In <b>Performance</b> choose the dates, click Go, then <b>Download CSV</b>. Do the same in <b>Cash History</b>: it holds the fees.</li>
          <li>Choose both files here. You see everything first; nothing is saved before you tap Save.</li>
        </ol>}
        {done && <div className="notice info"><b>Saved.</b> {[done.added && many(done.added, 'new trade'), done.changed && `${many(done.changed, 'trade')} completed`, done.same && `${done.same} were already there`].filter(Boolean).join(', ')}. <button className="inline-link" onClick={see}>See them</button></div>}
        {err && <div className="notice" role="alert"><b>Not read.</b> {err}</div>}
        {x && <Found x={x} zone={zone} each={each} setEach={setEach} ask={ask} busy={busy} />}
        <div className="tdv-do">{x && (news ? <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'One moment…' : `Save ${many(news, 'trade')}`}</button> : <b className="tdv-ok">Everything is already saved</b>)}
          <label className={'btn ' + (x ? 'ghost' : 'primary')}>{busy && !x ? 'Reading…' : x || done ? 'Choose other files' : 'Choose the files'}<input type="file" multiple onChange={choose} disabled={busy} /></label>{x && <button className="btn ghost" onClick={() => { setX(null); setErr(null); }}>Cancel</button>}</div>
      </div>
    </section>
  );
}
