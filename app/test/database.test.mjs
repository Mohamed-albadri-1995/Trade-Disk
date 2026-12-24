// The real access rules, and backup and restore, on a real Postgres (test/postgres.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BIN, startPostgres } from './postgres.mjs';
import { TABLES, connection, fingerprintSql, lock, proveCopy, psql, restoreSql, run, snapshotSql, takeCopy } from '../tools/backup.mjs';

// On GitHub Postgres must be there: a skipped access test must not look like a passed one.
const skip = BIN ? false : process.env.CI ? false : 'Postgres is not installed here', live = JSON.parse(readFileSync(new URL('./fixtures/live-shape.json', import.meta.url)));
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

before(() => { if (skip) return; pg = startPostgres(); pg.build('a'); pg.sql(`insert into auth.users values ('${A}'),('${B}'); insert into public.profile (id, email, role) values ('${A}','a@example.com','member'),('${B}','b@example.com','member');`, 'a');
  for (const t of owned) for (const [o, n] of [[A, 1], [A, 2], [B, 1]]) pg.sql(row(t, o, n), 'a');
  for (const t of [...shared, 'app_secret']) pg.sql(row(t, A, 1), 'a'); });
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

const folder = (fn) => async () => { const dir = mkdtempSync(join(tmpdir(), 'td-test-')); try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } }, PASS = 'correct horse battery staple 42';
const accounts = (db) => pg.sql(`insert into auth.users values ('${A}'),('${B}')`, db);
test('backup: every record comes back exactly, a damaged file is refused, nothing is overwritten', { skip }, folder((dir) => {
  const to = join(dir, 'copy'), env = pg.env('a');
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
  takeCopy(pg.env('a'), to, script.replace(first, `\\! psql -X -q -v ON_ERROR_STOP=1 -f '${other}'\n${first}`)); const now = pg.sql(fingerprintSql(), 'a'); for (const t of ['setup', 'trade', 'day_note']) assert.notEqual(now.match(`${t}\\|.*`)[0], was.match(`${t}\\|.*`)[0], `${t} really changed meanwhile`);
  assert.equal(readFileSync(join(to, 'fingerprint.txt'), 'utf8').trim(), was); proveCopy(to, pg.env('c')); assert.equal(pg.sql(fingerprintSql(), 'c'), was);
}));
test('backup: it cannot change the database, hide rows or miss a table, and errors show no records', { skip }, folder((dir) => {
  const env = pg.env('a'), was = pg.sql(fingerprintSql(), 'a'), with_ = (n, sql) => () => takeCopy(env, join(dir, n), snapshotSql(join(dir, n)).replace('\ncommit;', `\n${sql};\ncommit;`));
  for (const [i, sql] of ['delete from public.trade', 'update public.profile set role=role', 'create table public.x (a int)', 'truncate public.trade'].entries()) assert.throws(with_(`w${i}`, sql), /read-only/, sql); assert.equal(pg.sql(fingerprintSql(), 'a'), was);
  pg.sql('create table public.newcomer (a int)', 'a'); assert.throws(() => takeCopy(env, join(dir, 'n')), /other tables/); pg.sql('drop table public.newcomer', 'a');
  pg.sql(`create role reader login; grant usage on schema auth to reader; grant select on all tables in schema public to reader; grant select on auth.users to reader`, 'a'); assert.throws(() => takeCopy({ ...env, PGUSER: 'reader' }, join(dir, 'r')), /may not read every record/);
  assert.throws(() => psql(env, `select 'my private note'::uuid`), (e) => /22P02/.test(e.message) && !/private/.test(e.message)); assert.throws(() => psql({ ...env, PGHOST: join(dir, 'none') }, 'select 1'), /could not connect/);
}));
test('backup: the address is read as Supabase gives it, and the wrong kind is refused', () => {
  const want = { PGUSER: 'postgres.ref', PGHOST: 'x.pooler.supabase.com', PGPORT: '5432', PGDATABASE: 'postgres', PGPASSWORD: 'p@:/ s', PGSSLMODE: 'require' }; for (const p of ['[YOUR-PASSWORD]', 'p@:/w']) assert.deepEqual(connection(`postgresql://postgres.ref:${p}@x.pooler.supabase.com:5432/postgres`, 'p@:/ s'), want);
  assert.throws(() => connection('postgresql://postgres.ref:[YOUR-PASSWORD]@x.pooler.supabase.com:6543/postgres', 'x'), /Session pooler/); for (const [u, p] of [[undefined, 'x'], ['https://x', 'x'], ['postgresql://a:b@c:5432/d', '']]) assert.throws(() => connection(u, p), /set BACKUP_DB_URL/);
});
const zip = spawnSync('7z', ['i']).error ? (process.env.CI ? false : '7z is not installed here') : false;
test('backup: from start to end; only an encrypted file is left, and the log shows no records', { skip: skip || zip }, folder(async (dir) => {
  const out = join(dir, 'b.7z'), log = [], left = () => readdirSync(tmpdir()).filter((f) => /^td-(backup|check)-/.test(f)).length, before_ = left(), opts = { live: pg.env('a'), say: (x) => log.push(x) };
  await assert.rejects(run(out, { BACKUP_PASSWORD: 'short' }, opts), /20 characters/); assert.ok(!existsSync(out)); await run(out, { BACKUP_PASSWORD: PASS }, opts); assert.deepEqual([log.length, left()], [3, before_]); assert.doesNotMatch(log.join(), /example|k1|\|/);
  const open = (p) => spawnSync('7z', ['l', `-p${p}`, out], { encoding: 'utf8' }); assert.notEqual(open('wrong').status, 0); assert.doesNotMatch(open('wrong').stdout, /trade\.copy/, 'even the table names are hidden'); assert.match(open(PASS).stdout, /trade\.copy/); assert.ok(!readFileSync(out).includes('a@example.com'));
  const back = join(dir, 'back'); mkdirSync(back); execFileSync('7z', ['x', `-p${PASS}`, `-o${back}`, out], { stdio: 'ignore' }); pg.build('d'); proveCopy(back, pg.env('d')); assert.equal(pg.sql(fingerprintSql(), 'd'), pg.sql(fingerprintSql(), 'a'));
  await assert.rejects(run(out, { BACKUP_PASSWORD: PASS }, opts), /already exists/); assert.throws(() => lock(back, out, PASS), /already exists/); assert.throws(() => lock(back, join(dir, 'x.7z'), 'short'), /20 characters/);
  await assert.rejects(run(join(dir, 'c.7z'), { BACKUP_PASSWORD: PASS }, { ...opts, live: { ...pg.env('a'), PGDATABASE: 'nope' } }), /could not connect/); assert.deepEqual([existsSync(join(dir, 'c.7z')), left()], [false, before_], 'a failure leaves nothing behind');
}));
