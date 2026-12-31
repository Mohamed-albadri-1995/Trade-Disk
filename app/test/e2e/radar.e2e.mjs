// Drive Radar in a real browser against test/e2e/serve.mjs (in-memory database, live
// market data) and report what each screen shows plus every console error, page error
// and failed API call. Usage:
//   node build.mjs            (or: cd ui-radar && npx vite build)
//   node test/e2e/serve.mjs 8799 &
//   node test/e2e/radar.e2e.mjs http://localhost:8799 [screenshot-dir]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');   // resolves a global install too

const base = process.argv[2] || 'http://localhost:8799';
const shots = process.argv[3] || null;
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 3600 * 24, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24, user: { id: 'e2e-user', email: 'e2e@example.com' } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session);
await ctx.route(/supabase\.co/, (r) => r.abort());            // never touch the hosted project
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error' && !/supabase|ERR_FAILED|Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e.message).slice(0, 300)));
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`api ${r.status()} ${r.request().method()} ${r.url().replace(base, '')}`); });

const out = (label, v) => console.log(`\n## ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 1)}`);
const text = async (sel, max = 600) => (await page.locator(sel).first().innerText().catch(() => '(missing)')).replace(/\n+/g, ' | ').slice(0, max);
const go = async (screen) => { await page.evaluate((s) => document.querySelector(`[data-screen="${s}"]`)?.click(), screen); await page.waitForTimeout(600); };
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const step = async (label, fn) => { try { await fn(); } catch (e) { problems.push(`step "${label}": ${String(e.message).split('\n')[0].slice(0, 200)}`); } };

await step('screener', async () => {
  await page.goto(`${base}/radar/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.stockcard, .empty', { timeout: 30000 });
  out('screener · header', await text('.appbar', 300));
  out('screener · results head', await text('.results-top', 300) + ' || ' + await text('.countline', 200));
  out('screener · cards', (await page.locator('.stockcard').count()) + ' cards; first two: ' + (await page.locator('.stockcard').evaluateAll((els) => els.slice(0, 2).map((e) => e.innerText.replace(/\n+/g, ' | ')).join('  ###  '))).slice(0, 700));
  out('screener · preset options', await page.locator('select').first().evaluate((s) => [...s.options].map((o) => o.textContent).join(' / ')).catch(() => '(no select)'));
});

await step('each built-in runs', async () => {
  const sel = page.locator('select').filter({ has: page.locator('option', { hasText: 'Volume Surges' }) }).first();
  const res = [];
  for (const o of await sel.evaluate((s) => [...s.options].map((x) => [x.value, x.textContent]))) {
    await sel.selectOption(o[0]);
    await page.waitForResponse((r) => r.url().includes('/api/radar/scan/'), { timeout: 30000 });
    await page.waitForTimeout(400);
    res.push(`${o[1]}: ${await page.locator('.stockcard').count()} cards`);
  }
  out('screener · every preset', res.join(' ; '));
});

await step('filters', async () => {
  await page.locator('#preset').selectOption('volume-surges').catch(() => {}); await page.waitForTimeout(2500);   // one that has stocks
  const count = () => page.locator('.stockcard').count();
  const apply = async () => { await page.locator('button', { hasText: 'Apply Filters' }).click(); await page.waitForTimeout(300); };
  const before = await count();
  await page.locator('.check', { hasText: 'Above 20 EMA' }).locator('input').check(); await apply();
  const ema = await count();
  await page.locator('button', { hasText: 'Reset' }).first().click(); await page.waitForTimeout(300);
  const reset = await count();
  await page.locator('#minp').fill('100000'); await apply();
  const pricey = await count();
  await page.locator('button', { hasText: 'Reset' }).first().click(); await page.waitForTimeout(300);
  out('filters', `all ${before} → above 20 EMA ${ema} → reset ${reset} → min price 100000: ${pricey} → reset ${await count()} | sector options: ${await page.locator('#sector option').count()} | still on: ${await text('#presetTitle', 60)}`);
  await shot('1-screener');
});

await step('shortlist', async () => {
  const stars = page.locator('.stockcard .star');
  const n = Math.min(2, await stars.count());
  for (let i = 0; i < n; i++) await stars.nth(i).click();
  await page.waitForTimeout(800);
  await go('shortlist'); await page.waitForTimeout(2500);
  out('shortlist', `${n} starred → ${await page.locator('.screen.active .stockcard, .stockcard').count()} cards shown | ` + await text('main', 400));
  await shot('2-shortlist');
});

await step('analysis', async () => {
  await go('screener');
  await page.locator('.stockcard').first().click();
  await page.waitForTimeout(6000);
  out('analysis · hero', await text('.stockhero', 500));
  out('analysis · tabs', await page.locator('.tab').evaluateAll((els) => els.map((e) => e.innerText.replace(/\n/g, ' ')).join(' / ')));
  for (const [i, name] of [[1, 'technical'], [2, 'canslim'], [3, 'fundamental']]) {
    await page.locator('.tab').nth(i).click().catch(() => {}); await page.waitForTimeout(900);
    out(`analysis · ${name}`, await text('.sectionbody, .detailgrid, .canslimgrid, main', 420));
  }
  await shot('3-analysis');
});

await step('market', async () => {
  await go('market'); await page.waitForTimeout(1500);
  out('market', await text('main', 1100));
  await shot('4-market');
});

await step('settings · builder', async () => {
  await go('settings'); await page.waitForTimeout(1500);
  out('settings · top', await text('main', 500));
  const mk = page.locator('button', { hasText: /New screener|Create|Add screener|Build/i }).first();
  out('settings · create button', await mk.innerText().catch(() => '(none found)'));
  await mk.click(); await page.waitForTimeout(500);
  await page.locator('.condition-value').first().fill('50');
  out('builder · preview text', await text('.condition-preview', 200));
  const run = page.locator('button', { hasText: /^Run|Test|Preview/i }).first();
  out('builder · run button', await run.innerText().catch(() => '(none found)'));
  await run.click(); await page.waitForResponse((r) => r.url().includes('/api/radar/preview'), { timeout: 30000 }); await page.waitForTimeout(500);
  out('builder · preview result', (await page.locator('.builder-preview, .preview-box, .preview-results, .preview-warn, .preview-error').allInnerTexts().catch(() => [])).join(' | ').replace(/\n+/g, ' | ').slice(0, 500) || await text('.editor, #screenerEditor, main', 900));
  await shot('5-builder');
});

await step('settings · an edit is a new screener', async () => {
  await go('settings'); await page.waitForTimeout(800);
  const own = page.locator('#savedScreenerList'), names = async () => (await own.locator('strong').allInnerTexts()).sort().join(' | '), built = page.locator('#builtinScheduleList .saved-screener', { hasText: 'Volume Surges' }).first();
  await own.locator('button', { hasText: 'Edit' }).first().click(); await page.waitForTimeout(400); out('edit · note', await text('.settings-editor .settings-note')); await shot('5-edit');
  await page.locator('.settings-editor .condition-value').first().fill('30'); await page.locator('button', { hasText: 'Save screener' }).click(); await page.waitForTimeout(600); out('edit · message', await text('#toast')); out('edit · own screeners', await names());
  await own.locator('button', { hasText: 'Edit' }).first().click(); await page.waitForTimeout(400); await page.locator('button', { hasText: 'Save screener' }).click(); await page.waitForTimeout(600); out('saved without a change · message', await text('#toast'));
  await built.locator('.window-start').fill('15:00'); await built.locator('button', { hasText: 'Save schedule' }).click(); await page.waitForTimeout(600); out('times · message', await text('#toast')); out('times · own screeners', await names());
  const start = await built.locator('.window-start').inputValue(); if (await names() !== 'My First Screener | My First Screener (2) | Volume Surges (2)' || start !== '09:00') problems.push(`an edit did not become a new screener: ${await names()} · ${start}`);
  await shot('5-edited');
  await go('screener'); await page.locator('#preset').selectOption('mine-1'); await page.waitForTimeout(3500); out('radar · an own screener outside its times (on a market day)', await text('.results', 420)); await shot('1-own');
  // on a market day outside 09:45–10:00 what matches is shown in a group of its own and not saved
  const note = await page.locator('.rest-note').count(), apart = await page.locator('.stock-group').allInnerTexts(), count = await text('#resultCount'), kept = (await (await page.request.get(base + '/api/radar/register/mine-1', { headers: { authorization: `Bearer ${jwt}` } })).json().catch(() => ({}))).count;
  out('radar · shown, not saved', `${count} || ${apart.join(' | ')} || saved today: ${kept}`); if (note && (kept !== 0 || !/^Finds today · 0/.test(count))) problems.push(`a match outside its times was saved: ${kept} · ${count}`);
});

await step('history + database', async () => {
  out('menu', await page.locator('.topnav button').allInnerTexts());
  await go('history'); await page.waitForSelector('.hi-pick');
  await page.locator('.hi-pick select').first().selectOption('mine-1'); await page.waitForTimeout(500); await page.locator('.hi-days select').selectOption('2026-12-01');
  for (const n of [0, 5, 20]) { await page.locator(`[data-follow="${n}"]`).click(); await page.waitForSelector('.hi-svg'); await page.waitForTimeout(1500); out(`history · ${n} days later`, `${await page.locator('.hi-svg').count()} charts || ${await text('.hi-list', 500)}`); await shot('6-history-' + n); }
  out('history · matched at another time, below the finds', await text('.hi-apart')); const order = await page.locator('.hi-list [data-ticker]').evaluateAll((l) => l.map((e) => e.dataset.ticker)); if (order.length !== 4 || order.at(-1) !== 'AMD') problems.push(`history: ${order}`);
  await page.locator('[data-follow="0"]').click();
  for (const n of [15, 60, 1, 5]) { await page.locator(`[data-tf="${n}"]:visible`).click(); await page.waitForTimeout(n === 1 ? 1500 : 400); out(`history · candles of ${n} minutes`, `${await page.locator('.hi-svg').count()} charts || ${await text('.hi-list', 260)}`); }
  await page.locator('[data-ticker="AAPL"]').click(); await page.waitForSelector('.qpchart canvas'); await page.waitForTimeout(800); out('history · one stock', await text('.hi-big', 600)); await shot('6-history-one');
  await page.locator('[data-tf="D"]:visible').click(); await page.waitForTimeout(1800); out('history · its daily chart ends with the chosen time', await text('.reg-facts', 200)); await page.locator('.dt-back').click();
  await go('settings'); await page.locator('button', { hasText: 'Open the database' }).click(); await page.waitForTimeout(1500);
  out('database', await text('main', 300));
  await page.locator('[data-table="radar_signal_outcome"]').click(); await page.waitForTimeout(1200); out('database · after each find', await text('.gr-main', 500)); await shot('7-database');
  await page.locator('.gr-back').click(); await page.waitForTimeout(400); out('back to', await text('h1', 40));
});

out('PROBLEMS', problems.length ? [...new Set(problems)] : 'none');
await browser.close();
