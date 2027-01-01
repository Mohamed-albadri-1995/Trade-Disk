// The futures side in a real browser, phone and computer: the list and its screeners, a market page, a test in the Lab, and
// that nothing of it shows on the stock side. Live prices, an in-memory database.
// Usage: node test/e2e/serve.mjs 8799 &  then  node test/e2e/futures.e2e.mjs http://localhost:8799 [screenshot-dir]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8799', shots = process.argv[3] || null, jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'e2e-user', email: 'e2e@example.com' } };
const problems = [], out = (l, v) => console.log(`\n## ${l}\n${v}`), flat = (t) => t.replace(/\s*\n+\s*/g, ' | '), must = (ok, what) => { if (!ok) problems.push(what); };
const browser = await chromium.launch();

async function run(name, options) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Riyadh', ...options }); await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session);
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => problems.push(`${name}: ${String(e.message).slice(0, 200)}`));
  // the evaluation and the second calculator are not connected to the test server
  p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !/evaluation\/current|lab\/compute/.test(r.url())) problems.push(`${name}: api ${r.status()} ${r.url().replace(base, '')}`); });
  const look = async (n) => { await p.waitForTimeout(150); const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); must(w <= 1, `${name} ${n}: ${w}px wider than the screen`); if (shots) await p.screenshot({ path: `${shots}/futures-${name}-${n}.png`, fullPage: true }); };
  const side = (k) => p.locator('.kindswitch button', { hasText: k }).first().click(), cards = () => p.locator('.ftcard').count();
  try {
    // the list
    await p.goto(`${base}/radar/`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.kindswitch'); must(!(await cards()), `${name}: futures on the stock side`);
    await side('Futures'); await p.waitForSelector('.ftcard'); const all = await cards(); must(all >= 25, `${name}: only ${all} markets`); out(`${name} · status`, flat(await p.locator('.ftstatus').innerText())); await look('1-list');
    const chips = p.locator('.ftchips button'), said = [];
    for (let i = 0; i < await chips.count(); i++) { await chips.nth(i).click(); const n = Number(await chips.nth(i).locator('b').innerText()), seen = await cards(); said.push(flat(await chips.nth(i).innerText()).replace(' | ', ' ')); must(n === seen, `${name}: ${said.at(-1)} shows ${seen}`); if (!n) must(await p.locator('.ftnone').count() === 1, `${name}: an empty list says nothing`); }
    out(`${name} · screeners`, said.join(', ')); await chips.first().click();
    await p.locator('.ftbar select').selectOption('index'); must(await cards() === 4, `${name}: ${await cards()} index markets`); await p.locator('.ftbar select').selectOption('all');
    const es = p.locator('.ftcard[aria-label="Open S&P 500"]'), key = () => es.locator('.ftmark').innerText(); must(await key() === 'MES', `${name}: the micro contract is not first`); await p.locator('.page-head .ftseg button', { hasText: 'Standard' }).click(); must(await key() === 'ES', `${name}: the standard contract is not shown`);
    // one market
    await es.click(); await p.waitForSelector('.ftladder'); for (const t of ['5 min', '30 min', '1 hour', 'Daily', '15 min']) { await p.locator('.ftbox .ftseg button', { hasText: t }).first().click(); await p.waitForTimeout(120); must(await p.locator('.ftbox canvas, .ftbox svg').count() > 0, `${name}: no chart for ${t}`); }
    out(`${name} · market`, flat(await p.locator('.fttop').innerText()).slice(0, 260)); must(await p.locator('.ftladder tr, .ftladder li, .ftladder > *').count() > 5, `${name}: no price levels`); await look('2-market');
    await p.locator('button', { hasText: 'Futures screener' }).first().click(); await p.waitForSelector('.ftcard');
    await side('Stocks'); await p.waitForSelector('.ftcard', { state: 'detached' });
    // a test
    await p.goto(`${base}/lab/#/test?kind=futures`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.fmks'); await look('3-markets'); const next = p.locator('.actbar .primary');
    for (let i = 0; i < 5; i++) { await next.click(); await p.waitForTimeout(80); } await look('4-check'); await next.click(); await p.waitForSelector('[role=tablist]', { timeout: 45000 }); out(`${name} · result`, flat(await p.locator('main, #root').first().innerText()).slice(0, 420)); await look('5-result');
    const tabs = p.locator('[role=tab]'); for (let i = 0; i < await tabs.count(); i++) { await tabs.nth(i).click(); await look(`6-tab-${i + 1}`); if (await p.locator('.frow').count()) { await p.locator('.frow').first().click(); await p.waitForTimeout(400); await look('7-trade'); await p.keyboard.press('Escape'); await p.waitForTimeout(150); if (await p.locator('[aria-label="Close"]').count()) await p.locator('[aria-label="Close"]').first().click(); } }
    // both overviews: the test belongs to the futures side only
    const title = flat(await p.locator('h1').first().innerText()); await p.goto(`${base}/lab/#/?kind=futures`, { waitUntil: 'domcontentloaded' }); await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.row'); must((await p.locator('.rows').first().innerText()).includes(title), `${name}: the test is not on the futures side`); await look('8-overview');
    await side('Stocks'); await p.waitForTimeout(600); must(!(await p.locator('a[href*="/run/ft-"]').count()), `${name}: a futures test on the stock side`); await look('9-stock-side');
  } catch (e) { problems.push(`${name}: ${String(e.message).split('\n')[0].slice(0, 250)}`); await look('error').catch(() => {}); }
  await ctx.close();
}
await Promise.all([run('phone', devices['Pixel 7']), run('computer', { viewport: { width: 1360, height: 900 } })]);
out('PROBLEMS', problems.length ? [...new Set(problems)].join('\n') : 'none');
await browser.close();
