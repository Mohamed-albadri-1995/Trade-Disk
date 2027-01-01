// Price research — one careful caller for the free Polygon plan, which allows five requests a minute.
// The key travels in a header, never in an address, and is taken out of every message.
// A refusal by the plan stops the work and is reported; nothing is ever bought or worked around.
// The tool uses the same key for its charts and strategy tests. So this caller takes only four a minute (SHARED), by night and by hand: one is always
// left for the tool. After "too many requests" it asks nothing for a whole minute, so that the tool can go first.
import { readFileSync, statSync } from 'node:fs';

const BASE = 'https://api.polygon.io'; export const SHARED = 15000;
export class Restricted extends Error {}

export function readKey(path) {
  if (!path) throw new Error('POLYGON_KEY_FILE must name the file with the key');
  if (statSync(path).mode & 0o077) throw new Error('the key file must be readable by its owner only (chmod 600)');
  const key = readFileSync(path, 'utf8').trim(); if (key.length < 12) throw new Error('the key file is empty'); return key;
}

export function client({ key, gap = SHARED, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  let next = 0, calls = 0; const clean = (s) => String(s ?? '').replaceAll(key, '[key]').slice(0, 300);
  // path: starts with '/'. → the answer, or null when there is no such thing (404)
  async function get(path) {
    const url = new URL(path, BASE); if (url.origin !== BASE) throw new Error('only Polygon may be asked');
    if (url.searchParams.has('apiKey')) throw new Error('the key may not be part of an address');
    for (let tries = 1; ; tries++) {
      const wait = next - now(); if (wait > 0) await sleep(wait); next = now() + gap; calls++;
      let res, body; try { res = await fetch(url, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(60000), redirect: 'error' }); body = await res.json(); } catch (e) { if (res?.ok || !res || res.status >= 500 || res.status === 429) body = null; else body = {}; if (!body && !res) res = { status: 0, ok: false, why: e.message }; }
      if (res.ok && body) return body;
      if (res.status === 404) return null;
      const why = clean(body?.message || body?.error || res.why);
      if (res.status === 401 || res.status === 402 || res.status === 403) throw new Restricted(`Polygon refused (${res.status}): ${why}`);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new Error(`Polygon ${res.status}: ${why}`);
      if (tries >= 6) throw new Error(`no answer after ${tries} tries (${res.status}): ${why}`);
      next = now() + Math.max(gap, res.status === 429 ? 60000 : 0, Math.min(120000, 15000 * 2 ** (tries - 1)));
    }
  }
  // a long list, page by page; the next page's address must be Polygon's own
  async function all(path) { const out = []; for (let p = path; p;) { const j = await get(p); if (!j) throw new Error('a list that should exist was not found'); out.push(...(j.results || [])); p = j.next_url || null; } return out; }
  return { get, all, calls: () => calls };
}
