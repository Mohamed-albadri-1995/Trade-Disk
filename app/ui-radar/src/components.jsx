import React from 'react';
import { money, sparkData, pmAdr, presetTitle, filterCount, CHECK_IDS } from './lib.js';

// The sparkline — same viewBox, point math and up/down colours as the prototype.
export function Spark({ points }) {
  const { coords, w, h, stroke } = sparkData(points);
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={coords} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The top bar: brand (also the way back to the Station), theme toggle, the live/demo
// badge, search, bell. The brand is a link home, so no separate Station button.
const LIVE_BADGE = { color: '#5df0b7', borderColor: '#1a6555', background: '#0c302a' };
export function Appbar({ theme, onToggleTheme, onSearch, onToast, badge, screen, onNav, evaluation, kind = 'stocks' }) {
  const live = !!badge?.live;
  return (
    <header className="appbar">
      <a className="brand" href="/" title="Back to the Trading Station" aria-label="Back to the Trading Station" style={{ textDecoration: 'none', color: 'inherit' }}><span className="logo">↗</span><span>Trade-Disk <em>· Radar</em></span></a>
      <nav className="topnav" aria-label="Main">{kind === 'stocks' && pages(evaluation).map(([id, , label]) => <button key={id} data-screen={id} aria-current={home(screen) === id ? 'page' : undefined} onClick={() => onNav(id)}>{label}</button>)}</nav>
      <div className="app-actions">
        <button className="iconbtn" id="themeBtn" aria-label="Toggle light or dark theme" title="Toggle light or dark theme" onClick={onToggleTheme}>{theme === 'dark' ? '☾' : '☀'}</button>
        {!badge?.hide && (live
          ? <span className="demo" style={LIVE_BADGE} title={badge.title || ''}>● {badge.label}</span>
          : <span className="demo" title={badge?.title || ''}>● {badge?.label || 'DEMO DATA'}</span>)}
        {kind === 'stocks' && <button className="iconbtn" aria-label="Search" onClick={onSearch}>⌕</button>}
      </div>
    </header>
  );
}

// Radar's own pages on a phone: a row under the header (the bottom belongs to the main menu).
const NAV = [['screener', '⌕', 'Screener'], ['shortlist', '☆', 'Watchlist'], ['market', '◉', 'Market'], ['evaluation', '◎', 'Evaluation'], ['history', '◷', 'History'], ['settings', '⚙', 'Settings']];
// the Evaluation exists for the owner only
const pages = (evaluation) => NAV.filter(([id]) => id !== 'evaluation' || evaluation);
// a page opened from another one keeps that one lit in the menu
const home = (screen) => ({ data: 'settings', analysis: 'screener' })[screen] || screen;
export function BottomNav({ screen, onNav, evaluation }) {
  return (
    <nav className="bottomnav" aria-label="Radar pages">
      {pages(evaluation).map(([id, icon, label]) => (
        <button key={id} className={home(screen) === id ? 'active' : ''} data-screen={id} onClick={() => onNav(id)}><b>{icon}</b>{label}</button>
      ))}
    </nav>
  );
}

export const Footer = () => (
  <footer className="footer">Trade-Disk · live prices from Yahoo, company financials from SEC EDGAR · personal-use · informational only, not investment advice</footer>
);

const TOAST_STYLE = {
  position: 'fixed', zIndex: 50, bottom: '78px', left: '50%', transform: 'translateX(-50%)',
  background: '#102c40', border: '1px solid #2d5d7b', color: '#eef8ff', padding: '10px 14px',
  borderRadius: '9px', boxShadow: 'var(--shadow)', fontSize: '12px', maxWidth: '90vw',
};
export const Toast = ({ msg }) => <div id="toast" className={msg ? '' : 'hide'} style={TOAST_STYLE}>{msg}</div>;

// One stock card. variant 'screener' shows PM/ADR + the indicator line; 'shortlist'
// shows Score and drops the indicator line — exactly as the two render functions do.
export function StockCard({ s, selected, saved, onOpen, onToggleStar, variant = 'screener' }) {
  // A stock the screener found earlier today but that the latest scan no longer
  // returns stays on the list, marked "not live now" (its data is still refreshed).
  const notLive = s.live === false;
  return (
    <article className={`stockcard ${selected ? 'selected' : ''} ${notLive ? 'notlive' : ''}`} role="button" tabIndex={0}
      aria-label={`Open ${s.t} analysis`}
      onClick={() => onOpen(s.t)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(s.t); } }}>
      <div className="stock-main">
        <div className={`stockmark ${s.color}`}>{s.mark}</div>
        <div style={{ minWidth: 0 }}>
          <div className="tickerline">
            <span className="ticker">{s.t}</span>
            {notLive
              ? <span className="notlive-tag" title={s.firstSeenEt ? `First seen ${s.firstSeenEt} · last live ${s.lastLiveEt}` : 'Found earlier today; not in the latest scan'}>● not live now</span>
              : (s.live === true ? <span className="live-tag" title={s.firstSeenEt ? `First seen ${s.firstSeenEt}` : 'In the latest scan'}>● live</span> : null)}
            <button className={`star ${saved ? 'on' : ''}`} aria-label={`${saved ? 'Remove' : 'Add'} ${s.t} favorite`}
              onClick={(e) => { e.stopPropagation(); onToggleStar(s.t); }}>{saved ? '★' : '☆'}</button>
          </div>
          <div className="company">{s.n}</div>
          <div className="stocktags">
            {s.tags.map((tag, i) => <span key={i} className={`chip ${i === 0 ? 'green' : i === 1 ? '' : 'gold'}`}>{tag}</span>)}
          </div>
        </div>
      </div>
      <div className="stock-price">
        <div className="priceval">{money(s.p)}</div>
        <div className={`change ${s.c < 0 ? 'negative' : ''}`}>{s.c < 0 ? '−' : '+'}{Math.abs(s.abs).toFixed(2)} ({s.c < 0 ? '−' : '+'}{Math.abs(s.c).toFixed(2)}%)</div>
        <Spark points={s.changeLine} />
      </div>
      <div className="stock-detail">
        <div className="detailstats">
          <span>RVOL <b>{s.r.toFixed(1)}×</b></span>
          <span>ADR <b>{s.adr.toFixed(1)}%</b></span>
          {variant === 'shortlist'
            ? (<><span>Activity <b>{s.s}</b></span><span>{s.sec}</span></>)
            : (<><span>PM/ADR <b>{(s.pm || 0).toFixed(2)}×</b></span><span>Sector <b>{s.sec}</b></span></>)}
        </div>
        {variant !== 'shortlist' && (
          <div className="indicatorline">
            <span className="indicator">9MA</span><span className="indicator">20MA</span><span className="indicator">VWAP</span>
            <span className="indicator">{s.stacked ? '9 > 13 > 20 > 50' : 'Trend watch'}</span>
          </div>
        )}
      </div>
      <div className={`scorebox ${s.s < 70 ? 'mid' : ''}`} title="Activity = % change + relative volume. A transparent heuristic for ranking movers — not a prediction or a trained model.">{s.s}</div>
    </article>
  );
}

const CHECK_LABELS = {
  premarket: 'Moved 2%+ before the open', earnings: 'Earnings within 7 days', canslimfilter: 'Earnings growth 25%+',
  ema: 'Above 20 EMA', stacked: '9 > 13 > 20 > 50 EMA', hot: 'Up 4%+ today', newsfilter: 'News in last 24h',
};

// The left filter panel — the approved screener layout, controlled by App state.
export function FilterPanel({ filters, setFilters, visibleCount, collapsed, screeners, sectors = [], onApply, onReset, onChangePreset, onLoadSaved, onRunScan, loading, onToast }) {
  const set = (patch) => setFilters({ ...filters, ...patch });
  const setCheck = (id, v) => setFilters({ ...filters, checks: { ...filters.checks, [id]: v } });
  return (
    <aside className={`panel filters${collapsed ? ' collapsed' : ''}`} id="filterPanel">
      <div className="panel-title"><span>Filters</span><button className="linkbtn" onClick={onReset}>Reset</button></div>
      <div className="field">
        <label htmlFor="marketFilter">Market</label>
        <select id="marketFilter" className="select" value={filters.market} onChange={(e) => set({ market: e.target.value })}>
          <option value="US Stocks">All US exchanges</option><option>NASDAQ</option><option>NYSE</option><option>AMEX</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="preset">ACTIVE SCREENER</label>
        <select id="preset" className="select" value={filters.preset} onChange={(e) => onChangePreset(e.target.value)}>
          {(screeners && screeners.length)
            ? screeners.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)
            : <option value={filters.preset}>Loading…</option>}
        </select>
        <small className="subtitle">Live market scan — pick a screener, then run it.</small>
      </div>
      <button className="primary runbtn" onClick={onRunScan} disabled={loading}>
        {loading ? 'Scanning the market…' : '▶ Run screener'}
      </button>
      <div className="field">
        <div className="rangehead"><label htmlFor="score" title="Activity = % change + relative volume. A transparent heuristic, not a trained model.">Min Activity</label><strong id="scoreVal">{filters.score > 0 ? filters.score : 'Any'}</strong></div>
        <input className="range" id="score" type="range" min="0" max="95" value={filters.score} onChange={(e) => set({ score: +e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="rvol">Min Relative Volume</label>
        <input id="rvol" className="input" type="number" min="0" step="0.1" value={filters.rvol} onChange={(e) => set({ rvol: +e.target.value })} />
      </div>
      <div className="field">
        <label>Price Range ($)</label>
        <div className="rangegrid">
          <input id="minp" className="input" type="number" min="0" value={filters.minp} aria-label="Minimum price" onChange={(e) => set({ minp: +e.target.value })} />
          <span className="subtitle">to</span>
          <input id="maxp" className="input" type="number" min="0" placeholder="no max" value={filters.maxp || ''} aria-label="Maximum price" onChange={(e) => set({ maxp: +e.target.value })} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="cap">Market Cap</label>
        <select id="cap" className="select" value={filters.cap} onChange={(e) => set({ cap: e.target.value })}>
          <option value="Any">Any</option><option value="small">Below $2B</option><option value="mid">$2B–$10B</option><option value="large">Above $10B</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="sector">Sector</label>
        <select id="sector" className="select" value={filters.sector} onChange={(e) => set({ sector: e.target.value })}>
          <option value="Any">Any sector</option>{sectors.map((x) => <option key={x}>{x}</option>)}
        </select>
      </div>
      <div className="checklist">
        {CHECK_IDS.map((id) => (
          <label key={id} className="check"><input type="checkbox" id={id} checked={filters.checks[id]} onChange={(e) => setCheck(id, e.target.checked)} /> {CHECK_LABELS[id]}</label>
        ))}
      </div>
      <button className="primary" onClick={onApply}>Apply Filters</button>
      <div className="countline"><span id="filterSummary">{loading ? 'Scanning…' : `${visibleCount} stock${visibleCount === 1 ? '' : 's'} shown`}</span><span>Activity = %chg + RVOL · a heuristic, not a model</span></div>
      <div className="saved">
        <div className="panel-title"><h3>My screeners</h3><button className="linkbtn" title="Build a screener" onClick={() => onToast('Build and save your own screeners in Settings (⚙ at the top).')}>＋</button></div>
        {(screeners || []).filter((s) => s.custom).length
          ? (screeners || []).filter((s) => s.custom).map((s) => (
            <div key={s.key} className="savedrow"><span>{s.name}</span><button title={`Run ${s.name}`} onClick={() => onLoadSaved(s.key)}>↗</button></div>))
          : <div className="savedrow"><span className="subtitle">None yet — build one in Settings.</span></div>}
      </div>
    </aside>
  );
}

// The mobile filters toggle (hidden above 700px). filterCount mirrors updateFilterCount.
export function FiltersToggle({ checks, collapsed, onToggle }) {
  return (
    <button className="filters-toggle" id="filtersToggle" onClick={onToggle}>
      <span>☷ &nbsp; Filters <span id="filterCount">{filterCount(checks)} active</span></span>
      <span id="filterToggleText">{collapsed ? 'Show ↓' : 'Hide ↑'}</span>
    </button>
  );
}

export { presetTitle };
