// Price research — the only code that touches the private bucket. It runs as two Railway Functions in
// the private project; Railway gives each its bucket access as a reference, and it never leaves there.
//   ROLE=saver   write access. Takes files, answers with size and checksum. Gives nothing back.
//   ROLE=reader  read-only access. Lists, checks and returns price files. Cannot write.
// Every request must be signed by the workspace, with one exception. Only the PUBLIC half of that key is
// here, so there is no shared secret. The exception: the reader shows the finished report, and nothing else,
// to the owner of the tool. The owner's login comes with the request and is checked with the login service
// each minute. OWNER is the owner's user id, LOGIN_URL and LOGIN_KEY are the login service's public address
// and public key. Without all three there is no page.
// A request caught on the way and sent again does nothing: it is refused while remembered; one signed
// before this service started is refused, so a restart forgets nothing that matters; and a changing file
// is replaced only if the bucket still holds the version the request names. The bucket itself decides that,
// in one step with the write (If-Match), so of several writers at the same moment only one can win. One file on purpose: this exact file is what Railway runs.
import { createHash, createPublicKey, verify } from 'node:crypto';

// every kind of file there is. The private folder (store.mjs) asks the same list before it writes, so a new kind cannot be forgotten here
export const NAME = /^(?:(?:days|lists|splits|payouts|details|industries|names|changes|minutes|eps|finds|measured|ruler|verdict|page)\/|parts\/[A-Z0-9_a-f]{1,40}\/)?[A-Za-z0-9_-]{1,60}\.json\.gz$/;
const PAGE = /^\/page\/(?:(current)|(\d{4}-\d\d-\d\d(?:-\d{1,3})?)\/(summary|[a-z0-9]{1,8}_\d{1,4}))$/;
// these change while collecting; everything else is written once
export const CHANGES = new Set(['want', 'state', 'matched', 'proceeds', 'report', 'ruler', 'current', 'manifest', 'probe'].map((n) => `${n}.json.gz`)), MOST = 64 * 2 ** 20, WINDOW = 120000;       // two minutes
const sha = (b) => createHash('sha256').update(b).digest('hex'), say = (status, x) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });

// s3: { get(name) → { bytes, tag } or null, put(name, bytes, tag) → true, or false if the bucket no longer holds that tag (null = nothing there yet), list(after) → { files: [[name, size]], more }, refused() → what the bucket itself answers to a write and a delete }
// owner(login) → is this the login of the owner?
export function keeper({ role, publicKey, s3, owner = null, now = Date.now }) {
  if (role !== 'saver' && role !== 'reader') throw new Error('saver or reader?'); const born = now(), key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }), used = new Map();
  return async (req) => {
    try {
      const url = new URL(req.url), what = url.pathname + url.search;
      if (role === 'reader' && owner && req.method === 'GET' && url.pathname.startsWith('/page/')) {
        const p = PAGE.exec(url.pathname), f = p && await owner(req.headers.get('authorization') || '') ? await s3.get(p[1] ? 'current.json.gz' : `page/${p[2]}_${p[3]}.json.gz`) : null;
        return f ? new Response(f.bytes, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store' } }) : say(404, { error: 'not found' });
      }
      const at = Number(req.headers.get('x-at')), once = req.headers.get('x-once') || '', hash = req.headers.get('x-sha256') || '', was = req.headers.get('x-was') || '', sign = Buffer.from(req.headers.get('x-sign') || '', 'base64');
      if (!(Math.abs(now() - at) <= WINDOW) || !/^[0-9a-f]{32}$/.test(once) || !verify(null, Buffer.from([role, req.method, what, hash, was, at, once].join('\n')), key, sign)) return say(401, { error: 'not signed by the workspace' });
      if (at < born) return say(425, { error: 'signed before this service started: sign again' });
      for (const [k, t] of used) if (now() - t > 3 * WINDOW) used.delete(k); if (used.has(once)) return say(401, { error: 'used before' }); used.set(once, now());
      const name = decodeURIComponent(url.pathname).replace(/^\/(file|sum)\//, '');
      if (role === 'reader' && req.method === 'GET') {
        if (url.pathname === '/list') return say(200, await s3.list(url.searchParams.get('after') || undefined));
        if (url.pathname === '/refused') return say(200, await s3.refused());
        if (!NAME.test(name)) return say(400, { error: 'no such kind of name' }); const b = (await s3.get(name))?.bytes; if (!b) return say(404, { error: 'not there' });
        if (url.pathname.startsWith('/sum/')) return say(200, { bytes: b.length, sha256: sha(b) }); if (url.pathname.startsWith('/file/')) return new Response(b, { headers: { 'content-type': 'application/octet-stream' } });
      }
      if (role === 'saver' && req.method === 'PUT' && url.pathname.startsWith('/file/')) {
        if (!NAME.test(name)) return say(400, { error: 'no such kind of name' }); if (Number(req.headers.get('content-length')) > MOST) return say(413, { error: 'too large' });
        const b = Buffer.from(await req.arrayBuffer()); if (!b.length || b.length > MOST || sha(b) !== hash) return say(400, { error: 'the file does not match its checksum' });
        const old = await s3.get(name); if (old && sha(old.bytes) === hash) return say(200, { bytes: old.bytes.length, sha256: hash, already: true });
        if (old && !CHANGES.has(name)) return say(409, { error: 'a different file is saved under this name: nothing was replaced' });
        if (CHANGES.has(name) && was !== (old ? sha(old.bytes) : '')) return say(409, { error: 'the saved version is not the one this request knew' });
        if (!(await s3.put(name, b, old ? old.tag : null))) return say(409, { error: 'another request saved this file first: nothing was replaced' });
        const back = (await s3.get(name))?.bytes; return back && sha(back) === hash ? say(200, { bytes: back.length, sha256: sha(back) }) : say(500, { error: 'it did not arrive whole' });
      }
      return say(405, { error: `not something a ${role} does` });
    } catch { return say(500, { error: 'failed' }); }        // never the reason: it could name the access
  };
}

// Asks the login service whose login this is, and remembers a yes for one minute. It is never written down or printed.
export function ownerCheck({ id, url, key, fetch = globalThis.fetch, now = Date.now }) {
  const yes = new Map();
  return async (login) => {
    if (!/^Bearer [\w.-]{20,4000}$/.test(login)) return false; const k = sha(login); for (const [x, t] of yes) if (now() - t > 60000) yes.delete(x); if (yes.has(k)) return true;
    const r = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: key, authorization: login }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!r.ok || (await r.json()).id !== id) return false; yes.set(k, now()); return true;
  };
}

if (typeof Bun !== 'undefined') {
  const e = Bun.env, ready = ['ROLE', 'WORKSPACE_PUBLIC_KEY', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_ID', 'S3_SECRET'].every((k) => e[k]); let answer = () => say(503, { error: 'not set up' });
  if (ready) {
    const c = new Bun.S3Client({ accessKeyId: e.S3_ID, secretAccessKey: e.S3_SECRET, bucket: e.S3_BUCKET, region: e.S3_REGION, endpoint: e.S3_ENDPOINT.replace('://', `://${e.S3_BUCKET}.`), virtualHostedStyle: true });
    answer = keeper({ role: e.ROLE, publicKey: e.WORKSPACE_PUBLIC_KEY, owner: e.OWNER && e.LOGIN_URL && e.LOGIN_KEY ? ownerCheck({ id: e.OWNER, url: e.LOGIN_URL, key: e.LOGIN_KEY }) : null, s3: {
      // plain requests with a one-minute link made here and used here, because the condition has to travel with the write
      async get(n) { const r = await fetch(c.presign(n, { method: 'GET', expiresIn: 60 })); if (r.status === 404) return null; const tag = r.headers.get('etag'); if (!r.ok || !tag) throw new Error('not read'); return { bytes: Buffer.from(await r.arrayBuffer()), tag }; },
      async put(n, b, tag) { const r = await fetch(c.presign(n, { method: 'PUT', expiresIn: 60 }), { method: 'PUT', body: b, headers: tag ? { 'if-match': tag } : { 'if-none-match': '*' } }); if (r.status === 412 || r.status === 409) return false; if (!r.ok) throw new Error('not written'); return true; },
      // asked of the bucket itself, with this service's own access, on a name that is never used for prices
      async refused() { const n = 'permission-probe', ask = async (f) => { try { await f(); return 'ALLOWED'; } catch (x) { return String(x?.code || 'failed').replace(/[^A-Za-z]/g, '').slice(0, 40); } }, write = await ask(() => c.write(n, 'x')), there = await c.file(n).exists(); return { write, delete: await ask(() => c.delete(n)), there }; },
      async list(startAfter) { const r = await c.list({ maxKeys: 1000, ...(startAfter ? { startAfter } : {}) }); return { files: (r.contents || []).map((x) => [x.key, x.size]), more: !!r.isTruncated }; },
    } });
  }
  Bun.serve({ port: Number(e.PORT) || 3000, maxRequestBodySize: MOST, fetch: (req) => answer(req) }); console.log(ready ? `${e.ROLE} is ready` : 'waiting for its settings');
}
