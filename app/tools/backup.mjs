// Trade-Disk — a full copy of the database's records at one moment, proven by restoring it.
//
//   node tools/backup.mjs --check           only looks who answers and what the login may do; copies nothing
//   node tools/backup.mjs <new file.7z>
//     BACKUP_DB_URL       the "Session pooler" address from Supabase (its [YOUR-PASSWORD] may stay in it)
//     BACKUP_DB_PASSWORD  the password that db/supabase/backup-login.sql gave; the main login is never used
//     BACKUP_PASSWORD     locks the file: random, 32 characters or more, kept apart from the others
//
// 0. Connects only to a server that proves with Supabase's certificate that it is Supabase, and only with a
//    login that can read these tables and do nothing else.
// 1. Reads everything inside ONE read-only transaction that sees one moment (repeatable read): writes made
//    meanwhile are not in it, and the database itself refuses any change by this tool.
// 2. Restores the copy into a separate, temporary Postgres built from db/supabase (test/postgres.mjs).
// 3. Compares a fingerprint of every record, taken in that same transaction, with the restored one.
// 4. Only if all are equal: writes one encrypted file, opens it again to check it, deletes the open copy.
// The repository is public, so nothing from the database is ever printed: no value, no name, no count.
// Sign-in accounts stay with Supabase and are not even readable here; their ids are in the profile table.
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
const names = Object.keys(TABLES), LIVE = 17, LOGIN = 'trade_backup', PROJECT = 'ahuqsbkzeyxwtxzjnaug', CA = resolve(import.meta.dirname, '../db/supabase/supabase-ca.crt'), ACCOUNTS = 'accounts.txt', PRINT = 'fingerprint.txt', COLUMNS = 'columns.txt', file = (t) => `${t}.copy`, sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const SAME = "set local timezone='UTC'; set local datestyle='ISO'; set local statement_timeout=0; set local row_security=off;";   // row_security off: hidden rows are an error, never silently left out

// One line per table: rows and a fingerprint of every value. Equal lines mean equal records.
export const fingerprintSql = () => Object.entries(TABLES).map(([t, key]) => `select '${t}' as t, count(*) as n, md5(coalesce(string_agg(md5(to_jsonb(x)::text), '' order by ${key.split(',').map((k) => `x.${k}::text collate "C"`).join(', ')}), '')) as f from public.${t} x`).join(' union all ') + ' order by 1';

// The login may read the tables above and nothing else, in any schema. Two questions, and the list says what is allowed:
// 1. What was given to this login itself? Postgres keeps a register of everything a role owns or was granted, of every
//    kind and in every database (pg_shdepend). It must hold these tables and the public schema only: reading, not passing on.
// 2. What does it get because everyone has it (PUBLIC), or from its own attributes or another role?
//    That includes default rights on tables, sequences and schemas that do not exist yet. Default rights on future
//    functions and types are left out: Postgres gives those to everyone by itself, and a function that acts as its
//    owner is refused as soon as it exists.
// What every Postgres login can do anyway, and this cannot take away, is in docs/screener-evaluation/BACKUP.md.
const OWN = "n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'", LIST = `array[${names.map((t) => `'${t}'`)}]`;
const LEAST = `do $$ declare me oid := (select oid from pg_roles where rolname=current_user); begin if
  exists (select from pg_roles where oid=me and (rolsuper or rolcreaterole or rolcreatedb or rolreplication)) or exists (select from pg_auth_members where member=me)
  or exists (select from pg_shdepend d where d.refclassid='pg_authid'::regclass and d.refobjid=me and (d.deptype <> 'a' or d.objsubid <> 0 or d.dbid <> (select oid from pg_database where datname=current_database())
    or not (d.classid='pg_namespace'::regclass and d.objid='public'::regnamespace or d.classid='pg_class'::regclass and d.objid in (select c.oid from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') and c.relname::text = any(${LIST})))))
  or exists (select from pg_class c, aclexplode(c.relacl) a where a.grantee=me and (a.is_grantable or a.privilege_type <> 'SELECT')) or exists (select from pg_namespace n, aclexplode(n.nspacl) a where a.grantee=me and (a.is_grantable or a.privilege_type <> 'USAGE'))
  or has_database_privilege(current_database(), 'create') or exists (select from pg_namespace n where ${OWN} and has_schema_privilege(n.oid, 'create'))
  or exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace where ${OWN} and (c.relkind in ('r','p','v','m','f') and (has_table_privilege(c.oid, 'insert,update,delete,truncate,references,trigger,maintain') or has_any_column_privilege(c.oid, 'insert,update,references'))))
  or exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace where ${OWN} and has_schema_privilege(n.oid, 'usage') and not (n.nspname='public' and c.relkind in ('r','p') and c.relname::text = any(${LIST})) and c.relkind in ('r','p','v','m','f') and has_any_column_privilege(c.oid, 'select'))
  or exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace where ${OWN} and case when c.relkind='S' then has_sequence_privilege(c.oid, 'usage,select,update') else false end)
  or exists (select from pg_foreign_server f where has_server_privilege(f.oid, 'usage')) or exists (select from pg_foreign_data_wrapper f where has_foreign_data_wrapper_privilege(f.oid, 'usage')) or exists (select from pg_tablespace t where has_tablespace_privilege(t.oid, 'create'))
  or exists (select from pg_largeobject_metadata l, aclexplode(l.lomacl) a where a.grantee=0) or exists (select from pg_parameter_acl p, aclexplode(p.paracl) a where a.grantee=0)
  or exists (select from pg_default_acl d, aclexplode(d.defaclacl) a where a.grantee=0 and d.defaclobjtype not in ('f','T'))
  or exists (select from pg_proc p where p.prosecdef and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and has_schema_privilege(p.pronamespace, 'usage') and has_function_privilege(p.oid, 'execute'))
  then raise exception using errcode='TD003'; end if; end $$;`;
const CHECK = `do $$ begin if (select array_agg(c.relname::text order by c.relname::text collate "C") from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')) is distinct from array[${[...names].sort().map((t) => `'${t}'`)}] then raise exception using errcode='TD001'; end if; end $$;
do $$ begin if current_setting('server_version_num')::int / 10000 <> ${LIVE} then raise exception using errcode='TD004'; end if; end $$;
${LEAST}`;
// Who answered? The backup's own login, on one and the same connection from one transaction to the next (what the
// "Session" pooler promises and the other does not), able to read all tables. Nothing is copied.
export const serverSql = () => `do $$ begin perform set_config('trade_backup.seen', pg_backend_pid()::text, false); end $$;
begin transaction isolation level repeatable read read only;
do $$ begin if session_user <> '${LOGIN}' or current_user <> '${LOGIN}' or current_setting('trade_backup.seen', true) is distinct from pg_backend_pid()::text then raise exception using errcode='TD005'; end if; end $$;
${CHECK}
do $$ begin if not (select rolbypassrls from pg_roles where rolname=current_user) or exists (select from unnest(${LIST}) t where not has_table_privilege('public.' || t, 'select')) then raise exception using errcode='TD006'; end if; end $$;
commit;`;

export const snapshotSql = (dir) => `begin transaction isolation level repeatable read read only;
${SAME} set local lock_timeout='10s'; set local idle_in_transaction_session_timeout=0;
${CHECK}
\\o '${join(dir, COLUMNS)}'
select table_name, string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema='public' group by 1 order by 1;
\\o
\\copy (select id from public.profile order by id) to '${join(dir, ACCOUNTS)}'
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

const WHY = { TD001: 'the database has other tables than this tool knows: add them first', TD002: 'a table did not come back complete', TD003: 'this login can do more than read the application tables: use the one from backup-login.sql', TD005: `the server did not answer as ${LOGIN} on one lasting connection`, TD006: 'this login may not read every record', TD004: `the live database is not Postgres ${LIVE}, the version the restore is tested on`, 25006: 'a change was refused: the connection is read-only', 42501: 'this login may not read every record', 23505: 'a record is already there: restore only into an empty database' };
// Errors can quote records, so only their code is kept.
export function psql(env, script) {
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate'], { input: script, env: { PATH: process.env.PATH, PGCONNECT_TIMEOUT: '20', ...env }, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status === 0) return r.stdout.trim(); if (r.error) throw new Error('psql is not installed'); if (r.status === 2 && /certificate|does not support SSL/i.test(r.stderr)) throw new Error('stopped before signing in: the server could not prove that it is Supabase'); if (r.status === 2 && !/ERROR:/.test(r.stderr)) throw new Error('could not connect, or the connection was lost: check the address and the password');
  const code = /(?:ERROR|FATAL):\s+([0-9A-Z]{5})\b/.exec(r.stderr)?.[1]; throw new Error(WHY[code] || `the database stopped with code ${code || 'unknown'}`);
}
// Only Supabase's pooler, only the backup's own login (whatever name is in the address), and only with proof of who the server is.
export function connection(url, password) {
  const u = /^postgres(?:ql)?:\/\/[a-z_]+\.([a-z0-9]+)(?::.*)?@([a-z0-9-]+\.pooler\.supabase\.com):(\d+)\/([a-z]+)(?:\?.*)?$/.exec(url || ''); if (!u || !password) throw new Error('set BACKUP_DB_URL to the Session pooler address of Supabase, and BACKUP_DB_PASSWORD');
  if (u[1] !== PROJECT) throw new Error('this address belongs to another Supabase project than the app uses');
  if (u[3] !== '5432') throw new Error('this is the "Transaction pooler" address; the "Session pooler" one (port 5432) is needed');
  return { PGUSER: `${LOGIN}.${u[1]}`, PGHOST: u[2], PGPORT: u[3], PGDATABASE: u[4], PGPASSWORD: password, PGSSLMODE: 'verify-full', PGSSLROOTCERT: CA };
}
export function checkPassword(p = '', dbPassword = '') {
  if (p.length < 32 || new Set(p).size < 12) throw new Error('BACKUP_PASSWORD must be random and have 32 characters or more'); if (dbPassword && (p.includes(dbPassword) || dbPassword.includes(p))) throw new Error('BACKUP_PASSWORD must not be the database password');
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
  checkPassword(password); if (existsSync(out)) throw new Error('that file already exists; a backup never overwrites another');
  const zip = (...a) => { try { execFileSync('7z', a, { stdio: 'ignore' }); } catch { throw new Error('the encrypted file could not be made or opened again'); } }, tmp = `${out}.part`, back = mkdtempSync(join(tmpdir(), 'td-check-'));
  try { zip('a', '-t7z', '-mhe=on', `-p${password}`, tmp, `${dir}/.`); zip('x', `-p${password}`, `-o${back}`, tmp);
    const all = readdirSync(dir); if (all.length !== readdirSync(back).length || all.some((f) => sha(join(dir, f)) !== sha(join(back, f)))) throw new Error('the encrypted file differs from the copy'); renameSync(tmp, out);
  } finally { rmSync(back, { recursive: true, force: true }); rmSync(tmp, { force: true }); }
}

export function checkServer({ BACKUP_DB_URL, BACKUP_DB_PASSWORD }, { live = connection(BACKUP_DB_URL, BACKUP_DB_PASSWORD), say = console.log } = {}) {
  psql(live, serverSql()); say(`The server proved that it is Supabase and answered as ${LOGIN}, on Postgres ${LIVE}. It can read the ${names.length} application tables, read no others and change none. Nothing was copied.`);
}
export async function run(out, { BACKUP_DB_URL, BACKUP_DB_PASSWORD, BACKUP_PASSWORD }, { live = connection(BACKUP_DB_URL, BACKUP_DB_PASSWORD), say = console.log } = {}) {
  checkPassword(BACKUP_PASSWORD, BACKUP_DB_PASSWORD); if (existsSync(out)) throw new Error('that file already exists; a backup never overwrites another');
  const { VERSION, startPostgres } = await import('../test/postgres.mjs'); if (VERSION !== LIVE) throw new Error(`Postgres ${LIVE} is needed here, the version of the live database`);
  const top = mkdtempSync(join(tmpdir(), 'td-backup-')), dir = join(top, 'copy'); let pg;
  try {
    psql(live, serverSql()); takeCopy(live, dir); say(`1. Copied all ${names.length} tables in one read-only transaction.`);
    pg = startPostgres(); pg.build('a'); proveCopy(dir, pg.env('a')); say('2. Restored into a separate temporary database: every record is identical.');
    lock(dir, resolve(out), BACKUP_PASSWORD); say('3. Encrypted, opened again and checked. The open copy is deleted.');
  } finally { pg?.stop(); rmSync(top, { recursive: true, force: true }); }
}
if (process.argv[1] === import.meta.filename) {
  try { if (!process.argv[2]) throw new Error('give the name of a new file'); if (process.argv[2] === '--check') checkServer(process.env); else await run(process.argv[2], process.env); } catch (e) { console.error(`Backup stopped: ${e.message}`); process.exitCode = 1; }
}
