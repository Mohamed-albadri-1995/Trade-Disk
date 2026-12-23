// Drive Lab in a real browser against test/e2e/serve.mjs (in-memory database, live
// market data) and report each screen plus every console error, page error and failed
// API call. Usage: node test/e2e/lab.e2e.mjs http://localhost:8799 [screenshot-dir] [phone]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] || 'http://localhost:8799', shots = process.argv[3] || null;
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'e2e-user', email: 'e2e@example.com' } };
const browser = await chromium.launch(), phone = process.argv[4] === 'phone';
const ctx = await browser.newContext(phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1360, height: 900 } });
await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session);
await ctx.route(/supabase\.co/, (r) => r.abort());
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
const problems = [];
page.on('console', (m) => { if (m.type() === 'error' && !/supabase|ERR_FAILED|Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e.message).slice(0, 300)));
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`api ${r.status()} ${r.request().method()} ${r.url().replace(base, '')}`); });
const out = (l, v) => console.log(`\n## ${l}\n${v}`);
const text = async (sel, max = 700) => (await page.locator(sel).first().innerText().catch(() => '(missing)')).replace(/\n+/g, ' | ').slice(0, max);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/lab-${n}.png` }); };
const step = async (l, fn) => { try { await fn(); } catch (e) { problems.push(`step "${l}": ${String(e.message).split('\n')[0].slice(0, 200)}`); } };

const wide = async (l) => { const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (o > 1) problems.push(`${l}: ${o}px wider than the screen`); };
const click = (t, sel = 'button, a') => page.locator(sel).filter({ hasText: t }).first().click();
await step('overview', async () => { await page.goto(`${base}/lab/`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.start'); out('overview', await text('.page', 500)); await wide('overview'); await shot('1-overview'); });
await step('build', async () => {
  await click(/^Strategies$/); await click('New strategy'); await page.waitForSelector('.gcard');
  await page.fill('#st-name', 'Browser test');
  const entry = page.locator('.shop-build > .gcard').nth(1);
  await entry.locator('.gadd .add').first().click(); await entry.locator('.valbtn').nth(1).click(); await page.waitForSelector('.sheet'); await wide('sheet'); await shot('2-sheet');
  await page.locator('.sheet .ind').first().click(); await page.locator('.sheet .ind-list .ind').filter({ hasText: 'EMA' }).first().click(); await page.locator('.sheet input[type=number]').first().fill('10'); await page.locator('.sheet footer button').click();
  await entry.locator('.gadd .add').nth(1).click(); await entry.locator('.gcard.inner .gadd .add').first().click();      // a group inside the group
  const exit = page.locator('.shop-build > .gcard').nth(2); await exit.locator('.gadd .add').first().click(); await exit.locator('.op-sel').selectOption('lt');
  if (phone) await page.locator('.only-phone button').nth(2).click(); out('in words', await text('.shop-words', 500)); if (phone) { await wide('words'); await page.locator('.only-phone button').nth(0).click(); }
  await wide('builder'); await shot('3-build'); if (phone) await page.locator('.only-phone button').nth(1).click();
  await page.waitForSelector('.trow, .shop-chart p', { timeout: 40000 }); await page.waitForTimeout(2500); if (await page.locator('.trow').count()) await page.locator('.trow').first().click(); await wide('chart'); await shot('4-chart'); out('chart', await text('.shop-chart', 500));
  await page.locator('.shop-chart .range', { hasText: /^5m$/ }).first().click(); await page.waitForTimeout(3500); out('chart, 5 minutes', await text('.shop-chart', 300));
  await click('Save and test'); await page.waitForSelector('.steps');
});
const runIt = async (l) => { await click(/^Skip to the end$/); await wide('wizard'); await shot(`5-wizard-${l}`); out(`check · ${l}`, await text('.wstep', 500)); await click('Run the test'); await page.waitForFunction(() => window.location.hash.startsWith('#/run/'), null, { timeout: 90000 }); await page.waitForSelector('.tiles, .empty', { timeout: 40000 }); };
await step('test it, typed stocks', async () => {
  await click('Stocks I type'); await page.locator('.wstep input.inp').fill('AAPL, MSFT, NVDA'); await runIt('typed'); out('result', await text('.page', 900)); await wide('result'); await shot('6-result');
  for (const t of ['Trades', 'Breakdown', 'Risk and costs', 'Can I trust it']) { await page.locator('.page > .ranges .range', { hasText: t }).click(); await page.waitForTimeout(200); await wide(t); await shot(`7-${t.split(' ')[0]}`); out(t, await text('.page', 500)); }
  await page.locator('.page > .ranges .range', { hasText: 'Trades' }).click(); await page.locator('.trow').first().click(); await page.waitForSelector('.sheet .checks', { timeout: 40000 }); await page.waitForTimeout(500); await wide('trade'); await shot('8-trade'); out('trade', await text('.sheet', 700)); await page.keyboard.press('Escape');
});
await step('own screener, from Radar', async () => {
  await page.goto(`${base}/lab/?screen=mine-1`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.steps'); await page.waitForTimeout(800); await runIt('own daily'); out('own screener · daily', await text('.page', 500));
  await click('Test again'); await page.waitForSelector('.steps'); await page.locator('.steps button').nth(2).click(); await page.locator('.choice', { hasText: /^5 minutes/ }).click(); await runIt('own 5 minutes'); out('own screener · 5 minutes', await text('.page', 500)); await shot('9-own-5min');
});
await step('compare', async () => { await page.goto(`${base}/lab/#/`); await page.waitForSelector('.row input'); for (const i of [0, 1, 2]) await page.locator('.row input').nth(i).check(); await click(/^Compare$/); await page.waitForSelector('.cmp'); await wide('compare'); await shot('10-compare'); out('compare', await text('.page', 700)); });
await step('playbook', async () => {
  page.on('dialog', (d) => d.accept(d.defaultValue())); await page.goto(`${base}/lab/#/`); await page.waitForSelector('.row'); const n = await page.locator('.row').count(); let made = false;
  for (let i = 0; i < n && !made; i++) { await page.goto(`${base}/lab/#/`); await page.waitForSelector('.row'); await page.locator('.row a').nth(i).click(); await page.waitForSelector('.phead-act button'); const b = page.locator('button', { hasText: 'Keep as Playbook' }); if (await b.isEnabled()) { await b.click(); made = true; } }
  if (!made) { problems.push('playbook: no test could be kept'); return; }
  await page.waitForFunction(() => window.location.hash.startsWith('#/playbook/')); await page.waitForSelector('.checks'); await wide('playbook'); await shot('11-playbook'); out('playbook', await text('.page', 1200));
  await page.locator('.nums select').last().selectOption('paper'); await click(/^Change status$/); await page.waitForTimeout(600); out('status', await text('.phead', 100)); await page.goto(`${base}/lab/#/playbooks`); await page.waitForSelector('.row'); await wide('playbooks'); await shot('12-playbooks');
});
await step('stocks found', async () => { await page.goto(`${base}/lab/#/register`); await page.waitForTimeout(1500); out('register', await text('.page', 300)); await wide('register'); });
out('PROBLEMS', problems.length ? [...new Set(problems)].join('\n') : 'none');
await browser.close();
