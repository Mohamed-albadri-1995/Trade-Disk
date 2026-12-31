// Price research — the bucket itself, for the one program that runs beside it (worker.mjs). The access comes from Railway as a reference and
// stays there. Like keeper.mjs it names, with every write, the version it replaces, and the bucket refuses if it holds another one by then.
import { createHash, createHmac } from 'node:crypto';

const sha = (b) => createHash('sha256').update(b).digest('hex'), mac = (key, s) => createHmac('sha256', key).update(s).digest(), enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// AWS Signature Version 4: the headers to send, the given ones included. Every one of them is signed. The secret goes into the arithmetic only
export function signed({ method, url, headers = {}, body = '', id, secret, region, at }) {
  const u = new URL(url), time = new Date(at).toISOString().replace(/[-:]|\.\d+/g, ''), day = time.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`, hash = sha(body), out = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), 'x-amz-content-sha256': hash, 'x-amz-date': time };
  const all = { ...out, host: u.host }, names = Object.keys(all).sort(), query = [...u.searchParams].map(([k, v]) => [enc(k), enc(v)]).sort(([a], [b]) => (a < b ? -1 : 1)).map((x) => x.join('=')).join('&');
  const asked = [method, u.pathname.split('/').map((x) => enc(decodeURIComponent(x))).join('/'), query, ...names.map((k) => `${k}:${all[k]}`), '', names.join(';'), hash].join('\n');
  const key = [region, 's3', 'aws4_request'].reduce(mac, mac(`AWS4${secret}`, day));
  return { ...out, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${mac(key, ['AWS4-HMAC-SHA256', time, scope, sha(asked)].join('\n')).toString('hex')}` };
}

const text = (s) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, x) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n.toLowerCase()] ?? String.fromCodePoint(d ? +d : parseInt(x, 16))), one = (s, k) => { const m = s.match(new RegExp(`<${k}>([^<]*)</${k}>`)); return m ? text(m[1]) : null; };
export function openS3({ endpoint, bucket, region, id, secret }, { fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (![endpoint, bucket, region, id, secret].every(Boolean)) throw new Error('the bucket is not set up'); const base = endpoint.replace(/\/$/, '').replace('://', `://${bucket}.`), at = (n) => `${base}/${n.split('/').map(enc).join('/')}`;
  // → { status, bytes, tag }. A lost or busy answer is asked again; never told is anything but the number, the address could name the access
  async function ask(method, url, { body, headers = {}, fine = [] } = {}) {
    for (let tries = 1; ; tries++) {
      let r = null, bytes = null; try { r = await fetch(url, { method, body, redirect: 'error', signal: AbortSignal.timeout(300000), headers: signed({ method, url, headers, body, id, secret, region, at: now() }) }); bytes = Buffer.from(await r.arrayBuffer()); } catch { r = null; }
      if (r && (r.ok || fine.includes(r.status))) return { status: r.status, bytes, tag: r.headers.get('etag') }; if ((r && r.status < 500 && r.status !== 429) || tries >= 6) throw new Error(`the bucket said ${r?.status ?? 'nothing'} (${method})`); await sleep(1000 * 2 ** (tries - 1));
    }
  }
  return {
    async get(n) { const r = await ask('GET', at(n), { fine: [404] }); return r.status === 404 ? null : { bytes: r.bytes, tag: r.tag }; },
    // tag: the version this replaces, null = there is none yet. → the new version's tag, or false if the bucket holds something else. If the answer to
    // a write was lost and it is asked again, the bucket refuses the second one: then what it holds decides
    async put(n, body, tag = null) { const r = await ask('PUT', at(n), { body, headers: tag ? { 'if-match': tag } : { 'if-none-match': '*' }, fine: [409, 412] }); if (r.status < 300 && r.tag) return r.tag; const x = await this.get(n); return x && sha(x.bytes) === sha(body) ? x.tag : false; },
    // name → { size, tag }
    async list() { const out = new Map(); for (let next = null; ;) { const s = String((await ask('GET', `${base}/?list-type=2&max-keys=1000${next ? `&continuation-token=${enc(next)}` : ''}`)).bytes); if (!/<ListBucketResult/.test(s)) throw new Error('the bucket gave no list'); for (const m of s.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) out.set(one(m[1], 'Key'), { size: Number(one(m[1], 'Size')), tag: one(m[1], 'ETag') }); if (one(s, 'IsTruncated') !== 'true') return out; next = one(s, 'NextContinuationToken'); if (!next) throw new Error('the list does not end'); } },
  };
}
