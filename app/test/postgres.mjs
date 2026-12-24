// A real, empty Postgres for tests: started in a temporary folder, reachable only through a
// file there, and deleted at the end. It is built from the repository's own SQL files, with
// stand-ins for the few things Supabase provides (roles, auth.users, auth.uid()).
import { execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = '/usr/lib/postgresql', SQL = join(import.meta.dirname, '../db/supabase');
export const BIN = existsSync(root) ? readdirSync(root).sort((a, b) => b - a).map((v) => join(root, v, 'bin')).find((b) => existsSync(join(b, 'initdb'))) : null;
// The order in which the files rebuild the database. The other files are already inside schema.sql.
export const FILES = ['schema.sql', 'radar-history.sql', '2026-12-23-capture-failures.sql', '2026-12-23-signal-outcomes.sql', '2026-12-23-storage.sql', '2026-12-23-register-index.sql'];
const SUPABASE = `create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`;

export function startPostgres() {
  const dir = mkdtempSync(join(tmpdir(), 'td-pg-')), asRoot = process.getuid() === 0;
  if (asRoot) { const id = (f) => +execFileSync('id', [f, 'postgres']); chownSync(dir, id('-u'), id('-g')); }   // Postgres refuses to run as root
  const run = (cmd, args, opts = {}) => (asRoot ? execFileSync('runuser', ['-u', 'postgres', '--', join(BIN, cmd), ...args], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 29, ...opts }) : execFileSync(join(BIN, cmd), args, { stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 29, ...opts }))?.toString();
  run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync']);
  run('pg_ctl', ['-D', join(dir, 'data'), '-w', '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, 'start'], { stdio: 'ignore' });
  const sql = (text, db = 'postgres') => run('psql', ['-h', dir, '-U', 'postgres', '-d', db, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: text }).trim();
  return {
    sql, env: (db) => ({ PGHOST: dir, PGUSER: 'postgres', PGDATABASE: db }),
    build(db) { sql(`create database ${db}`); if (db === 'a') sql(SUPABASE, db); else sql(SUPABASE.replace(/^create role.*$/m, ''), db); for (const f of FILES) run('psql', ['-h', dir, '-U', 'postgres', '-d', db, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], { input: `set client_min_messages=warning;\n${execFileSync('cat', [join(SQL, f)])}` }); },
    // run as a signed-in user (or anon when uid is null), exactly as the API does
    as(uid, text, db = 'a') { return sql(`begin; set local role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${uid || ''}', true) \\g /dev/null\n${text}; commit;`, db); },
    stop() { try { run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } finally { rmSync(dir, { recursive: true, force: true }); } },
  };
}
