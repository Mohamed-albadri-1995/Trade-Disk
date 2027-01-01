// Trade-Disk — TradeLab: build a strategy, test it on what a screener really found, compare,
// and keep what holds up as a Playbook. Each page has its own address (#/…), so Back works.
import React, { useState, useEffect } from 'react';
import { api } from './api.js';
import { signOut } from './auth.js';
import { getTheme, toggleTheme } from './theme.js';
import { cls } from './lib.js';
import { setAssume } from './assume.js';
import { route, go } from './store.js';
import Overview from './overview.jsx';
import Workshop, { Strategies } from './workshop.jsx';
import Wizard from './wizard.jsx';
import Results from './results.jsx';
import Compare from './compare.jsx';
import Playbooks, { Playbook } from './playbooks.jsx';
import Register from './register.jsx';
import { FutOverview, FutResults, FutStrategies, FutWizard, KindBar } from './futures.jsx';
import { keepKind, readKind } from '../../ui-shared/kind.js';

const TABS = [['', 'Overview', ['', 'run', 'compare']], ['strategies', 'Strategies', ['strategies', 'strategy']], ['test', 'Test', ['test']], ['playbooks', 'Playbooks', ['playbooks', 'playbook']], ['register', 'Stocks found', ['register']]];
// futures have their own first page, examples, test and results; a result opens on its own side whatever the switch says
const FUT_TABS = TABS.slice(0, 3), sideOf = (r) => (r.page === 'run' ? (r.id.startsWith('ft-') ? 'futures' : 'stocks') : ['compare', 'strategy', 'playbooks', 'playbook', 'register'].includes(r.page) ? 'stocks' : r.q.get('kind') || (r.page !== 'test' ? readKind() : r.q.get('strategy') ? (r.q.get('strategy').startsWith('t:fut-') ? 'futures' : 'stocks') : r.q.get('screen') || r.q.get('symbol') ? 'stocks' : readKind()));
// addresses other pages of the tool use: /lab/?screen=… and /lab/?symbol=…
(() => { const q = new URLSearchParams(window.location.search); if (window.location.hash) return; const s = q.get('screen'), y = q.get('symbol'); if (s) window.history.replaceState(null, '', `/lab/#/test?screen=${encodeURIComponent(s)}`); else if (y) window.history.replaceState(null, '', `/lab/#/strategy/open?symbol=${encodeURIComponent(y)}`); })();

export default function App() {
  const [meta, setMeta] = useState(null), [err, setErr] = useState(null), [r, setR] = useState(route), [theme, setTh] = useState(getTheme()), [toast, setToast] = useState(null);
  useEffect(() => { const f = () => { setR(route()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const load = () => { setErr(null); api.meta().then((m) => { setAssume(m.entryAssumptions); setMeta(m); }).catch((e) => setErr(String(e.message || e))); };
  useEffect(load, []);
  const [kind, setKind] = useState(() => sideOf(route())), fut = kind === 'futures'; useEffect(() => { document.documentElement.dataset.kind = kind; keepKind(kind); }, [kind]); useEffect(() => { setKind(sideOf(r)); }, [r]); // eslint-disable-line
  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2800); };
  if (!meta) return <div className="boot">{err ? <div><p className="err">{err}</p><button className="btn" onClick={load}>Try again</button></div> : 'Loading the Lab…'}</div>;
  const p = { meta, flash, q: r.q, id: r.id }, page = r.page;
  return (
    <div className="lab">
      <header className="appbar">
        <a className="brand" href="#/"><span className="logo">▥</span> Lab</a>
        <div className="app-actions"><button className="iconbtn" onClick={() => { toggleTheme(); setTh(getTheme()); }} aria-label="Change the colours">{theme === 'dark' ? '☀' : '☾'}</button><button className="ghost" onClick={signOut}>Sign out</button></div>
      </header>
      <KindBar kind={kind} onKind={(k) => { keepKind(k); setKind(k); if (r.page) go('/'); }} />
      <nav className="tabs" aria-label="Lab pages">{(fut ? FUT_TABS : TABS).map(([to, label, on]) => <button key={to} className={cls('tab', on.includes(page) && 'on')} aria-current={on.includes(page) ? 'page' : undefined} onClick={() => go(`/${to}`)}>{label}</button>)}</nav>
      <main className="page">
        {fut ? (page === 'run' ? <FutResults key={r.id} {...p} /> : page === 'test' ? <FutWizard key={window.location.hash} {...p} /> : page === 'strategies' ? <FutStrategies {...p} /> : <FutOverview {...p} />) : page === 'strategies' ? <Strategies {...p} /> : page === 'strategy' ? <Workshop key={r.id + (r.q.get('t') || '')} {...p} /> : page === 'test' ? <Wizard key={window.location.hash} {...p} />
          : page === 'run' ? <Results key={r.id} {...p} /> : page === 'compare' ? <Compare {...p} /> : page === 'playbooks' ? <Playbooks {...p} /> : page === 'playbook' ? <Playbook key={r.id} {...p} /> : page === 'register' ? <Register /> : <Overview {...p} />}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
