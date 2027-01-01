// The home page in a real browser: what it shows on a phone and on a computer, and that every link on it lands on
// the page it names. Usage: node test/e2e/home.e2e.mjs http://localhost:8799 [screenshot-dir]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8799', shots = process.argv[3] || null, jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'e2e-user', email: 'e2e@example.com' } };
const problems = [], out = (l, v) => console.log(`\n## ${l}\n${v}`), flat = (t) => t.replace(/\n+/g, ' | ');
const browser = await chromium.launch(), open = async (o, signedIn = true) => {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Riyadh', ...o }); await ctx.route(/supabase\.co/, (r) => r.abort()); if (signedIn) await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session);
  return { ctx, page: async (path, name) => { const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => problems.push(`${name}: ${String(e.message).slice(0, 200)}`)); p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().endsWith('/api/evaluation/current')) problems.push(`${name}: api ${r.status()} ${r.url().replace(base, '')}`); }); await p.goto(base + path, { waitUntil: 'domcontentloaded' }); return p; } };
};
const step = async (l, fn) => { try { await fn(); } catch (e) { problems.push(`step "${l}": ${String(e.message).split('\n')[0].slice(0, 200)}`); } }, must = (ok, what) => { if (!ok) problems.push(what); };
const wide = async (p, name) => { const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); must(o <= 1, `${name}: ${o}px wider than the screen`); if (shots) await p.screenshot({ path: `${shots}/home-${name}.png`, fullPage: true }); };
const phone = await open({ ...devices['Pixel 7'] }), pc = await open({ viewport: { width: 1360, height: 900 } }), away = await open({ ...devices['Pixel 7'] }, false);

await Promise.all([step('phone', async () => {
  const p = await phone.page('/', 'phone'); await p.waitForSelector('.found'); out('home', flat(await p.locator('main').innerText())); await wide(p, 'phone');
  const menu = await p.locator('.td-nav a').allInnerTexts(), here = await p.locator('.td-nav a[aria-current="page"]').innerText(); must(menu.join() === 'Home,Radar,Lab,Playbooks,Journal' && here === 'Home', `menu: ${menu} · here ${here}`);
  await p.locator('.iconbtn').click(); must(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'the colours did not change'); await wide(p, 'phone-dark'); await p.close();
}), step('finds', async () => {   // a day with finds that is over: a screener's line opens that day in History
  await pc.ctx.route('**/api/home', async (r) => { const h = await (await r.fetch()).json(); h.day = '2026-12-01'; h.screeners.find((s) => s.id === 'mine-1').finds = [['AAPL', Date.parse('2026-12-01T14:46:20Z')], ['MSFT', Date.parse('2026-12-01T14:46:20Z')]]; await r.fulfill({ json: h }); });
  const p = await pc.page('/', 'finds'); await p.waitForSelector('.found'); await wide(p, 'computer'); out('home · a day with finds', flat(await p.locator('.today, .found li').allInnerTexts().then((l) => l.slice(0, 3).join(' || '))));
  await p.locator('.found a', { hasText: 'My First Screener' }).click(); await p.waitForSelector('.hi-pick'); await p.waitForSelector('.hi-svg'); const at = [await p.locator('.hi-pick select').first().inputValue(), await p.locator('.hi-days select').inputValue()]; must(at.join() === 'mine-1,2026-12-01', `History opened with ${at}`); out('its line opens', at.join(' · ')); await p.close();
}), step('sign in', async () => {
  const p = await away.page('/', 'sign in'); await p.waitForSelector('.sign form'); out('signed out', flat(await p.locator('.sign').innerText())); must(!(await p.locator('.td-nav').count()), 'a menu without a login'); await wide(p, 'sign-in'); await p.close();
})]);

await step('links', async () => {
  const p = await phone.page('/', 'links'); await p.waitForSelector('.found'); const links = [...new Set(await p.locator('main a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))))]; await p.close();
  const lands = { '/radar/?page=history': ['h1', 'History'], '/radar/?page=shortlist': ['h1', 'Watchlist'], '/radar/?page=market': ['h1', 'Market'], '/radar/?page=settings': ['h1', 'Settings'], '/journal/?page=import': ['.sectiontabs .active', 'Import'], '/journal/?page=calendar': ['.sectiontabs .active', 'Calendar'], '/journal/': ['.sectiontabs .active', 'Overview'], '/journal/?new=1': ['.modal, [role=dialog]', 'trade'], '/lab/#/': ['.tabs .on', 'Overview'], '/lab/#/test': ['.tabs .on', 'Test'], '/admin/': ['h1', 'Data sources'] }, said = [];
  await Promise.all([0, 1, 2, 3].map(async (k) => { for (const l of links.filter((_, i) => i % 4 === k)) await step(l, async () => {
    const q = await phone.page(l, l), screen = /screen=([^&]+)/.exec(l)?.[1], [sel, word] = lands[l] || []; if (screen) { await q.waitForFunction((s) => document.querySelector('#preset')?.value === s, screen); said.push(`${l} -> ${screen}`); }
    else if (sel) { await q.waitForFunction(([s, w]) => [...document.querySelectorAll(s)].some((e) => e.innerText.toLowerCase().includes(w.toLowerCase())), [sel, word]); said.push(`${l} -> ${word}`); } else { await q.waitForTimeout(1500); said.push(`${l} -> ${flat(await q.locator('body').innerText()).slice(0, 80)}`); } await q.close(); }); }));
  out(`${links.length} links`, said.sort().join('\n'));
});

out('PROBLEMS', problems.length ? [...new Set(problems)].join('\n') : 'none'); await browser.close();
