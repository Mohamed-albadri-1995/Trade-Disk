// Trade-Disk — the one menu shared by Home, Radar, Lab, Playbooks and Journal: a slim bar on the left
// of a computer screen, a bar at the bottom of a phone. Plain JavaScript, so each app bundles the
// same file. --navw / --navh tell each app how much room it takes.
const ICON = {
  home: '<path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
  radar: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', lab: '<path d="M4 20V10m5.3 10V4m5.4 16v-7M20 20V7"/>',
  playbooks: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/>', journal: '<path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3"/>',
};
const ITEMS = [['home', 'Home', '/'], ['radar', 'Radar', '/radar/'], ['lab', 'Lab', '/lab/#/'], ['playbooks', 'Playbooks', '/lab/#/playbooks'], ['journal', 'Journal', '/journal/']];
const CSS = `:root{--navw:76px;--navh:0px}body{padding-left:var(--navw)}
.td-nav{position:fixed;z-index:45;inset:0 auto 0 0;width:var(--navw);display:flex;flex-direction:column;gap:4px;padding:12px 6px;background:#061421;border-right:1px solid #173d58;font:600 11px/1.2 Inter,system-ui,sans-serif}
.td-nav a{display:grid;justify-items:center;gap:4px;padding:10px 2px;border-radius:10px;color:#9db6ca;text-decoration:none}.td-nav a:hover{color:#eff7ff}.td-nav a[aria-current]{color:#fff;background:#0f3a63}.td-nav a:focus-visible{outline:2px solid #19c6ed;outline-offset:1px}
.td-nav svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
[data-theme=light] .td-nav{background:#fff;border-color:#d6e0ea}[data-theme=light] .td-nav a{color:#51677c}[data-theme=light] .td-nav a:hover{color:#0f2133}[data-theme=light] .td-nav a[aria-current]{color:#0a56c9;background:#e4eefc}
@media(max-width:900px){:root{--navw:0px;--navh:calc(58px + env(safe-area-inset-bottom))}body{padding-bottom:var(--navh)}.td-nav{inset:auto 0 0 0;width:auto;flex-direction:row;gap:0;padding:4px 4px calc(4px + env(safe-area-inset-bottom));border-right:0;border-top:1px solid #173d58}.td-nav a{flex:1;padding:6px 2px;gap:2px}}
@media print{.td-nav{display:none}body{padding:0}}`;
export function mountNav(app) {
  if (document.querySelector('.td-nav')) return;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const nav = document.createElement('nav'); nav.className = 'td-nav'; nav.setAttribute('aria-label', 'Trade-Disk');
  nav.innerHTML = ITEMS.map(([id, label, href]) => `<a data-app="${id}" href="${href}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg>${label}</a>`).join('');
  document.body.prepend(nav);
  const mark = () => { const now = app === 'lab' && /^#\/playbook/.test(window.location.hash) ? 'playbooks' : app; nav.querySelectorAll('[data-app]').forEach((a) => { if (a.dataset.app === now) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); };
  mark(); window.addEventListener('hashchange', mark);
}
export function unmountNav() { document.querySelector('.td-nav')?.remove(); }
