// Tradovate's files in a real browser: chosen, shown, saved, chosen again, and seen in the list of trades.
// Usage: node test/e2e/tradovate.e2e.mjs http://localhost:8799 [screenshot-dir]     (all trades here are made up)
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8799', shots = process.argv[3] || null, jwt = `x.${Buffer.from(JSON.stringify({ sub: 'e2e-user' })).toString('base64url')}.y`;
const session = { access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'e2e-user', email: 'e2e@example.com' } };
const problems = [], out = (l, v) => console.log(`\n## ${l}\n${v}`), flat = (t) => t.replace(/\n+/g, ' | '), must = (ok, what) => { if (!ok) problems.push(what); };

// contract, value of a point, contracts, buy, sell, bought and sold (Riyadh time), number of the buy and of the sell
const T = [
  ['MNQH7', 2, 2, 25310.25, 25331.5, '12/28/2026 17:41:12', '12/28/2026 17:52:40', 1, 2],
  ['MNQH7', 2, 1, 25342, 25318.75, '12/28/2026 18:10:03', '12/28/2026 18:14:55', 3, 4],
  ['MESH7', 5, 3, 6912.5, 6917.75, '12/29/2026 17:35:20', '12/29/2026 18:02:11', 5, 6],
  ['MNQH7', 2, 1, 25288.5, 25301, '12/29/2026 19:22:00', '12/29/2026 19:20:10', 8, 7],     // sold first: a short, bought back in two parts
  ['MNQH7', 2, 1, 25284.25, 25301, '12/29/2026 19:27:31', '12/29/2026 19:20:10', 9, 7],
  ['MGCG7', 10, 1, 4381.2, 4377.9, '12/30/2026 16:05:44', '12/30/2026 16:31:09', 10, 11],
  ['MNQH7', 2, 2, 25402.75, 25428, '12/30/2026 17:33:01', '12/30/2026 17:58:47', 12, 14],   // bought twice, sold once
  ['MNQH7', 2, 2, 25411.5, 25428, '12/30/2026 17:36:15', '12/30/2026 17:58:47', 13, 14],
  ['MESH7', 5, 2, 6930.25, 6924.5, '12/31/2026 17:44:08', '12/31/2026 17:49:30', 15, 16],
];
const usd = (x) => (x < 0 ? `$(${(-x).toFixed(2)})` : `$${x.toFixed(2)}`), day = (s) => `${s.slice(6, 10)}-${s.slice(0, 2)}-${s.slice(3, 5)}`;
const perf = ['symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration', ...T.map(([s, m, q, b, x, tb, ts, bi, si]) => [s, -2, 0, 0.25, 9000 + bi, 9000 + si, q, b, x, usd(q * (x - b) * m), tb, ts, '1min'].join(','))].join('\n');
const FEE = [['Commission', 0.25], ['Exchange Fee', 0.35], ['NFA Fee', 0.02]];
const cash = ['Account,Transaction ID,Timestamp,Date,Delta,Amount,Cash Change Type,Currency,Contract', ...T.flatMap(([s, , q, , , tb, ts]) => [tb, ts].flatMap((t) => FEE.map(([k, v]) => ['DEMO', 1, t, day(t), usd(-v * q), '50000.00', k, 'USD', s].join(','))))].join('\n');
const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

const browser = await chromium.launch();
async function run(name, options, first) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Riyadh', ...options });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((s) => localStorage.setItem('td-auth', JSON.stringify(s)), session);
  const p = await ctx.newPage(), card = p.locator('.tdv'); p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => problems.push(`${name}: ${String(e.message).slice(0, 200)}`));
  p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`${name}: api ${r.status()} ${r.url().replace(base, '')}`); });
  const look = async (n) => {
    const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); must(w <= 1, `${name} ${n}: ${w}px wider than the screen`);
    if (shots) await p.screenshot({ path: `${shots}/tradovate-${name}-${n}.png`, fullPage: true });
  };
  const choose = (...files) => card.locator('input[type=file]').setInputFiles(files), sums = async () => flat(await p.locator('.tdv-sums').innerText());
  const feesSay = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelectorAll('.tdv-sums dd')[2]?.innerText || ''), re);
  try {
    await p.goto(`${base}/journal/?page=import`, { waitUntil: 'domcontentloaded' }); await card.waitFor(); await look('1-steps');
    const samples = () => p.evaluate((t) => fetch('/api/journal/samples', { method: 'POST', headers: { authorization: `Bearer ${t}` } }).then((r) => r.status), jwt);
    if (first) { must(await samples() === 200, 'the examples did not load'); await p.goto(`${base}/journal/?page=import`, { waitUntil: 'domcontentloaded' }); await card.waitFor(); }
    await choose(file('x.csv', 'hello,world\n1,2')); await card.locator('[role=alert]').waitFor(); out(`${name} · another file`, flat(await card.locator('[role=alert]').innerText()));
    await choose(file('Performance.csv', perf)); await p.waitForSelector('.tdv-list'); out(`${name} · only Performance`, await sums()); await look('2-no-fees');
    if (first) {
      must(/Trades \| 7 \| Before fees \| \+\$252\.25 \| Fees \| not known/.test(await sums()), `sums without fees: ${await sums()}`);
      await p.locator('.tdv-ask input').fill('1.24'); await feesSay('^−\\$'); out(`${name} · fees typed`, await sums()); must(/−\$18\.60/.test(await sums()), `typed fees: ${await sums()}`);
    }
    await choose(file('Performance.csv', perf), file('Cash History.csv', cash)); await feesSay('^−\\$'); await p.waitForTimeout(300); out(`${name} · with Cash History`, flat(await card.innerText())); await look('3-found');
    const save = card.locator('.tdv-do button', { hasText: /^Save/ });
    if (first) {
      await save.click(); await p.waitForSelector('.tdv .notice.info'); out(`${name} · saved`, flat(await p.locator('.tdv .notice.info').innerText()));
      await p.locator('.tdv .inline-link').click(); await p.waitForSelector('.table tbody tr'); await p.waitForTimeout(500);
      const n = await p.locator('.table tbody tr').count(); must(n === 7, `trades in the list: ${n}`); out(`${name} · the list`, flat(await p.locator('.table tbody').innerText()).replace(/\t/g, ' ').slice(0, 700)); await look('4-list');
      await p.goto(`${base}/journal/?page=import`, { waitUntil: 'domcontentloaded' }); await card.waitFor(); const say = p.locator('.notice', { hasText: 'example trades are still' }); out(`${name} · examples`, flat(await say.innerText())); await look('6-examples'); p.once('dialog', (d) => d.accept()); await say.locator('button').click(); await say.waitFor({ state: 'detached' });
      const left = await p.evaluate((t) => fetch('/api/journal/trades', { headers: { authorization: `Bearer ${t}` } }).then((r) => r.json()), jwt); must(left.length === 7 && left.every((t) => t.account === 'Tradovate'), `after removing the examples: ${left.length} trades`);
      await p.goto(`${base}/journal/?page=trades`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.table tbody tr');
      await p.locator('.table tbody tr').nth(1).click(); await p.locator('.tabs button', { hasText: 'Executions' }).click(); await p.waitForTimeout(200); out(`${name} · its fills`, flat(await p.locator('.modalbody').innerText()).replace(/\t/g, ' ')); await look('5-fills');
      // a futures trade typed by hand: its name alone says what it is, the dollars are worked out before saving
      await p.goto(`${base}/journal/?page=trades&new=1`, { waitUntil: 'domcontentloaded' }); if (!(await p.locator('#newTradeForm').count())) await p.locator('button', { hasText: /trade/i }).filter({ hasText: /new|record|add/i }).first().click(); await p.waitForSelector('#newTradeForm');
      await p.fill('#nt-symbol', 'MESH7'); must(await p.locator('.kindpick .future').getAttribute('aria-pressed') === 'true', 'MESH7 was not taken for a future'); await p.fill('#nt-qty', '2'); await p.fill('#nt-entry', '7000.25'); await p.fill('#nt-exit', '7010.25'); const hint = flat(await p.locator('.fieldhint').first().innerText()); out(`${name} · by hand`, hint);
      const sum = flat(await p.locator('.fieldhint.sum').innerText()); must(hint === '1 point of MES is $5 for one contract.' && sum === '10 points × 2 × $5 = +$100.00 before fees', `the sum in the form: ${hint} ${sum}`); must(await p.getAttribute('#nt-fees', 'placeholder') === 'about 3.80 if blank', 'the usual fee is not shown'); await look('7-by-hand');
      await p.locator('#newTradeForm button[type=submit]').click(); await p.waitForSelector('#newTradeForm', { state: 'detached' }); await p.waitForTimeout(400);
      const made = (await p.evaluate((t) => fetch('/api/journal/trades', { headers: { authorization: `Bearer ${t}` } }).then((r) => r.json()), jwt)).find((t) => t.source === 'Manual entry'); must(made?.net === 96.2 && made.assetType === 'future', `saved by hand: ${JSON.stringify(made)?.slice(0, 200)}`);
    } else { must(!(await save.count()), 'the same files can be saved twice'); out(`${name} · the second time`, await card.locator('.tdv-ok').innerText()); }
  } catch (e) { problems.push(`${name}: ${String(e.message).split('\n')[0].slice(0, 250)}`); await look('error').catch(() => {}); }
  await ctx.close();
}
await run('phone', devices['Pixel 7'], true);
await run('computer', { viewport: { width: 1360, height: 900 } }, false);
out('PROBLEMS', problems.length ? [...new Set(problems)].join('\n') : 'none');
await browser.close();
