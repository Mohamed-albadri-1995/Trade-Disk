// Price research — the only code that touches the private bucket. It runs as two Railway Functions in
// the private project; Railway gives each its bucket access as a reference, and it never leaves there.
//   ROLE=saver   write access. Takes files, answers with size and checksum. Gives nothing back.
//   ROLE=reader  read-only access. Lists, checks and returns price files. Cannot write.
// Every request is signed by the workspace. Only the PUBLIC half of that key is here, so there is no
// shared secret. One file on purpose: this exact file is what Railway runs.
import { createHash, createPublicKey, verify } from 'node:crypto';

const NAME = /^(?:(?:days|lists|splits|details|minutes|eps|measured)\/|parts\/[A-Z0-9_a-f]{1,40}\/)?[A-Za-z0-9_-]{1,60}\.json\.gz$/;
const CHANGES = new Set(['want', 'state', 'matched', 'proceeds', 'report', 'manifest'].map((n) => `${n}.json.gz`)), MOST = 64 * 2 ** 20, WINDOW = 120000;       // two minutes
const sha = (b) => createHash('sha256').update(b).digest('hex'), say = (status, x) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });

// s3: { get(name) → bytes or null, put(name, bytes), list(after) → { files: [[name, size]], more } }
export function keeper({ role, publicKey, s3, now = Date.now }) {
  if (role !== 'saver' && role !== 'reader') throw new Error('saver or reader?'); const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }), used = new Map();
  return async (req) => {
    try {
      const url = new URL(req.url), what = url.pathname + url.search; if (what === '/') return say(200, { ok: true, role });
      const at = Number(req.headers.get('x-at')), once = req.headers.get('x-once') || '', hash = req.headers.get('x-sha256') || '', sign = Buffer.from(req.headers.get('x-sign') || '', 'base64');
      if (!(Math.abs(now() - at) <= WINDOW) || !/^[0-9a-f]{32}$/.test(once) || !verify(null, Buffer.from([role, req.method, what, hash, at, once].join('\n')), key, sign)) return say(401, { error: 'not signed by the workspace' });
      for (const [k, t] of used) if (now() - t > 3 * WINDOW) used.delete(k); if (used.has(once)) return say(401, { error: 'used before' }); used.set(once, now());
      const name = decodeURIComponent(url.pathname).replace(/^\/(file|sum)\//, '');
      if (role === 'reader' && req.method === 'GET') {
        if (url.pathname === '/list') return say(200, await s3.list(url.searchParams.get('after') || undefined));
        if (!NAME.test(name)) return say(400, { error: 'no such kind of name' }); const b = await s3.get(name); if (!b) return say(404, { error: 'not there' });
        if (url.pathname.startsWith('/sum/')) return say(200, { bytes: b.length, sha256: sha(b) }); if (url.pathname.startsWith('/file/')) return new Response(b, { headers: { 'content-type': 'application/octet-stream' } });
      }
      if (role === 'saver' && req.method === 'PUT' && url.pathname.startsWith('/file/')) {
        if (!NAME.test(name)) return say(400, { error: 'no such kind of name' }); if (Number(req.headers.get('content-length')) > MOST) return say(413, { error: 'too large' });
        const b = Buffer.from(await req.arrayBuffer()); if (!b.length || b.length > MOST || sha(b) !== hash) return say(400, { error: 'the file does not match its checksum' });
        const old = await s3.get(name); if (old && sha(old) === hash) return say(200, { bytes: old.length, sha256: hash, already: true });
        if (old && !CHANGES.has(name)) return say(409, { error: 'a different file is saved under this name: nothing was replaced' });
        await s3.put(name, b); const back = await s3.get(name); return back && sha(back) === hash ? say(200, { bytes: back.length, sha256: sha(back) }) : say(500, { error: 'it did not arrive whole' });
      }
      return say(405, { error: `not something a ${role} does` });
    } catch { return say(500, { error: 'failed' }); }        // never the reason: it could name the access
  };
}

if (typeof Bun !== 'undefined') {
  const e = Bun.env, ready = ['ROLE', 'WORKSPACE_PUBLIC_KEY', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_ID', 'S3_SECRET'].every((k) => e[k]); let answer = () => say(503, { error: 'not set up' });
  if (ready) {
    const c = new Bun.S3Client({ accessKeyId: e.S3_ID, secretAccessKey: e.S3_SECRET, bucket: e.S3_BUCKET, region: e.S3_REGION, endpoint: e.S3_ENDPOINT.replace('://', `://${e.S3_BUCKET}.`), virtualHostedStyle: true });
    answer = keeper({ role: e.ROLE, publicKey: e.WORKSPACE_PUBLIC_KEY, s3: {
      async get(n) { const f = c.file(n); return (await f.exists()) ? Buffer.from(await f.arrayBuffer()) : null; },
      put: (n, b) => c.write(n, b),
      async list(startAfter) { const r = await c.list({ maxKeys: 1000, ...(startAfter ? { startAfter } : {}) }); return { files: (r.contents || []).map((x) => [x.key, x.size]), more: !!r.isTruncated }; },
    } });
  }
  Bun.serve({ port: Number(e.PORT) || 3000, maxRequestBodySize: MOST, fetch: (req) => answer(req) }); console.log(ready ? `${e.ROLE} is ready` : 'waiting for its settings');
}
