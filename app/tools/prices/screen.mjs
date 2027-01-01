// Price research — reads the report page from the screen: node tools/prices/screen.mjs <report.html> <out.json> [finds=4]
// It opens the page as a phone would, taps every percentage, opens the long lists to the end and `finds` finds in each list,
// and writes down every word and number that stands there. screen.py compares them with the data inside the page.
// The file it writes holds what the report says, so keep it in the private folder.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pw from '/opt/node-tools/node_modules/playwright/index.js';

const [file, out, each = 4] = process.argv.slice(2), AT_ONCE = 4, said = [], errors = []; if (!out) throw new Error('say which page, and where to write');
const read = () => {
  const text = (e) => (e ? e.innerText.replace(/\s*\n\s*/g, '|').trim() : null), all = (box, what) => [...box.querySelectorAll(what)].map(text);
  return { h1: text(document.querySelector('h1')), sub: text(document.querySelector('h1 + p')), notes: [...document.querySelectorAll('main > p')].map(text), sections: [...document.querySelectorAll('section.card')].map((s) => ({
    h2: all(s, 'h2'), h3: all(s, 'h3'), pill: text(s.querySelector('.top > .pill')), taps: all(s, '.tap'), diffs: all(s, '.diff'), res: all(s, '.res'), calcs: all(s, '.calc'), lines: all(s, '.line'), p: all(s, 'p'),
    tris: [...s.querySelectorAll('.tri')].map((e) => [e.getAttribute('aria-label'), ...[...e.querySelectorAll('polygon')].map((q) => q.getAttribute('points'))]),
    tables: [...s.querySelectorAll('table')].map((t) => [...t.rows].map((r) => ({ cls: r.className, cells: [...r.cells].map(text) }))) })) };
};
const browser = await pw.chromium.launch();
async function reader(w) {      // one of a few windows, each with its own share of the holding times
  const p = await browser.newPage({ viewport: { width: 390, height: 800 } }); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`file://${resolve(file)}`); await p.waitForSelector('.hz');
  const note = async (at) => said.push({ ...at, ...await p.evaluate(read) }), more = async () => { while (await p.$('.more')) await p.$eval('.more', (e) => e.click()); }, ruler = await p.$('text=Is U a fair measure?'), holds = (await p.$$('.hz')).length - (ruler ? 1 : 0);
  if (w === 0) { said.push({ at: 'home', notes: await p.$$eval('main > p', (l) => l.map((e) => e.innerText.replace(/\s*\n\s*/g, '|').trim())), holds: await p.$$eval('.hz', (l) => l.map((e) => e.innerText.replace(/\s*\n\s*/g, '|'))) }); if (ruler) { await ruler.click(); await note({ at: 'ruler' }); await p.click('.back'); } }
  for (let i = w; i < holds; i += AT_ONCE) {
    await p.click(`.hz >> nth=${i}`); await note({ at: 'cards', i }); const cards = (await p.$$('section.card')).length;
    for (let c = 0; c < cards; c++) {
      const taps = (await p.$$(`section.card:nth-of-type(${c + 1}) .tap`)).length;
      for (let t = 0; t < taps; t++) {
        await p.click(`section.card:nth-of-type(${c + 1}) .tap >> nth=${t}`); await more(); await note({ at: 'tap', i, c, t });
        const rows = (await p.$$('tr.link')).length, n = Math.min(+each, rows), some = new Set(Array.from({ length: n }, (_, q) => Math.round(q * (rows - 1) / Math.max(1, n - 1))));
        for (const j of some) { await p.$eval(`tr.link >> nth=${j}`, (e) => e.click()); await note({ at: 'one', i, c, t, j }); await p.click('.back'); await more(); }
        await p.click('.back');
      }
    }
    await p.click('.back');
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, (_, w) => reader(w))); await browser.close();
writeFileSync(out, JSON.stringify({ said, errors }), { mode: 0o600 }); console.log(`${said.length} pages read, ${errors.length} errors`);
