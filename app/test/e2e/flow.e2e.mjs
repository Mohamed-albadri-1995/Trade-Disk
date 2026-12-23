// The whole path in a real browser: a test on a screener becomes a Playbook, Radar shows it on a
// stock that screener found, and the real trade is written in the Journal with its plan beside it.
// Usage: node test/e2e/flow.e2e.mjs http://localhost:8799 [screenshot-dir] [phone]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8799', shots = process.argv[3] || null, phone = process.argv[4] === 'phone';
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'e2e-user', email: 'e2e@example.com' } };
const browser = await chromium.launch(), ctx = await browser.newContext(phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1360, height: 900 } });
await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session); await ctx.route(/supabase\.co/, (r) => r.abort());
const page = await ctx.newPage(), problems = []; page.setDefaultTimeout(12000);
page.on('console', (m) => { if (m.type() === 'error' && !/supabase|ERR_FAILED|Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); }); page.on('pageerror', (e) => problems.push('pageerror: ' + String(e.message).slice(0, 300)));
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`api ${r.status()} ${r.request().method()} ${r.url().replace(base, '')}`); });
const out = (l, v) => console.log(`\n## ${l}\n${v}`), text = async (sel, max = 900) => (await page.locator(sel).first().innerText().catch(() => '(missing)')).replace(/\n+/g, ' | ').slice(0, max);
const look = async (n) => { const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (o > 1) problems.push(`${n}: ${o}px wider than the screen`); if (shots) await page.screenshot({ path: `${shots}/flow-${n}.png` }); };
const step = async (l, fn) => { try { await fn(); } catch (e) { problems.push(`step "${l}": ${String(e.message).split('\n')[0].slice(0, 220)}`); } };
const call = (path, body) => page.evaluate(async ([p, b, t]) => (await fetch(p, { method: b ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), [path, body, jwt]);
let book;
await step('prepare', async () => {
  await page.goto(`${base}/lab/`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.start');
  const rule = (op) => ({ logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op, right: { kind: 'primitive', name: 'sma', params: { length: 20 } } }] });
  const doc = { name: 'Above the 20', side: 'long', fill: 'desk', entry: rule('gt'), exit: rule('lt'), risk: { sl: { type: 'pct', value: 8 }, targets: [{ fraction: 1, r_multiple: 2 }] } }, s = await call('/api/lab/strategies', { doc });
  const t = await call('/api/lab/backtest', { strategy: { ...doc, id: s.id }, universe: { kind: 'screener', screen: 'mine-1', start: '2026-12-01', end: '2026-12-23' }, start: '2026-12-01', end: '2026-12-23', costModel: 'auto', eligibility: { policy: 'watch', alreadyTrue: 'enter' } });
  book = await call('/api/lab/playbooks', { runId: t.id, name: 'My plan' }); out('playbook', JSON.stringify(book)); await call('/api/radar/shortlist/AAPL', {});
});
await step('radar', async () => {
  await page.locator('.td-nav a', { hasText: 'Radar' }).click(); await page.waitForSelector('.stockcard, .empty', { timeout: 30000 }); await look('1-radar');
  await page.locator(`${phone ? '.bottomnav' : '.topnav'} button`, { hasText: 'Watchlist' }).click(); await page.waitForSelector('.stockcard', { timeout: 30000 }); await page.locator('.stockcard').filter({ hasText: 'AAPL' }).first().click();
  await page.waitForSelector('.pb', { timeout: 40000 }); await page.waitForTimeout(1500); await page.locator('.pb-panel').scrollIntoViewIfNeeded(); await page.locator('.pb details:not([open]) summary').first().click().catch(() => {}); out('playbooks in Radar', await text('.pb-panel')); await look('2-stock');
});
await step('journal', async () => {
  await page.locator('.pb button', { hasText: 'Record actual trade' }).click(); await page.waitForSelector('#newTradeForm'); out('form', await text('.linkcard')); if (await page.locator('#nt-entry').inputValue() !== '') problems.push('the entry price must start empty'); await look('3-form');
  await page.fill('#nt-qty', '10'); await page.fill('#nt-entry', '340'); await page.fill('#nt-stop', '320'); await page.fill('#nt-exit', '350'); await page.fill('#nt-entryTime', '10:05'); await page.locator('#newTradeForm button[type=submit]').click(); await page.waitForSelector('#newTradeForm', { state: 'detached' });
  await page.waitForTimeout(800); await page.locator(`${phone ? '.sectiontabs' : '.sidebar .nav'} button`, { hasText: 'Setups' }).click(); await page.waitForTimeout(400); out('by playbook', await text('.panel')); await look('4-setups');
  for (const n of ['Overview', 'Calendar', 'Time', 'Risk', 'Stats', 'Import', 'Notes', 'Settings', 'Trades']) { await page.locator(`${phone ? '.sectiontabs' : '.sidebar .nav'} button`, { hasText: n }).click(); await page.waitForTimeout(200); await look(`5-${n}`); }
  await page.locator('table.table tbody tr').first().click(); await page.waitForSelector('.detailhero'); out('trade', await text('.modal')); await look('6-trade');
});
await step('back to the Playbook', async () => { await page.goto(`${base}/playbooks`); await page.waitForSelector('.row a'); if (!/playbooks/.test(await page.locator('.td-nav a[aria-current]').innerText().then((x) => x.toLowerCase()))) problems.push('the menu does not mark Playbooks'); await page.locator('.row a').first().click(); await page.waitForSelector('.checks'); out('real trades', (await page.locator('.card').filter({ hasText: 'Your real trades' }).innerText()).replace(/\n+/g, ' | ')); await look('7-playbook'); });
await step('home', async () => { await page.goto(`${base}/`); await page.waitForTimeout(800); await look('8-home'); });
out('PROBLEMS', problems.length ? [...new Set(problems)].join('\n') : 'none'); await browser.close();
