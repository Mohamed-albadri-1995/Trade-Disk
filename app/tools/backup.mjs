// Trade-Disk — a full copy of the database's records at one moment, proven by restoring it.
//
//   node tools/backup.mjs <new file.7z>
//     BACKUP_DB_URL       the "Session pooler" address from Supabase (its [YOUR-PASSWORD] may stay in it)
//     BACKUP_DB_PASSWORD  the database password        BACKUP_PASSWORD  locks the file; 20 characters or more
//
// 1. Reads everything inside ONE read-only transaction that sees one moment (repeatable read): writes made
//    meanwhile are not in it, and the database itself refuses any change by this tool.
// 2. Restores the copy into a separate, temporary Postgres built from db/supabase (test/postgres.mjs).
// 3. Compares a fingerprint of every record, taken in that same transaction, with the restored one.
// 4. Only if all are equal: writes one encrypted file, opens it again to check it, deletes the open copy.
// The repository is public, so nothing from the database is ever printed: no value, no name, no count.
// Sign-in accounts stay with Supabase: only their ids are copied, because the records point to them.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// table → its key, parents first
export const TABLES = { profile: 'id', app_secret: 'key', app_setting: 'key', source_group: 'id', radar_groups: 'id', radar_market: 'id', radar_stock: 't',
  journal_account: 'owner_id,id', setup: 'owner_id,id', trade: 'owner_id,id', day_note: 'owner_id,day', review_note: 'owner_id,id',
  radar_shortlist: 'owner_id,ticker', radar_screener: 'owner_id,id', radar_screen_catalog: 'owner_id,screen', radar_history: 'owner_id,screen,day,ticker', radar_history_outcome: 'owner_id,src,day,ticker,variant',
  radar_register: 'owner_id,day,screener,ticker', radar_signal_outcome: 'owner_id,day,screener,ticker', radar_capture_failure: 'owner_id,day,ticker,kind',
  radar_snapshot: 'owner_id,screener,taken_at,ticker', radar_snapshot_market: 'owner_id,taken_at', radar_snapshot_facts: 'owner_id,day,ticker', radar_snapshot_label: 'owner_id,day,ticker',
  lab_strategy: 'owner_id,id', lab_strategy_version: 'owner_id,strategy_id,version', lab_backtest: 'owner_id,id', lab_playbook: 'owner_id,id', polygon_bars: 'owner_id,ticker,day,interval' };
const names = Object.keys(TABLES), ACCOUNTS = 'accounts.txt', PRINT = 'fingerprint.txt', COLUMNS = 'columns.txt', file = (t) => `${t}.copy`, sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const SAME = "set local timezone='UTC'; set local datestyle='ISO'; set local statement_timeout=0; set local row_security=off;";   // row_security off: hidden rows are an error, never silently left out

// One line per table: rows and a fingerprint of every value. Equal lines mean equal records.
export const fingerprintSql = () => Object.entries(TABLES).map(([t, key]) => `select '${t}' as t, count(*) as n, md5(coalesce(string_agg(md5(to_jsonb(x)::text), '' order by ${key.split(',').map((k) => `x.${k}::text collate "C"`).join(', ')}), '')) as f from public.${t} x`).join(' union all ') + ' order by 1';

export const snapshotSql = (dir) => `begin transaction isolation level repeatable read read only;
${SAME} set local lock_timeout='10s'; set local idle_in_transaction_session_timeout=0;
do $$ begin if (select array_agg(c.relname::text order by c.relname::text collate "C") from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')) is distinct from array[${[...names].sort().map((t) => `'${t}'`)}] then raise exception using errcode='TD001'; end if; end $$;
\\o '${join(dir, COLUMNS)}'
select table_name, string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema='public' group by 1 order by 1;
\\o
\\copy (select id from auth.users order by id) to '${join(dir, ACCOUNTS)}'
${names.map((t) => `\\copy public.${t} to '${join(dir, file(t))}'`).join('\n')}
\\o '${join(dir, PRINT)}'
${fingerprintSql()};
\\o
commit;`;

// Puts a checked copy into an EMPTY database built from db/supabase that has the accounts. All or nothing;
// a record that is already there stops it, so it can never overwrite.
export function restoreSql(dir) {
  const { files } = JSON.parse(readFileSync(join(dir, 'manifest.json'))), cols = Object.fromEntries(readFileSync(join(dir, COLUMNS), 'utf8').trim().split('\n').map((l) => l.split('|')));
  for (const f of [...names.map(file), ACCOUNTS, PRINT, COLUMNS]) if (!files[f] || !existsSync(join(dir, f)) || sha(join(dir, f)) !== files[f]) throw new Error(`${f} is missing or damaged`);
  const n = Object.fromEntries(readFileSync(join(dir, PRINT), 'utf8').trim().split('\n').map((l) => l.split('|')));
  return `begin;\n${SAME}\n${names.map((t) => `\\copy public.${t} (${cols[t]}) from '${join(dir, file(t))}'\ndo $$ begin if (select count(*) from public.${t}) <> ${+n[t]} then raise exception using errcode='TD002'; end if; end $$;`).join('\n')}\ncommit;`;
}

const WHY = { TD001: 'the database has other tables than this tool knows: add them first', TD002: 'a table did not come back complete', 25006: 'a change was refused: the connection is read-only', 42501: 'this login may not read every record', 23505: 'a record is already there: restore only into an empty database' };
// Errors can quote records, so only their code is kept.
export function psql(env, script) {
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate'], { input: script, env: { PATH: process.env.PATH, PGCONNECT_TIMEOUT: '20', ...env }, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status === 0) return r.stdout.trim(); if (r.error) throw new Error('psql is not installed'); if (r.status === 2 && !/ERROR:/.test(r.stderr)) throw new Error('could not connect, or the connection was lost: check the address and the password');
  const code = /(?:ERROR|FATAL):\s+([0-9A-Z]{5})\b/.exec(r.stderr)?.[1]; throw new Error(WHY[code] || `the database stopped with code ${code || 'unknown'}`);
}
export function connection(url, password) {
  const u = /^postgres(?:ql)?:\/\/([^:@/]+)(?::.*)?@([^:@/?]+):(\d+)\/([^?]+)/.exec(url || ''); if (!u || !password) throw new Error('set BACKUP_DB_URL and BACKUP_DB_PASSWORD');
  if (u[3] === '6543') throw new Error('this is the "Transaction pooler" address; the "Session pooler" one (port 5432) is needed');
  return { PGUSER: decodeURIComponent(u[1]), PGHOST: u[2], PGPORT: u[3], PGDATABASE: u[4], PGPASSWORD: password, PGSSLMODE: 'require' };
}

export function takeCopy(env, dir, script = snapshotSql(dir)) {
  mkdirSync(dir, { mode: 0o700 }); psql(env, script);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ made: new Date().toISOString(), files: Object.fromEntries([...names.map(file), ACCOUNTS, PRINT, COLUMNS].map((f) => [f, sha(join(dir, f))])) }, null, 1));
}
// env: an empty database built from db/supabase
export function proveCopy(dir, env) {
  psql(env, `\\copy auth.users (id) from '${join(dir, ACCOUNTS)}'`); psql(env, restoreSql(dir));
  if (psql(env, `begin; ${SAME}\n${fingerprintSql()};\ncommit;`) !== readFileSync(join(dir, PRINT), 'utf8').trim()) throw new Error('the restored records differ from the original');
}
export function lock(dir, out, password) {
  if (!(password?.length >= 20)) throw new Error('BACKUP_PASSWORD needs 20 characters or more'); if (existsSync(out)) throw new Error('that file already exists; a backup never overwrites another');
  const zip = (...a) => { try { execFileSync('7z', a, { stdio: 'ignore' }); } catch { throw new Error('the encrypted file could not be made or opened again'); } }, tmp = `${out}.part`, back = mkdtempSync(join(tmpdir(), 'td-check-'));
  try { zip('a', '-t7z', '-mhe=on', `-p${password}`, tmp, `${dir}/.`); zip('x', `-p${password}`, `-o${back}`, tmp);
    const all = readdirSync(dir); if (all.length !== readdirSync(back).length || all.some((f) => sha(join(dir, f)) !== sha(join(back, f)))) throw new Error('the encrypted file differs from the copy'); renameSync(tmp, out);
  } finally { rmSync(back, { recursive: true, force: true }); rmSync(tmp, { force: true }); }
}

export async function run(out, { BACKUP_DB_URL, BACKUP_DB_PASSWORD, BACKUP_PASSWORD }, { live = connection(BACKUP_DB_URL, BACKUP_DB_PASSWORD), say = console.log } = {}) {
  if (!(BACKUP_PASSWORD?.length >= 20)) throw new Error('BACKUP_PASSWORD needs 20 characters or more'); if (existsSync(out)) throw new Error('that file already exists; a backup never overwrites another');
  const { BIN, startPostgres } = await import('../test/postgres.mjs'); if (!BIN) throw new Error('Postgres is not installed here');
  const top = mkdtempSync(join(tmpdir(), 'td-backup-')), dir = join(top, 'copy'); let pg;
  try {
    takeCopy(live, dir); say(`1. Copied all ${names.length} tables in one read-only transaction.`);
    pg = startPostgres(); pg.build('a'); proveCopy(dir, pg.env('a')); say('2. Restored into a separate temporary database: every record is identical.');
    lock(dir, resolve(out), BACKUP_PASSWORD); say('3. Encrypted, opened again and checked. The open copy is deleted.');
  } finally { pg?.stop(); rmSync(top, { recursive: true, force: true }); }
}
if (process.argv[1] === import.meta.filename) {
  try { if (!process.argv[2]) throw new Error('give the name of a new file'); await run(process.argv[2], process.env); } catch (e) { console.error(`Backup stopped: ${e.message}`); process.exitCode = 1; }
}
