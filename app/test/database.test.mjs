// The real access rules, and backup and restore, on a real Postgres (test/postgres.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BIN, startPostgres } from './postgres.mjs';
import { TABLES, backup, fingerprintSql, restoreSql } from '../tools/backup.mjs';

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

test('backup: every record comes back exactly, a damaged file is refused, nothing is overwritten', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'td-backup-')), to = join(dir, 'copy');
  try {
    pg.sql(`update public.radar_register set card='{"p":0.1,"big":12345678901234567890,"n":1.10,"t":"quote '' \\\\ é 📈 $b$"}'::jsonb; update public.trade set entry=0.1+0.2, qty=1e-7;`, 'a');
    // the reader answers like Supabase does: JSON text, in key order, a page at a time
    const read = async (t, key, from, size) => ({ text: pg.sql(`select coalesce(json_agg(x), '[]') from (select * from public.${t} order by ${key} limit ${Math.min(size, 2)} offset ${from}) x`, 'a').replace(/\n/g, ''), total: +pg.sql(`select count(*) from public.${t}`, 'a') });
    const m = await backup(read, to); assert.equal(m.tables.trade.rows, 3);
    await assert.rejects(backup(read, to), /already exists/);
    pg.build('b'); pg.sql(`insert into auth.users values ('${A}'),('${B}')`, 'b'); pg.sql(restoreSql(to), 'b');
    const was = pg.sql(fingerprintSql(), 'a'); assert.equal(pg.sql(fingerprintSql(), 'b'), was); assert.equal(was.split('\n').length, Object.keys(TABLES).length);
    pg.sql(`update public.trade set entry=entry+1e-12 where id='k2'`, 'b'); assert.notEqual(pg.sql(fingerprintSql(), 'b'), was, 'the fingerprint notices the smallest change');
    assert.throws(() => pg.sql(restoreSql(to), 'b'), 'restoring on top of records stops');
    writeFileSync(join(to, 'trade.ndjson.gz'), 'x'); assert.throws(() => restoreSql(to), /damaged/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
