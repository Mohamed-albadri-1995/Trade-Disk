import React, { useEffect, useState } from 'react';
import { get } from './api.js';
import { NY, along, clock, dateOf, dayName, longDay, looks, market, parts, shortDay, when, within } from './day.js';

// Trade-Disk — home: is the market open, what did the screeners find, how do the real trades go, where to go next.
// Only what is really there: nothing on this page is an example or made up. Times are those of the phone or computer.
const usd = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : ''), one = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const span = ([a, b]) => (+a === +b ? clock(a) : `${clock(a)}–${clock(b)}`), GO = [['History', '/radar/?page=history'], ['Watchlist', '/radar/?page=shortlist'], ['Market', '/radar/?page=market'], ['Test an idea', '/lab/#/test'], ['Calendar', '/journal/?page=calendar'], ['Settings', '/radar/?page=settings']];

// The day at a glance: is the market open, and when were the stocks found
function Today({ now, data }) {
  const m = market(now), d = data && along(data.screeners, data.day), most = d ? Math.max(1, ...d.bars) : 1, all = d ? d.bars.reduce((a, b) => a + b, 0) : 0, at = (t) => Math.min(100, Math.max(0, (t - d.from) / (d.to - d.from) * 100)), live = d && now > d.from && now < d.to;
  return (
    <section className="today">
      <div className="t-now"><p>{dayName(now)}</p><h1>{m.open ? 'The US market is open' : 'The US market is closed'}</h1><p>{m.open ? `Closes at ${clock(m.at)}, in ${within(m.at - now)}` : `Opens ${when(m.at, now)} at ${clock(m.at)}${m.at - now < 864e5 / 2 ? `, in ${within(m.at - now)}` : ''}`}</p></div>
      {d && <figure className="t-day" role="img" aria-label={`${one(all, 'stock')} found on ${longDay(data.day)}, by time`}>
        <figcaption>{all ? 'When stocks were found' : 'Nothing found yet'}{data.day !== dateOf(now) && `, ${longDay(data.day)}`}</figcaption>
        <div className="t-bars">{d.bars.map((n, i) => { const t = new Date(+d.from + i * 9e5); return <i key={i} title={`${clock(t)}: ${one(n, 'stock')}`} className={live && t > now ? 'later' : ''}><b style={{ height: `${n ? Math.max(8, n / most * 100) : 0}%` }}>{n === most && all > 0 && d.bars.indexOf(n) === i && <span>{n}</span>}</b></i>; })}{live && <u className={at(now) > 88 ? 'edge' : ''} style={{ left: `${at(now)}%` }}><span>now</span></u>}</div>
        <div className="t-hours"><span>{clock(d.from)}</span><span style={{ left: `${at(d.open)}%` }}>{clock(d.open)} open</span><span>{clock(d.to)} close</span></div>
      </figure>}
    </section>
  );
}

// One line per screener: how many stocks, the newest ones, and when it looks
function Found({ data, now }) {
  // while the market is open a screener's line opens its live list in Radar; afterwards that day in History, with the charts
  const live = market(now).open && data.day === parts(NY, now).date, to = (s) => `/radar/?screen=${encodeURIComponent(s.id)}${s.finds.length && !live ? `&day=${data.day}` : ''}`;
  const list = data.screeners.map((s) => ({ ...s, ...looks(s, data.day, now) })).sort((a, b) => (b.finds[0]?.[1] || 0) - (a.finds[0]?.[1] || 0)), all = list.reduce((a, s) => a + s.finds.length, 0);
  return (
    <section className="card">
      <div className="c-head"><h2>{data.day === dateOf(now) ? 'Found today' : `Found on ${longDay(data.day)}`}</h2><b className="num">{all}</b></div>
      <ul className="found">{list.map((s) => { const n = s.finds.length, times = s.times.map(span).join(', '); return (
        <li key={s.id}><a href={to(s)}>
          <span className="f-name">{s.name}{s.state === 'now' && <em>looking now</em>}</span><b className={n ? 'num' : 'num none'}>{n}</b>
          <span className="f-what">{n ? <>{s.finds.slice(0, 4).map((f) => f[0]).join(', ')}{n > 4 && ` +${n - 4}`}</> : s.state === 'never' ? 'No times set yet' : s.state === 'done' ? `Nothing found at ${times}` : `Looks at ${times}`}</span>{n > 0 && <span className="f-at">{clock(s.finds[0][1])}</span>}
        </a></li>); })}</ul>
      <p className="c-foot">{all > 0 && <span>The time is that of the newest stock.</span>}{data.earlier && <a href="/radar/?page=history">Earlier days →</a>}</p>
    </section>
  );
}

function Trades({ j }) {
  const real = j.month.n || j.week.n || j.open.length || j.last.length;
  return (
    <section className="card">
      <div className="c-head"><h2>Your trades</h2><a href="/journal/">Journal →</a></div>
      {!real ? <><p className="c-say">{j.examples ? 'No real trades yet. The ones in your Journal now are examples, so they are not counted here.' : 'No trades yet.'}</p><div className="c-do"><a className="btn main" href="/journal/?new=1">Add a trade</a><a className="btn" href="/journal/?page=import">Add a file</a></div></> : <>
        <dl className="sums">{[['Today', j.today], ['This week', j.week], ['This month', j.month]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v.n ? tone(v.net) : 'none'}>{v.n ? usd(v.net) : '—'}</dd><dd>{v.n ? `${one(v.n, 'trade')}, ${v.wins} won` : 'no closed trades'}</dd></div>)}</dl>
        {(j.open.length > 0 || j.last.length > 0) && <ul className="last">{j.open.slice(0, 3).map((t) => <li key={t.id}><b>{t.symbol}</b><span>{t.side}, {t.qty}</span><i>open</i></li>)}{j.last.map((t) => <li key={t.id}><b>{t.symbol}</b><span>{t.side}, {t.qty}{t.date !== parts(NY, new Date()).date && ` · ${shortDay(t.date)}`}</span><i className={tone(t.net)}>{usd(t.net)}</i></li>)}</ul>}</>}
    </section>
  );
}

function Ideas({ data }) {
  const { tests, playbooks, futuresTests: fut } = data, last = tests.last;
  return (
    <section className="card">
      <div className="c-head"><h2>Your ideas</h2><a href="/lab/#/">Lab →</a></div>
      <ul className="last">
        <li><b>Tests</b><span>{last ? <>Newest: <a href={`/lab/#/run/${encodeURIComponent(last.id)}`}>{last.name}</a></> : 'None yet'}</span><i>{tests.n || ''}</i></li>
        {fut?.n > 0 && <li><b>Futures tests</b><span>Newest: <a href={`/lab/#/run/${encodeURIComponent(fut.last.id)}`}>{fut.last.name}</a></span><i>{fut.n}</i></li>}
        <li><b>Playbooks</b><span>{playbooks.length ? playbooks.slice(0, 3).map((b, i) => <React.Fragment key={b.id}>{i > 0 && ', '}<a href={`/lab/#/playbook/${encodeURIComponent(b.id)}`}>{b.name}</a></React.Fragment>) : 'None yet. One screener and one tested strategy, kept together: Radar then tells you when a stock fits it.'}</span><i>{playbooks.length || ''}</i></li>
      </ul>
    </section>
  );
}

export default function App({ session, onSignOut } = {}) {
  const [data, setData] = useState(null), [err, setErr] = useState(null), [now, setNow] = useState(() => new Date()), [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light');
  useEffect(() => {
    let on = true; const load = () => { setNow(new Date()); if (!document.hidden) get('/api/home').then((d) => { if (on) { setData(d); setErr(null); } }).catch((e) => on && setErr(String(e.message || e))); };
    load(); const t = setInterval(load, 60000); document.addEventListener('visibilitychange', load);
    return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, []);
  const change = () => { const t = theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#06111e' : '#eef2f7'); try { localStorage.setItem('td-theme', t); } catch { /* private mode */ } setTheme(t); };
  return (
    <div className="home">
      <header className="appbar"><a className="brand" href="/"><span className="logo">◆</span>Trade-Disk</a><button className="iconbtn" onClick={change} aria-label="Change the colours">{theme === 'dark' ? '☀' : '☾'}</button></header>
      <main>
        <Today now={now} data={data} />
        {err && <div className="card c-say" role="alert">{data ? 'This page could not be refreshed: ' : 'Your day could not be loaded: '}{err}</div>}
        {!data ? !err && <div className="card c-say">Loading your day…</div> : <div className="cols"><div><Found data={data} now={now} /></div><div>
          <Trades j={data.journal} /><Ideas data={data} />
          {data.evaluation && <a className="card c-link" href="/radar/?page=evaluation"><b>Are your screeners good, or lucky?</b><span>Evaluation →</span></a>}
          <nav className="go" aria-label="Go to">{GO.map(([label, to]) => <a key={to} href={to}>{label}</a>)}</nav></div></div>}
        <footer>{session?.user?.email && <span>{session.user.email}</span>}<button onClick={onSignOut}>Sign out</button><a href="/admin/">Data sources</a><span>Trade-Disk never places an order. You trade yourself.</span></footer>
      </main>
    </div>
  );
}
