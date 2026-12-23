// Radar — the HTTP front door: sign-in gate and resilience to bad requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { verifyToken } from '../lib/supabase.mjs';
import { join } from 'node:path';

const PORT = 18000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${PORT}`;
const forged = `Bearer x.${Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url')}.y`;
const token = (sub, n = '') => `x${n}.${Buffer.from(JSON.stringify({ sub, exp: 4e9 })).toString('base64url')}.y`;
const real = `Bearer ${token('u1', 'real')}`;
// a stand-in for Supabase's login service: it knows one token
const auth = createServer((q, r) => { const ok = q.headers.authorization === real; r.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' }); r.end(JSON.stringify(ok ? { id: 'u1', aud: 'authenticated' } : { code: 403, msg: 'invalid JWT' })); });
let proc;
const up = async () => { try { return (await fetch(`${base}/api/health`)).ok; } catch { return false; } };
async function start() {
  proc = spawn(process.execPath, [join(import.meta.dirname, '..', 'server.mjs')], { env: { ...process.env, PORT: String(PORT), SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`, NO_PROXY: '127.0.0.1', SUPABASE_SERVICE_ROLE_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(await up(), 'server started');
}
test.before(async () => { await new Promise((r) => auth.listen(0, '127.0.0.1', r)); await start(); });
test.after(() => { proc?.kill(); auth.close(); });

test('server: every Radar route needs a sign-in token', async () => {
  for (const path of ['bundle', 'scan/volume-surges', 'market', 'export', 'configs']) {
    assert.equal((await fetch(`${base}/api/radar/${path}`)).status, 401, path);
  }
  assert.equal((await fetch(`${base}/api/radar/bundle`, { headers: { authorization: 'Bearer not-a-token' } })).status, 401);
  assert.equal((await fetch(`${base}/api/radar/config`, { method: 'POST', body: '{}' })).status, 401);
});

test('server: unknown Radar route is 404, a malformed route parameter is an error, not a crash', async () => {
  const h = { authorization: real };
  assert.equal((await fetch(`${base}/api/radar/nope`, { headers: h })).status, 404);
  assert.equal((await fetch(`${base}/api/radar/scan/%E0%A4%A`, { headers: h })).status, 500);
  assert.equal((await fetch(`${base}/api/radar/screeners`, { headers: h })).status, 200);
});

test('server: a made-up login token opens nothing', async () => {
  for (const path of ['radar/screeners', 'lab/meta', 'data/tables', 'intraday/screens', 'admin/sources', 'journal/bundle']) assert.equal((await fetch(`${base}/api/${path}`, { headers: { authorization: forged } })).status, 401, path);
});
test('login check: asks once a minute, never past expiry, and an outage is not a refusal', async () => {
  let n = 0, reply = { data: { user: { id: 'u9' } }, error: null }; const client = { auth: { getUser: async () => { n++; return reply; } } };
  const k = token('someone-else', 'a'), at = (now) => verifyToken(k, { client, now });
  assert.equal(await at(1000), 'u9', 'the id Supabase confirms, not the one written in the token'); await at(30e3); assert.equal(n, 1); await at(62e3); assert.equal(n, 2);
  const old = `x.${Buffer.from(JSON.stringify({ sub: 'u', exp: 10 })).toString('base64url')}.y`; await verifyToken(old, { client, now: 20e3 }); await verifyToken(old, { client, now: 20e3 }); assert.equal(n, 4);
  reply = { data: {}, error: { status: 403 } }; assert.equal(await verifyToken(token('b', 'b'), { client }), null);
  reply = { data: {}, error: { status: 0 } }; await assert.rejects(verifyToken(token('c', 'c'), { client }), /did not answer/);
});

test('server: files outside the web folder are not served', async () => {
  const r = await fetch(`${base}/..%2Fpackage.json`);
  assert.notEqual(r.status, 200);
});

test('server: a malformed web address does not take the server down', async () => {
  await fetch(`${base}/%E0%A4%A`).catch(() => {});
  await new Promise((r) => setTimeout(r, 300));
  const alive = await up();
  if (!alive) await start();          // bring it back for any test that follows
  assert.ok(alive, 'server still answering after a malformed URL');
});
