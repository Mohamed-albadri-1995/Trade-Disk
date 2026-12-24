// A real, empty Postgres for tests: started in a temporary folder, reachable only through a
// file there, and deleted at the end. It is built from the repository's own SQL files, with
// stand-ins for the few things Supabase provides (roles, auth.users, auth.uid()).
import { execFileSync } from 'node:child_process';
import { appendFileSync, chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = '/usr/lib/postgresql', SQL = join(import.meta.dirname, '../db/supabase');
// 17 like the live database; another version only where 17 is not installed, and never on GitHub.
const all = existsSync(root) ? readdirSync(root).filter((v) => existsSync(join(root, v, 'bin/initdb'))).map(Number).sort((a, b) => b - a) : [];
export const VERSION = all.includes(17) ? 17 : process.env.CI ? null : all[0] ?? null, BIN = VERSION && join(root, String(VERSION), 'bin');
// The order in which the files rebuild the database. The other files are already inside schema.sql.
export const FILES = ['schema.sql', 'radar-history.sql', '2026-12-23-capture-failures.sql', '2026-12-23-signal-outcomes.sql', '2026-12-23-storage.sql', '2026-12-23-register-index.sql'];
const SUPABASE = `create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`;

// A server certificate for "localhost", signed by a made-up authority (ca.crt); other.crt is a stranger with the same name.
function certificates(dir) {
  const o = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' }), key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2'];
  for (const n of ['ca', 'other']) o('req', '-x509', ...key, '-keyout', `${n}.key`, '-out', `${n}.crt`, '-subj', '/CN=test authority');
  o('req', '-x509', ...key, '-keyout', 'server.key', '-out', 'server.crt', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-CA', 'ca.crt', '-CAkey', 'ca.key');
}
// tls: also listens on this machine's own network address, with that certificate and with passwords
export function startPostgres({ tls = false } = {}) {
  const port = tls ? String(20000 + (process.pid % 20000)) : '5432';
  const dir = mkdtempSync(join(tmpdir(), 'td-pg-')), asRoot = process.getuid() === 0;
  if (tls) certificates(dir);
  if (asRoot) { const id = (f) => +execFileSync('id', [f, 'postgres']); for (const f of [dir, ...(tls ? [join(dir, 'server.key')] : [])]) chownSync(f, id('-u'), id('-g')); }   // Postgres refuses to run as root
  const run = (cmd, args, opts = {}) => (asRoot ? execFileSync('runuser', ['-u', 'postgres', '--', join(BIN, cmd), ...args], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 29, ...opts }) : execFileSync(join(BIN, cmd), args, { stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 29, ...opts }))?.toString();
  run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '--auth-local=trust', '--auth-host=scram-sha-256', '-E', 'UTF8', '--no-sync']);
  if (tls) appendFileSync(join(dir, 'data/postgresql.conf'), 'ssl = on\n');
  run('pg_ctl', ['-D', join(dir, 'data'), '-w', '-l', join(dir, 'log'), '-o', `-k ${dir} -p ${port} -c fsync=off ${tls ? `-c listen_addresses=localhost -c ssl_cert_file=${dir}/server.crt -c ssl_key_file=${dir}/server.key` : "-c listen_addresses=''"}`, 'start'], { stdio: 'ignore' });
  const sql = (text, db = 'postgres') => run('psql', ['-h', dir, '-p', port, '-U', 'postgres', '-d', db, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text }).trim();
  return {
    sql, dir, port, env: (db) => ({ PGHOST: dir, PGPORT: port, PGUSER: 'postgres', PGDATABASE: db }),
    build(db) { sql(`create database ${db}`); if (db === 'a') sql(SUPABASE, db); else sql(SUPABASE.replace(/^create role.*$/m, ''), db); for (const f of FILES) run('psql', ['-h', dir, '-p', port, '-U', 'postgres', '-d', db, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], { input: `set client_min_messages=warning;\n${execFileSync('cat', [join(SQL, f)])}` }); },
    // run as a signed-in user (or anon when uid is null), exactly as the API does
    as(uid, text, db = 'a') { return sql(`begin; set local role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${uid || ''}', true) \\g /dev/null\n${text}; commit;`, db); },
    stop() { try { run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } finally { rmSync(dir, { recursive: true, force: true }); } },
  };
}
