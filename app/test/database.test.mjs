// The real access rules, and backup and restore, on a real Postgres (test/postgres.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BIN, VERSION, startPostgres } from './postgres.mjs';
import { SUPABASE_URL } from '../lib/supabase.mjs';
import { TABLES, checkPassword, checkServer, serverSql, connection, fingerprintSql, lock, proveCopy, psql, restoreSql, run, snapshotSql, takeCopy } from '../tools/backup.mjs';

// On GitHub Postgres must be there: a skipped access test must not look like a passed one.
const skip = BIN ? false : process.env.CI ? false : 'Postgres 17 is not installed here', live = JSON.parse(readFileSync(new URL('./fixtures/live-shape.json', import.meta.url)));
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
const owned = Object.keys(TABLES).filter((t) => /owner_id/.test(live.columns[t])), shared = ['app_setting', 'source_group', 'radar_groups', 'radar_market', 'radar_stock'];
let pg;
// one valid row for a table, from its column list
const FIXED = { side: 'Long', asset_type: 'stock', status: { trade: 'Open', lab_playbook: 'draft' } };
function row(table, owner, n = 1) {
  const cols = live.columns[table].split(', ').filter((c) => /not null/.test(c) && (!/default/.test(c) || TABLES[table].split(',').includes(c.split(' ')[0]))), names = [], vals = [];
  for (const c of cols) { const [name, ...type] = c.split(' '), t = type.join(' '), f = typeof FIXED[name] === 'object' ? FIXED[name][table] : FIXED[name]; names.push(`"${name}"`); vals.push(name === 'owner_id' ? `'${owner}'` : f ? `'${f}'` : /^uuid/.test(t) ? `'${owner}'` : /^json/.test(t) ? `'{"a":1.10,"é":"x$$y\\n"}'` : /^timestamp/.test(t) ? `'2026-11-01 05:30:00.12345${n}+00'` : /^(int|double)/.test(t) ? `${n}` : /^bool/.test(t) ? 'true' : `'k${n}'`); }
  return `insert into public.${table} (${names}) values (${vals})`;
}
const denied = (fn) => { try { fn(); } catch (e) { return /permission denied|row-level security/.test(String(e.stderr)); } return false; };

// the live tables belong to an administrator that is no superuser, as in Supabase; that one runs the two login files
const file = (f) => readFileSync(new URL(`../db/supabase/${f}`, import.meta.url), 'utf8'), asAdmin = (f, p = pg, db = 'a') => p.sql(`set session authorization boss;\n${file(f)}`, db);
const admin = (p, db = 'a') => { p.sql(`do $$ declare t text; begin if not exists (select from pg_roles where rolname='boss') then create role boss login createrole createdb bypassrls; end if; alter schema public owner to boss; for t in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I owner to boss', t); end loop; end $$;`, db); return asAdmin('backup-login.sql', p, db); };
const login = (db = 'a') => ({ ...pg.env(db), PGUSER: 'trade_backup' });

before(() => { if (skip) return; pg = startPostgres(); pg.build('a'); pg.sql(`insert into auth.users values ('${A}'),('${B}'); insert into public.profile (id, email, role) values ('${A}','a@example.com','member'),('${B}','b@example.com','member');`, 'a');
  for (const t of owned) for (const [o, n] of [[A, 1], [A, 2], [B, 1]]) pg.sql(row(t, o, n), 'a');
  for (const t of [...shared, 'app_secret']) pg.sql(row(t, A, 1), 'a'); admin(pg); });
after(() => pg?.stop());

// (contype n: from version 18 Postgres also lists each "not null" here; the columns above compare those)
test('database: the repository rebuilds the same tables, constraints and access rules as the live one', { skip }, () => {
  const got = JSON.parse(pg.sql(`select json_build_object(
    'columns',(select json_object_agg(t,c) from (select c.relname t, string_agg(a.attname||' '||format_type(a.atttypid,a.atttypmod)||case when a.attnotnull then ' not null' else '' end||coalesce(' default '||pg_get_expr(d.adbin,d.adrelid),''),', ' order by a.attname) c from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where nspname='public' and relkind='r' group by 1) q),
    'constraints',(select json_agg(conrelid::regclass||': '||pg_get_constraintdef(oid)) from pg_constraint where connamespace='public'::regnamespace and contype<>'n'),
    'policies',(select json_agg(tablename||' | '||policyname||' | '||cmd||' | '||array_to_string(roles,',')) from pg_policies where schemaname='public'),
    'rules',(select json_agg(tablename||' '||cmd||' '||coalesce(qual,'')||' / '||coalesce(with_check,'')) from pg_policies where schemaname='public'),
    'open',(select json_agg(relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='r' and not relrowsecurity))`, 'a'));
  assert.deepEqual(Object.keys(got.columns).sort(), Object.keys(live.columns).sort()); for (const t of Object.keys(live.columns)) assert.equal(got.columns[t], live.columns[t], t);
  assert.deepEqual(got.constraints.sort(), [...live.constraints].sort()); assert.deepEqual(got.policies.sort(), [...live.policies].sort()); assert.deepEqual(got.rules.map((x) => x.replace(/\s+/g, ' ').trim()).sort(), live.rules.map((x) => x.trim()).sort(), 'word for word');
  assert.equal(got.open, null, 'every table has access rules on');
  assert.deepEqual(Object.keys(TABLES).sort(), Object.keys(live.columns).sort(), 'the backup covers every table');
});

test('database: each account reads only its own rows, in every private table', { skip }, () => {
  for (const t of owned) { assert.equal(pg.as(A, `select count(*), count(distinct owner_id), min(owner_id::text) from public.${t}`), `2|1|${A}`, t); assert.equal(pg.as(B, `select count(*) from public.${t}`), '1', t); }
  assert.equal(pg.as(A, 'select string_agg(id::text, chr(44)) from public.profile'), A);
});

test('database: an account cannot add, change, take over or delete another account’s rows', { skip }, () => {
  for (const t of owned) {
    assert.ok(denied(() => pg.as(A, row(t, B, 9))), `${t}: insert for someone else`);
    assert.equal(pg.as(A, `with x as (delete from public.${t} where owner_id='${B}' returning 1) select count(*) from x`), '0', `${t}: delete`);
    assert.equal(pg.as(A, `with x as (update public.${t} set owner_id='${A}' where owner_id='${B}' returning 1) select count(*) from x`), '0', `${t}: take over`);
    assert.ok(denied(() => pg.as(A, `update public.${t} set owner_id='${B}' where owner_id='${A}'`)), `${t}: give away`);
  }
  for (const t of owned) assert.equal(pg.sql(`select count(*) from public.${t}`, 'a'), '3', t);
});

test('database: signed out sees nothing; a member cannot change shared settings, roles or read secrets', { skip }, () => {
  for (const t of [...owned, ...shared, 'profile']) { let n = '0'; try { n = pg.as(null, `select count(*) from public.${t}`); } catch (e) { assert.match(String(e.stderr), /permission denied/); } assert.equal(n, '0', t); }
  for (const t of shared) { assert.equal(pg.as(A, `select count(*) from public.${t}`), '1', t); assert.ok(denied(() => pg.as(A, row(t, A, 5))), `${t}: insert`); assert.equal(pg.as(A, `with x as (delete from public.${t} returning 1) select count(*) from x`), '0', t); }
  assert.ok(denied(() => pg.as(A, 'select * from public.app_secret'))); assert.ok(denied(() => pg.as(A, `update public.profile set role='owner' where id='${A}'`)));
});

const folder = (fn) => async () => { const dir = mkdtempSync(join(tmpdir(), 'td-test-')); try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } }, PASS = 'q7Rv-2mXz-9KdLw-4pTsh-8BnYc-3GfJe';
const accounts = (db) => pg.sql(`insert into auth.users values ('${A}'),('${B}')`, db);
test('backup: every record comes back exactly, a damaged file is refused, nothing is overwritten', { skip }, folder((dir) => {
  const to = join(dir, 'copy'), env = login();
  pg.sql(`update public.radar_register set card='{"p":0.1,"big":12345678901234567890,"n":1.10,"t":"tab\\t quote '' \\\\ \\n é 📈 $b$ \\\\."}'::jsonb; update public.trade set entry=0.1+0.2, qty=1e-7;`, 'a');
  takeCopy(env, to); assert.throws(() => takeCopy(env, to), /EEXIST/); assert.equal(readdirSync(to).length, Object.keys(TABLES).length + 4);
  pg.build('b'); proveCopy(to, pg.env('b')); const was = pg.sql(fingerprintSql(), 'a'); assert.equal(pg.sql(fingerprintSql(), 'b'), was); assert.equal(was.split('\n').length, 29); assert.match(was, /trade\|3\|/);
  assert.throws(() => psql(pg.env('b'), restoreSql(to)), /already there/); pg.build('f'); accounts('f'); pg.sql(row('app_setting', A, 7), 'f'); assert.throws(() => psql(pg.env('f'), restoreSql(to)), /did not come back complete/, 'one other record is there'); assert.equal(pg.sql('select count(*) from public.trade', 'f'), '0', 'and then nothing is written'); pg.sql(`update public.trade set entry=entry+1e-12 where id='k2'`, 'b'); assert.notEqual(pg.sql(fingerprintSql(), 'b'), was, 'the fingerprint notices the smallest change');
  const p = join(to, 'trade.copy'), good = readFileSync(p); writeFileSync(p, good.subarray(0, good.length - 1)); assert.throws(() => restoreSql(to), /trade.copy is missing or damaged/); rmSync(p); assert.throws(() => restoreSql(to), /missing or damaged/);
  // whole files, but one value is not what the database held: only the comparison can see it
  const bad = good.toString().replace('1e-07', '2e-07'); assert.notEqual(bad, good.toString()); writeFileSync(p, bad); const f = join(to, 'manifest.json'), m = JSON.parse(readFileSync(f)); m.files['trade.copy'] = createHash('sha256').update(bad).digest('hex'); writeFileSync(f, JSON.stringify(m)); pg.build('e'); assert.throws(() => proveCopy(to, pg.env('e')), /differ from the original/);
}));
test('backup: one moment only; what others write during the copy is not in it', { skip }, folder((dir) => {
  const to = join(dir, 'copy'), was = pg.sql(fingerprintSql(), 'a'), first = `\\copy public.setup `, other = join(dir, 'other.sql');
  writeFileSync(other, `insert into public.setup (owner_id, id${/name text not null/.test(live.columns.setup) ? ', name' : ''}) select owner_id, 'late'${/name text not null/.test(live.columns.setup) ? ", 'late'" : ''} from public.setup limit 1; update public.trade set entry=99; delete from public.day_note;`);
  const script = snapshotSql(to); assert.equal(script.split(first).length, 2); pg.build('c');
  takeCopy(login(), to, script.replace(first, `\\! psql -U postgres -X -q -v ON_ERROR_STOP=1 -f '${other}'\n${first}`)); const now = pg.sql(fingerprintSql(), 'a'); for (const t of ['setup', 'trade', 'day_note']) assert.notEqual(now.match(`${t}\\|.*`)[0], was.match(`${t}\\|.*`)[0], `${t} really changed meanwhile`);
  assert.equal(readFileSync(join(to, 'fingerprint.txt'), 'utf8').trim(), was); proveCopy(to, pg.env('c')); assert.equal(pg.sql(fingerprintSql(), 'c'), was);
}));
test('backup: it cannot change the database, hide rows or miss a table, and errors show no records', { skip }, folder((dir) => {
  const env = login(), was = pg.sql(fingerprintSql(), 'a'), begin = snapshotSql(dir).split('\n')[0];
  for (const sql of ['delete from public.trade', 'update public.profile set role=role', 'create table public.x (a int)', 'truncate public.trade']) assert.throws(() => psql(pg.env('a'), `${begin}\n${sql};\ncommit;`), /read-only/, `even an administrator, inside it: ${sql}`); assert.equal(pg.sql(fingerprintSql(), 'a'), was);
  pg.sql('create table public.newcomer (a int)', 'a'); assert.throws(() => takeCopy(env, join(dir, 'n')), /other tables/); pg.sql('drop table public.newcomer', 'a');
  pg.sql('alter role trade_backup nobypassrls', 'a'); assert.throws(() => takeCopy(env, join(dir, 'r')), /may not read every record/); pg.sql('alter role trade_backup bypassrls', 'a');
  assert.throws(() => psql(env, `select 'my private note'::uuid`), (e) => /22P02/.test(e.message) && !/private/.test(e.message)); assert.throws(() => psql({ ...env, PGHOST: join(dir, 'none') }, 'select 1'), /could not connect/);
}));
test('backup login: it reads the application tables and can do nothing else, even outside the tool', { skip }, () => {
  const env = login(), no = (sql) => assert.throws(() => psql(env, `set default_transaction_read_only=off;\n${sql};`), /code 42501|may not read/, sql), was = pg.sql(fingerprintSql(), 'a');
  assert.equal(psql(env, `begin; set local timezone='UTC';\n${fingerprintSql()};\ncommit;`), pg.sql(`set timezone='UTC'; ${fingerprintSql()}`, 'a'), 'every row of every account');
  for (const t of Object.keys(TABLES)) { const col = live.columns[t].split(' ')[0]; for (const sql of [`insert into public.${t} default values`, `update public.${t} set ${col}=${col}`, `delete from public.${t}`, `truncate public.${t}`, `drop table public.${t}`, `alter table public.${t} disable row level security`]) no(sql); }
  for (const sql of ['select * from auth.users', 'select id from auth.users', 'create table public.x (a int)', 'create schema x', 'create role x', 'create database x', 'alter role trade_backup createrole', 'set role boss', 'set role service_role', "copy public.trade to program 'cat'", "select pg_read_file('/etc/passwd')"]) no(sql); assert.equal(pg.sql(fingerprintSql(), 'a'), was);
  const rights = () => pg.sql("select string_agg(relname || relacl::text, ',' order by relname) from pg_class where relnamespace='public'::regnamespace", 'a'), had = rights(); psql(env, 'set default_transaction_read_only=off; grant select on public.trade to public;'); assert.equal(rights(), had, 'it cannot pass its reading right on (Postgres only warns)');
});
test('backup login: the tool refuses any login that can do more', { skip }, folder((dir) => {
  let n = 0; const more = (env = login()) => assert.throws(() => takeCopy(env, join(dir, `m${n++}`)), /can do more than read/); more(pg.env('a')); more({ ...login(), PGUSER: 'boss' });
  pg.sql('create schema storage; create table storage.objects (a int); create function public.sly() returns int language sql security definer as $$ select 1 $$; revoke execute on function public.sly() from public; create view public.peek as select 1 as a; revoke all on public.peek from public', 'a');
  for (const [give, take] of [...['update on public.trade', 'delete on public.trade', 'update (note) on public.day_note', 'create on schema public', 'create on database a'].map((x) => [`grant ${x} to public`, `revoke ${x} from public`]), ...['delete', 'truncate'].map((x) => [`grant ${x} on public.trade to trade_backup`, `revoke ${x} on public.trade from trade_backup`]), ['grant update on public.trade to trade_backup', 'revoke update on public.trade from trade_backup'], ['grant update (note) on public.day_note to trade_backup', 'revoke update (note) on public.day_note from trade_backup'], ['grant create on schema public to trade_backup', 'revoke create on schema public from trade_backup'], ['grant create on database a to trade_backup', 'revoke create on database a from trade_backup'], ['alter role trade_backup createrole', 'alter role trade_backup nocreaterole'], ['alter role trade_backup createdb', 'alter role trade_backup nocreatedb'], ['alter role trade_backup replication', 'alter role trade_backup noreplication'], ['grant service_role to trade_backup', 'revoke service_role from trade_backup'],
    ['grant usage on schema auth to trade_backup; grant select (id) on auth.users to trade_backup', 'revoke usage on schema auth from trade_backup; revoke select (id) on auth.users from trade_backup'], ['grant usage on schema storage to trade_backup; grant select on storage.objects to trade_backup', 'revoke usage on schema storage from trade_backup; revoke select on storage.objects from trade_backup'], ['grant select on public.peek to trade_backup', 'revoke select on public.peek from trade_backup'], ['grant execute on function public.sly() to trade_backup', 'revoke execute on function public.sly() from trade_backup']]) { pg.sql(give, 'a'); more(); pg.sql(take, 'a'); }
  pg.sql('drop schema storage cascade; drop function public.sly(); drop view public.peek', 'a'); takeCopy(login(), join(dir, 'ok'));
}));
test('backup login: a right in any other schema, on any kind of object, is refused too', { skip }, folder((dir) => {
  let n = 0; const env = login(), fine = () => { psql(env, serverSql()); takeCopy(env, join(dir, `f${n++}`)); }, more = (why) => { assert.throws(() => psql(env, serverSql()), /can do more than read/, why); assert.throws(() => takeCopy(env, join(dir, `m${n++}`)), /can do more than read/, why); }; fine();
  pg.sql(`create schema custom; create schema "Odd name"; create table custom.t (a int, b int); create table "Odd name"."T" (a int); create table custom.trade (a int); create view custom.v as select * from public.trade; create materialized view custom.m as select 1 as a; create sequence custom.s; create sequence public.counter; create table custom.parts (a int) partition by list (a);
    create function custom.sly() returns bigint language sql security definer as $$ select count(*) from auth.users $$; create function custom.plain() returns int language sql as $$ select 1 $$; create function custom.fires() returns trigger language plpgsql security definer as $$ begin return new; end $$; create procedure custom.act() language sql security definer as $$ select 1 $$; revoke execute on all routines in schema custom from public;
    create foreign data wrapper far; create server away foreign data wrapper far; create foreign table custom.ft (a int) server away;`, 'a');
  // everyone may enter these schemas, so each right below is judged by itself
  pg.sql('grant usage on schema custom to trade_backup', 'a'); more('entering another schema'); pg.sql('revoke usage on schema custom from trade_backup; grant usage on schema custom, "Odd name" to public', 'a'); fine();
  for (const who of ['trade_backup', 'public']) {   // a right given to everyone is a right of this login
    for (const what of ['select on custom.t', 'select (b) on custom.t', 'select on "Odd name"."T"', 'select on custom.trade', 'select on custom.v', 'select on custom.m', 'select on custom.parts', 'select on custom.ft', 'insert on custom.t', 'delete on custom.t', 'truncate on custom.t', 'maintain on custom.t', 'maintain on public.trade', 'maintain on public.radar_stock', 'references on custom.t', 'trigger on custom.t', 'usage on foreign data wrapper far', 'usage on sequence custom.s', 'select on sequence custom.s', 'update on sequence custom.s', 'select on sequence public.counter', 'usage on foreign server away', 'create on schema custom', 'execute on function custom.sly()', 'execute on procedure custom.act()']) { pg.sql(`grant ${what} to ${who}`, 'a'); more(`${what} to ${who}`); pg.sql(`revoke ${what} from ${who}`, 'a'); }
    fine();
  }
  pg.sql('grant execute on function custom.plain(), custom.fires() to public', 'a'); fine();   // these give nothing
  pg.sql('alter table custom.t owner to trade_backup; revoke all on custom.t from trade_backup', 'a'); more('an owner can give itself every right back'); pg.sql('alter table custom.t owner to postgres; create schema mine authorization trade_backup', 'a'); more('owns a schema'); pg.sql('drop schema mine; drop schema custom, "Odd name" cascade; drop sequence public.counter; drop server away; drop foreign data wrapper far', 'a'); fine();
}));
test('backup login: owning anything, or passing its rights on, is refused, whatever the kind of object', { skip }, folder((dir) => {
  let n = 0; const env = login(), fine = () => { psql(env, serverSql()); takeCopy(env, join(dir, `f${n++}`)); }, more = (why) => { assert.throws(() => psql(env, serverSql()), /can do more than read/, why); assert.throws(() => takeCopy(env, join(dir, `m${n++}`)), /can do more than read/, why); }; fine();
  pg.sql(`create schema own; create function own.f() returns int language sql as $$ select 1 $$; create procedure own.p() language sql as $$ select 1 $$; create aggregate own.agg(int) (sfunc = int4pl, stype = int); create type own.e as enum ('a'); create type own.c as (a int); create domain own.d as int; create sequence own.s; create view own.v as select 1 as a; create collation own.col from "C"; create operator own.=== (leftarg = int, rightarg = int, function = int4eq); create text search dictionary own.dict (template = simple); create statistics own.st on day, ticker from public.radar_register;
    create foreign data wrapper far; create server away foreign data wrapper far; create publication pub; select lo_create(4242)`, 'a'); pg.sql('create database other');
  for (const o of ['function own.f()', 'procedure own.p()', 'aggregate own.agg(int)', 'type own.e', 'type own.c', 'domain own.d', 'sequence own.s', 'view own.v', 'collation own.col', 'operator own.=== (int, int)', 'text search dictionary own.dict', 'statistics own.st', 'server away', 'publication pub', 'large object 4242', 'schema own', 'database other']) { pg.sql(`alter ${o} owner to trade_backup`, 'a'); more(`owner of ${o}`); pg.sql(`alter ${o} owner to postgres`, 'a'); }
  pg.sql('alter role trade_backup superuser; alter foreign data wrapper far owner to trade_backup; alter role trade_backup nosuperuser', 'a'); more('owner of a foreign data wrapper'); pg.sql('alter foreign data wrapper far owner to postgres', 'a'); fine();
  for (const g of ['select on public.trade', 'select (id) on public.trade', 'usage on schema public']) { pg.sql(`grant ${g} to trade_backup with grant option`, 'a'); more(`may pass on ${g}`); pg.sql(`revoke ${g} from trade_backup; grant usage on schema public to trade_backup; grant select on public.trade to trade_backup`, 'a'); fine(); }
  // owner of one of the 29 tables, with no more than reading written on it
  pg.sql('alter table public.trade owner to trade_backup; revoke all on public.trade from trade_backup; grant select on public.trade to trade_backup', 'a'); more('owner of an application table'); pg.sql('alter table public.trade owner to boss; grant all on public.trade to boss; grant select on public.trade to trade_backup', 'a'); fine();
  // the public schema has the same number in every database
  pg.sql('grant usage on schema public to trade_backup', 'other'); more('a schema in another database'); pg.sql('revoke usage on schema public from trade_backup', 'other'); fine();
  for (const g of ['connect on database a', 'temporary on database a', 'connect on database other', 'usage on type own.e', 'execute on function own.f()', 'usage on language plpgsql', 'select on pg_catalog.pg_authid', 'set on parameter log_statement', 'select on large object 4242']) for (const on of ['', ' with grant option']) { pg.sql(`grant ${g} to trade_backup${on}`, 'a'); more(g + on); pg.sql(`revoke ${g} from trade_backup`, 'a'); }
  for (const g of ['select on large object 4242', 'set on parameter log_statement', 'create on tablespace pg_default']) { pg.sql(`grant ${g} to public`, 'a'); more(`${g} to public`); pg.sql(`revoke ${g} from public`, 'a'); }
  pg.sql('alter default privileges in schema own grant select on tables to trade_backup', 'a'); more('rights on future tables'); pg.sql('alter default privileges in schema own revoke select on tables from trade_backup', 'a');
  pg.sql('create policy mine on public.trade for select to trade_backup using (true)', 'a'); more('an access rule of its own'); pg.sql('drop policy mine on public.trade', 'a');
  pg.sql('select lo_unlink(4242); drop publication pub; drop server away; drop foreign data wrapper far; drop schema own cascade', 'a'); pg.sql('drop database other'); fine();
}));
test('backup login: rights that everyone would get on future tables, sequences or schemas are refused', { skip }, folder((dir) => {
  let n = 0; const env = login(), fine = () => { psql(env, serverSql()); takeCopy(env, join(dir, `f${n++}`)); }, more = (why) => { assert.throws(() => psql(env, serverSql()), /can do more than read/, why); assert.throws(() => takeCopy(env, join(dir, `m${n++}`)), /can do more than read/, why); };
  pg.sql('create schema later', 'a'); const defaults = (rest) => pg.sql(`alter default privileges ${rest}`, 'a'), rows = () => pg.sql('select count(*) from pg_default_acl, aclexplode(defaclacl) where grantee=0', 'a'); fine(); assert.equal(rows(), '0');
  for (const who of ['', 'for role boss ']) for (const where of ['', 'in schema public ', 'in schema later ']) for (const right of ['select on tables', 'maintain on tables', 'insert on tables', 'select on sequences', 'usage on sequences', 'update on sequences', ...(where ? [] : ['usage on schemas', 'create on schemas'])]) { defaults(`${who}${where}grant ${right} to public`); assert.equal(rows(), '1'); more(`${who}${where}${right}`); defaults(`${who}${where}revoke ${right} from public`); assert.equal(rows(), '0'); }
  // what the refusal is about: a table made later is open to the login at once
  defaults('in schema later grant select on tables to public'); pg.sql('grant usage on schema later to public; create table later.t as select 7 as a', 'a'); assert.equal(psql(env, 'select a from later.t'), '7'); defaults('in schema later revoke select on tables from public'); more('the table itself'); pg.sql('drop table later.t; revoke usage on schema later from public', 'a'); fine();
  // Supabase's own defaults for its named roles, and Postgres's for functions and types, give the login nothing
  defaults('in schema public grant all on tables to anon, authenticated, service_role'); defaults('grant execute on functions to anon'); defaults('grant usage on types to anon'); defaults('in schema later grant execute on functions to public'); assert.notEqual(rows(), '0'); fine();
  defaults('in schema later revoke execute on functions from public'); defaults('revoke execute on functions from anon'); defaults('revoke usage on types from anon'); pg.sql('drop schema later', 'a'); fine();
}));
test('backup login: what any Postgres login can still do is known, and leaves no trace unnoticed', { skip }, () => {
  const env = login(), was = pg.sql(fingerprintSql(), 'a'), off = 'set default_transaction_read_only=off;\n';
  assert.equal(psql(env, `${off}create temporary table mine (a int); insert into mine values (1); select count(*) from mine;`), '1'); assert.equal(psql(env, "select count(*) from pg_class where relname='mine'"), '0', 'gone with the connection'); psql(env, serverSql());
  const id = psql(env, `${off}select lo_create(0);`); assert.throws(() => psql(env, serverSql()), /can do more than read/); assert.throws(() => asAdmin('backup-login-remove.sql'), (e) => /cannot be dropped/.test(e.stderr)); pg.sql(`select lo_unlink(${id})`, 'a'); psql(env, serverSql());
  assert.equal(pg.sql(fingerprintSql(), 'a'), was);
});
test('backup: the server is checked before anything is copied', { skip }, folder(async (dir) => {
  const log = [], opts = { live: login(), say: (x) => log.push(x) }, was = readdirSync(tmpdir()).length; checkServer({}, opts); assert.equal(log.length, 1); assert.match(log[0], /Nothing was copied/); assert.equal(readdirSync(tmpdir()).length, was);
  assert.throws(() => psql({ ...pg.env('a'), PGUSER: 'boss' }, serverSql()), /did not answer as trade_backup/); assert.throws(() => psql(pg.env('a'), `set role trade_backup;\n${serverSql()}`), /did not answer as/, 'acting as it is not being it'); assert.throws(() => psql(login(), serverSql().replace('pg_backend_pid()::text, false', "'1', false")), /one lasting connection/);
  for (const [change, back] of [['alter role trade_backup nobypassrls', 'alter role trade_backup bypassrls'], ['revoke select on public.trade from trade_backup', 'grant select on public.trade to trade_backup']]) { pg.sql(change, 'a'); assert.throws(() => psql(login(), serverSql()), /may not read every record/); pg.sql(back, 'a'); }
  // the backup itself starts with the same check
  const out = join(dir, 'b.7z'); await assert.rejects(run(out, { BACKUP_PASSWORD: PASS }, { live: { ...pg.env('a'), PGUSER: 'boss' }, say() {} }), /did not answer as trade_backup/); assert.ok(!existsSync(out));
}));
test('backup: the workflow needs no outside package, and only checks unless told to make the backup', () => {
  for (const f of ['../tools/backup.mjs', './postgres.mjs']) for (const [, from] of readFileSync(new URL(f, import.meta.url), 'utf8').matchAll(/(?:^import (?:.* from )?|import\()'([^']+)'/gm)) assert.ok(/^node:|^\.\.\/test\/postgres\.mjs$/.test(from), from);
  const w = readFileSync(new URL('../../.github/workflows/backup.yml', import.meta.url), 'utf8'), steps = w.split(/\n      - /).slice(1), only = /if: inputs\.what == 'make the backup'/; assert.match(w, /default: check only/); assert.doesNotMatch(w, /\n  (push|pull_request|schedule|workflow_run)/); assert.match(w, /if: github\.ref == 'refs\/heads\/main'/);
  for (const s of steps) assert.equal(only.test(s), /trade-disk-backup\.7z/.test(s), s.split('\n')[0]); assert.equal(steps.filter((s) => /--check/.test(s) && !only.test(s) && !/BACKUP_PASSWORD/.test(s)).length, 1);
});
test('backup login: made with a new random password each time, and removed without a trace', { skip }, () => {
  const gone = () => pg.sql("select count(*) from pg_roles where rolname='trade_backup'", 'a'), make = () => asAdmin('backup-login.sql'), remove = () => asAdmin('backup-login-remove.sql');
  assert.throws(make, (e) => /already exists: run backup-login-remove/.test(e.stderr), 'an existing login may have old rights'); remove(); const a = make(); remove(); const b = make(); assert.match(a, /^[0-9a-f]{64}$/); assert.match(b, /^[0-9a-f]{64}$/); assert.notEqual(a, b); assert.equal(pg.sql("select rolvaliduntil between now() + interval '47 hours' and now() + interval '49 hours' from pg_authid where rolname='trade_backup'", 'a'), 't');
  assert.deepEqual([...file('backup-login.sql').match(/grant select on (.*) to trade_backup/)[1].matchAll(/public\.(\w+)/g)].map((m) => m[1]), Object.keys(TABLES)); const was = pg.sql(fingerprintSql(), 'a');
  // an old right somewhere else: the login can neither be removed quietly nor taken over, so it is seen
  pg.sql('create schema old; create table old.notes (a int); grant usage on schema old to trade_backup; grant select on old.notes to trade_backup', 'a'); assert.throws(remove, (e) => /cannot be dropped/.test(e.stderr)); assert.throws(make, (e) => /already exists/.test(e.stderr)); assert.equal(gone(), '1'); psql(login(), 'select count(*) from public.trade'); assert.throws(() => psql(login(), serverSql()), /can do more than read/); pg.sql('drop schema old cascade', 'a');
  remove(); assert.equal(gone(), '0'); assert.throws(() => psql(login(), 'select 1'), /could not connect/); assert.equal(pg.sql(fingerprintSql(), 'a'), was); admin(pg);
});
test('backup: it signs in only to a server that proves who it is', { skip }, folder((dir) => {
  const p = startPostgres({ tls: true }); try {
    p.build('a'); const PGPASSWORD = admin(p), real = connection('postgresql://postgres.ahuqsbkzeyxwtxzjnaug:[YOUR-PASSWORD]@x.pooler.supabase.com:5432/a', PGPASSWORD), env = { ...real, PGUSER: 'trade_backup', PGHOST: 'localhost', PGPORT: p.port, PGSSLROOTCERT: join(p.dir, 'ca.crt') }, stop = (x, why = /could not prove that it is Supabase/) => assert.throws(() => psql({ ...env, ...x }, 'select 1'), why);
    assert.equal(psql(env, 'select ssl from pg_stat_ssl where pid=pg_backend_pid()'), 't'); takeCopy(env, join(dir, 'copy'));
    stop({ PGSSLROOTCERT: join(p.dir, 'other.crt') }); stop({ PGSSLROOTCERT: real.PGSSLROOTCERT }); stop({ PGHOST: '127.0.0.1' }); stop({ PGSSLROOTCERT: join(dir, 'missing.crt') }); stop({ PGPASSWORD: 'wrong' }, /check the address and the password/);
    p.sql('alter system set ssl=off'); p.sql('select pg_reload_conf()'); p.sql('select pg_sleep(0.5)'); assert.equal(p.sql('show ssl'), 'off'); stop({});
  } finally { p.stop(); }
}));
test('backup: tested on the version of the live database, and refused on another', { skip }, folder((dir) => {
  assert.equal(VERSION, 17); assert.match(pg.sql('show server_version', 'a'), /^17\./); const s = snapshotSql(join(dir, 'x')); assert.ok(s.includes('10000 <> 17 ')); assert.throws(() => takeCopy(login(), join(dir, 'x'), s.replace('10000 <> 17 ', '10000 <> 18 ')), /not Postgres 17/);
}));
test('backup: only Supabase’s address and its own login are used, with full certificate checking', () => {
  const ca = new URL('../db/supabase/supabase-ca.crt', import.meta.url).pathname, want = { PGUSER: 'trade_backup.ahuqsbkzeyxwtxzjnaug', PGHOST: 'x.pooler.supabase.com', PGPORT: '5432', PGDATABASE: 'postgres', PGPASSWORD: 'p@:/ s', PGSSLMODE: 'verify-full', PGSSLROOTCERT: ca }; for (const p of ['[YOUR-PASSWORD]', 'p@:/w']) assert.deepEqual(connection(`postgresql://postgres.ahuqsbkzeyxwtxzjnaug:${p}@x.pooler.supabase.com:5432/postgres`, 'p@:/ s'), want); assert.equal(connection('postgresql://postgres.ahuqsbkzeyxwtxzjnaug@x.pooler.supabase.com:5432/postgres?sslmode=disable', 'x').PGSSLMODE, 'verify-full');
  assert.equal(new URL(SUPABASE_URL).hostname, `${want.PGUSER.split('.')[1]}.supabase.co`, 'the project the app uses'); assert.throws(() => connection('postgresql://postgres.abcdefghijklmnopqrst:b@x.pooler.supabase.com:5432/postgres', 'x'), /another Supabase project/);
  const c = new X509Certificate(readFileSync(ca)); assert.equal(c.fingerprint256.replaceAll(':', ''), '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'); assert.match(c.subject, /Supabase Root 2021 CA/); assert.ok(c.ca && c.verify(c.publicKey));
  assert.throws(() => connection('postgresql://postgres.ahuqsbkzeyxwtxzjnaug:[YOUR-PASSWORD]@x.pooler.supabase.com:6543/postgres', 'x'), /Session pooler/); for (const [u, p] of [[undefined, 'x'], ['https://x', 'x'], ['postgresql://postgres.ahuqsbkzeyxwtxzjnaug:b@evil.com:5432/postgres', 'x'], ['postgresql://postgres.ahuqsbkzeyxwtxzjnaug:b@x.pooler.supabase.com.evil.com:5432/postgres', 'x'], ['postgresql://postgres.ahuqsbkzeyxwtxzjnaug:b@evil.com/x.pooler.supabase.com:5432/postgres', 'x'], ['postgresql://postgres.ahuqsbkzeyxwtxzjnaug:b@x.pooler.supabase.com:5432/postgres', '']]) assert.throws(() => connection(u, p), /set BACKUP_DB_URL/, u);
  checkPassword(PASS, 'other'); for (const p of [undefined, '', PASS.slice(0, 31), 'a'.repeat(40), 'abcabcabc'.repeat(5)]) assert.throws(() => checkPassword(p), /random and have 32/); assert.throws(() => checkPassword(PASS, PASS), /must not be the database password/); assert.throws(() => checkPassword(`${PASS}x`, PASS), /must not be/);
});
const zip = spawnSync('7z', ['i']).error ? (process.env.CI ? false : '7z is not installed here') : false;
test('backup: from start to end; only an encrypted file is left, and the log shows no records', { skip: skip || zip }, folder(async (dir) => {
  const out = join(dir, 'b.7z'), log = [], left = () => readdirSync(tmpdir()).filter((f) => /^td-(backup|check)-/.test(f)).length, before_ = left(), opts = { live: login(), say: (x) => log.push(x) };
  await assert.rejects(run(out, { BACKUP_PASSWORD: 'short' }, opts), /32 characters/); assert.ok(!existsSync(out)); await run(out, { BACKUP_PASSWORD: PASS }, opts); assert.deepEqual([log.length, left()], [3, before_]); assert.doesNotMatch(log.join(), /example|k1|\|/);
  const open = (p) => spawnSync('7z', ['l', `-p${p}`, out], { encoding: 'utf8' }); assert.notEqual(open('wrong').status, 0); assert.doesNotMatch(open('wrong').stdout, /trade\.copy/, 'even the table names are hidden'); assert.match(open(PASS).stdout, /trade\.copy/); assert.ok(!readFileSync(out).includes('a@example.com'));
  const back = join(dir, 'back'); mkdirSync(back); execFileSync('7z', ['x', `-p${PASS}`, `-o${back}`, out], { stdio: 'ignore' }); pg.build('d'); proveCopy(back, pg.env('d')); assert.equal(pg.sql(fingerprintSql(), 'd'), pg.sql(fingerprintSql(), 'a'));
  await assert.rejects(run(out, { BACKUP_PASSWORD: PASS }, opts), /already exists/); assert.throws(() => lock(back, out, PASS), /already exists/); assert.throws(() => lock(back, join(dir, 'x.7z'), 'short'), /32 characters/);
  await assert.rejects(run(join(dir, 'c.7z'), { BACKUP_PASSWORD: PASS }, { ...opts, live: { ...login(), PGDATABASE: 'nope' } }), /could not connect/); assert.deepEqual([existsSync(join(dir, 'c.7z')), left()], [false, before_], 'a failure leaves nothing behind');
}));
