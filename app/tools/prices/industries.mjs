// Price research — the industry of a company for which Polygon has none, as so often for foreign ones. The code (SIC)
// comes from the SEC in the first place, and the company's own record there still has it: free and official.
//   node tools/prices/industries.mjs <folder>      after the company facts, before similar stocks are looked for
// Polygon's own code always stays. A fund has no industry and is not asked.
import { pathToFileURL } from 'node:url';
import { openStore } from './store.mjs';

const FUNDS = ['ETF', 'ETN', 'ETS', 'ETV', 'FUND'];
// one file for each time it was asked: { asked: day, codes: [[company number, four digits, or null if the SEC has none either]] }
export const industriesOf = (store) => new Map(store.list('industries').flatMap((f) => store.read(`industries/${f}`).codes));
export function unasked(store) { const known = industriesOf(store); return [...new Set(store.list('details').map((f) => store.read(`details/${f}`)).filter((d) => !d.sic && d.cik && !FUNDS.includes(d.type) && !known.has(d.cik)).map((d) => d.cik))].sort(); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function industryOf(cik, { fetch = globalThis.fetch, agent, sleep = wait }) {
  for (let tries = 1; ; tries++) {
    let r = null, x = null; try { r = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(30000) }); if (r.ok) x = await r.json(); } catch { r = null; }
    if (r?.status === 404) return null; if (x && (!x.sic || /^\d{4}$/.test(x.sic))) return x.sic || null; if (x) throw new Error(`${cik}: an industry looks like 2834, not like ${x.sic}`);
    if ((r && r.status !== 429 && r.status < 500 && !r.ok) || tries >= 4) throw new Error(`the SEC said ${r?.status ?? 'nothing'} (${cik})`); await sleep(5000 * tries);
  }
}
// what was answered is kept, also when it stops halfway: the next time goes on from there
export async function ask(store, { day, agent = 'price-research/1.0', fetch, sleep = wait, pause = 200 }) {
  const codes = []; let failed = null; for (const cik of unasked(store)) { try { codes.push([cik, await industryOf(cik, { fetch, agent, sleep })]); } catch (e) { failed = e; break; } await sleep(pause); }
  if (codes.length) { let name = day; for (let n = 2; store.has(`industries/${name}`); n++) name = `${day}_${n}`; store.write(`industries/${name}`, { asked: day, codes }); }
  if (failed) throw failed; return codes;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const codes = await ask(openStore(process.argv[2]), { day: new Date().toISOString().slice(0, 10) });
  console.log(`${codes.length} companies asked, ${codes.filter(([, c]) => c).length} have an industry at the SEC`);
}
