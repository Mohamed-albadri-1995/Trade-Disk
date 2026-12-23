// Trade-Disk — a full copy of the database's records, and the way back.
//
//   SUPABASE_SERVICE_ROLE_KEY=… node tools/backup.mjs <new folder>     read only; writes files
//   node tools/backup.mjs --sql <folder>  > restore.sql                turns a copy into SQL
//
// Every table is read page by page in key order and stored exactly as the database wrote it, so
// no number is rounded on the way. manifest.json holds the count and a checksum per file; the
// restore refuses a file that does not match. The copy contains your keys and private records:
// keep it private. Not included: sign-in accounts (auth.users), which stay with Supabase.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

// table → its key, parents first
export const TABLES = { profile: 'id', app_secret: 'key', app_setting: 'key', source_group: 'id', radar_groups: 'id', radar_market: 'id', radar_stock: 't',
  journal_account: 'owner_id,id', setup: 'owner_id,id', trade: 'owner_id,id', day_note: 'owner_id,day', review_note: 'owner_id,id',
  radar_shortlist: 'owner_id,ticker', radar_screener: 'owner_id,id', radar_screen_catalog: 'owner_id,screen', radar_history: 'owner_id,screen,day,ticker', radar_history_outcome: 'owner_id,src,day,ticker,variant',
  radar_register: 'owner_id,day,screener,ticker', radar_signal_outcome: 'owner_id,day,screener,ticker', radar_capture_failure: 'owner_id,day,ticker,kind',
  radar_snapshot: 'owner_id,screener,taken_at,ticker', radar_snapshot_market: 'owner_id,taken_at', radar_snapshot_facts: 'owner_id,day,ticker', radar_snapshot_label: 'owner_id,day,ticker',
  lab_strategy: 'owner_id,id', lab_strategy_version: 'owner_id,strategy_id,version', lab_backtest: 'owner_id,id', lab_playbook: 'owner_id,id', polygon_bars: 'owner_id,ticker,day,interval' };
const PAGE = { radar_snapshot_facts: 50, radar_snapshot_market: 50, radar_snapshot_label: 200, lab_backtest: 5 };
const sha = (b) => createHash('sha256').update(b).digest('hex');

// read(table, key, from, size) → { text: a JSON array exactly as sent, total: rows in the table }
export async function backup(read, dir, { tables = TABLES, now = new Date() } = {}) {
  if (existsSync(dir)) throw new Error(`${dir} already exists; a backup never overwrites another`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const manifest = { made: now.toISOString(), tables: {} };
  for (const [table, key] of Object.entries(tables)) {
    const size = PAGE[table] || 1000, pages = []; let rows = 0, total = 0;
    do {
      const p = await read(table, key, rows, size), n = JSON.parse(p.text).length;
      total = p.total; if (n) pages.push(p.text.trim().replace(/\n/g, ' ')); rows += n;
      if (!n && rows < total) throw new Error(`${table}: stopped at ${rows} of ${total} rows`);
    } while (rows < total);
    const file = gzipSync(pages.join('\n'));
    writeFileSync(join(dir, `${table}.ndjson.gz`), file, { mode: 0o600 });
    manifest.tables[table] = { rows, sha256: sha(file) };
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1), { mode: 0o600 });
  return manifest;
}

// The SQL that puts a copy into an EMPTY database built from db/supabase. One transaction: all or
// nothing. A row that already exists stops it, so it can never overwrite.
export function restoreSql(dir) {
  const { tables } = JSON.parse(readFileSync(join(dir, 'manifest.json'))), out = ['begin;'];
  for (const [table, { rows, sha256 }] of Object.entries(tables)) {
    if (!TABLES[table]) throw new Error(`unknown table ${table}`);
    const file = readFileSync(join(dir, `${table}.ndjson.gz`));
    if (sha(file) !== sha256) throw new Error(`${table}: the file is damaged (checksum differs)`);
    const text = gunzipSync(file).toString();
    for (const page of text ? text.split('\n') : []) { const tag = `$b${sha(page).slice(0, 16)}$`; out.push(`insert into public.${table} select * from json_populate_recordset(null::public.${table}, ${tag}${page}${tag});`); }
    out.push(`do $$ begin if (select count(*) from public.${table}) <> ${+rows} then raise exception '${table}: row count differs'; end if; end $$;`);
  }
  return [...out, 'commit;'].join('\n');
}

// One line per table: rows and a fingerprint of every value. Equal lines mean equal records.
// Read-only, so it can be run on the live database and on a restored copy.
export const fingerprintSql = (tables = TABLES) => Object.entries(tables).map(([t, key]) => `select '${t}' as t, count(*) as n, md5(coalesce(string_agg(md5(to_jsonb(x)::text), '' order by ${key.split(',').map((k) => `x.${k}::text collate "C"`).join(', ')}), '')) as f from public.${t} x`).join('\nunion all ') + '\norder by 1';

export function supabaseReader(url, secret, fetcher = fetch) {
  return async (table, key, from, size) => {
    const res = await fetcher(`${url}/rest/v1/${table}?select=*&order=${key}`, { headers: { apikey: secret, Authorization: `Bearer ${secret}`, Prefer: 'count=exact', Range: `${from}-${from + size - 1}` } });
    if (!res.ok && res.status !== 416) throw new Error(`${table}: the database answered ${res.status}`);
    return { text: res.status === 416 ? '[]' : await res.text(), total: +(res.headers.get('content-range') || '').split('/')[1] || 0 };
  };
}

if (process.argv[1] === import.meta.filename) {
  const [a, b] = process.argv.slice(2);
  if (a === '--sql' && b) process.stdout.write(restoreSql(b));
  else if (a === '--fingerprint') console.log(fingerprintSql());
  else if (a && process.env.SUPABASE_SERVICE_ROLE_KEY) { const { SUPABASE_URL } = await import('../lib/supabase.mjs'); console.log(await backup(supabaseReader(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY), a)); }
  else { console.error('Give a new folder, and set SUPABASE_SERVICE_ROLE_KEY.'); process.exitCode = 1; }
}
