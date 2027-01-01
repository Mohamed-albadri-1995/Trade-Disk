// Trade-Disk — the Journal's data API (reads + writes), on Supabase.
// Every call runs through a per-user Supabase client (`sb`), so row-level security
// scopes reads to the signed-in account automatically; writes stamp owner_id
// (`uid`). The view's own stats()/advanced() compute the metrics, so there is one
// metric definition. Table `journal_account` holds the trader's broker/file
// accounts (named apart from the auth account).

import { deriveTrade, SETUPS, SEED_ROWS } from '../db/seed-data.mjs';
import { newYork, placeFees, readFiles, tradesOf } from '../core/tradovate.mjs';
import { pointValue, usualFees } from '../core/futures.mjs';
import { allRows } from '../lib/pages.mjs';

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const todayISO = () => new Date().toISOString().slice(0, 10);
const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

function mapTrade(r) {
  const { fills = null, ...links } = r.links || {};
  return {
    id: r.id, symbol: r.symbol, side: r.side, setup: r.setup, assetType: r.asset_type,
    qty: r.qty, entry: r.entry, exit: r.exit, risk: r.risk, date: r.date, status: r.status,
    adherence: r.adherence, fees: r.fees, net: r.net, gross: r.gross, mult: r.mult,
    movePct: r.move_pct, r: r.r, account: r.account, source: r.source, duration: r.duration,
    tags: Array.isArray(r.tags) ? r.tags : [], thesis: r.thesis, notes: r.notes, stop: r.stop, target: r.target,
    plannedRR: r.planned_rr, initialRisk: r.initial_risk, emotions: r.emotions, batch: r.batch,
    createdAt: r.created_at, updatedAt: r.updated_at, entrySnapshot: null,
    links: Object.keys(links).length ? links : null, fills, entryTime: r.entry_time || null, exitDate: r.exit_date || null, exitTime: r.exit_time || null, exitReason: r.exit_reason || null,
  };
}

const linksOf = (t) => (t.fills ? { ...(t.links || {}), fills: t.fills } : t.links || null);
// app-shape trade → DB row (snake_case + owner_id). jsonb columns take JS values.
const toRow = (t, uid) => ({
  owner_id: uid, id: t.id, symbol: t.symbol, side: t.side, setup: t.setup, asset_type: t.assetType,
  qty: t.qty, entry: t.entry, exit: t.exit, risk: t.risk, date: t.date, status: t.status,
  adherence: t.adherence || 'Unknown', fees: t.fees || 0, net: t.net, gross: t.gross, mult: t.mult,
  move_pct: t.movePct, r: t.r, account: t.account, source: t.source, duration: t.duration,
  tags: t.tags || [], thesis: t.thesis, notes: t.notes, stop: t.stop, target: t.target,
  planned_rr: t.plannedRR, initial_risk: t.initialRisk, emotions: t.emotions, batch: t.batch,
  created_at: t.createdAt, updated_at: t.updatedAt,
  links: linksOf(t), entry_time: t.entryTime || null, exit_date: t.exitDate || null, exit_time: t.exitTime || null, exit_reason: t.exitReason || null,
});

// What the trade was based on. The plan's prices are kept apart from the trade's own prices:
// a plan is never recorded as a fill.
function cleanLinks(l) {
  if (!l || typeof l !== 'object') return null;
  const s = (x, n = 120) => (x == null ? null : String(x).slice(0, n)), num = (x) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x), ref = (x) => (x?.id ? { id: s(x.id), name: s(x.name), ...(x.version != null ? { version: num(x.version) } : {}) } : null), p = l.plan;
  const out = { playbook: ref(l.playbook), strategy: ref(l.strategy), screener: ref(l.screener), event: s(l.event), plan: p && typeof p === 'object' ? { at: num(p.at), reference: num(p.reference), stop: num(p.stop), targets: (Array.isArray(p.targets) ? p.targets : []).slice(0, 5).map((t) => ({ fraction: num(t.fraction), price: num(t.price) })) } : null };
  return Object.values(out).some(Boolean) ? out : null;
}
const DATE = /^\d{4}-\d\d-\d\d$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// checked times, and the minutes held when both ends are known
function times(t, x) {
  for (const [k, re, name] of [['entryTime', TIME, 'entry time'], ['exitTime', TIME, 'exit time'], ['exitDate', DATE, 'exit date']]) if (x[k] !== undefined) { const v = x[k] || null; if (v && !re.test(v)) throw new Error(`the ${name} is not valid`); t[k] = v; }
  if (x.exitReason !== undefined) t.exitReason = x.exitReason ? String(x.exitReason).slice(0, 60) : null;
  if (t.exitDate && (t.exitDate < t.date || (t.exitDate === t.date && t.entryTime && t.exitTime && t.exitTime < t.entryTime))) throw new Error('the exit is before the entry');
  if (t.entryTime && t.exitTime) t.duration = Math.round((Date.parse(`${t.exitDate || t.date}T${t.exitTime}:00Z`) - Date.parse(`${t.date}T${t.entryTime}:00Z`)) / 60000);
  return t;
}

/* ---------- reads ---------- */
export async function trades(sb) {
  // paged: the API returns at most 1000 rows per request, which silently cut a long journal
  return (await allRows(() => sb.from('trade').select('*').order('date', { ascending: false }).order('id', { ascending: false }))).map(mapTrade);
}
export async function accounts(sb) {
  return chk(await sb.from('journal_account').select('id,name,door,kind,status,last,note').order('sort'));
}
export async function setups(sb) {
  return chk(await sb.from('setup').select('name').order('name')).map((r) => r.name);
}
export async function dayNotes(sb) {
  const o = {};
  for (const r of chk(await sb.from('day_note').select('day,note'))) o[r.day] = r.note;
  return o;
}
export async function reviews(sb) {
  return chk(await sb.from('review_note').select('id,title,body,created_at').order('created_at', { ascending: false }))
    .map((r) => ({ id: r.id, title: r.title, body: r.body, createdAt: r.created_at }));
}
export async function bundle(sb) {
  const [t, a, s, d, r] = await Promise.all([trades(sb), accounts(sb), setups(sb), dayNotes(sb), reviews(sb)]);
  return { trades: t, accounts: a, setups: s, dayNotes: d, reviews: r };
}

/* ---------- writes ---------- */
// The next free number, compared as a NUMBER: as text "TD-9999" sorts after "TD-10000",
// so the old lookup would have handed out the same id twice past ten thousand trades.
async function nextNumber(sb) {
  const ids = await allRows(() => sb.from('trade').select('id').like('id', 'TD-%').order('id'));
  return ids.reduce((m, r) => Math.max(m, parseInt(r.id.slice(3), 10) || 0), 1000) + 1;
}
const tradeId = (n) => 'TD-' + String(n).padStart(4, '0');

export async function addTrade(sb, uid, input) {
  const full = buildTrade(input, await nextNumber(sb));
  return mapTrade(chk(await sb.from('trade').insert(toRow(full, uid)).select().single()));
}

const rr = (entry, stop, target) => (+stop > 0 && +target > 0 && +stop !== +entry ? round(Math.abs(target - entry) / Math.abs(entry - stop), 2) : null);
// An input row → a complete trade. Throws on a row that is not a trade.
function buildTrade(input, number) {
  if (!String(input.symbol || '').trim()) throw new Error('a symbol is required');
  if (!(Number(input.qty) > 0)) throw new Error('quantity must be more than 0');
  if (!(Number(input.entry) > 0)) throw new Error('entry price must be more than 0');
  const now = new Date().toISOString();
  const t = deriveTrade({
    symbol: String(input.symbol).trim().toUpperCase(), side: input.side === 'Short' ? 'Short' : 'Long',
    setup: input.setup || null, assetType: input.assetType || 'stock',
    qty: Number(input.qty) || 0, entry: Number(input.entry) || 0,
    exit: input.exit === '' || input.exit == null ? null : Number(input.exit),
    risk: input.risk != null && input.risk !== '' ? Number(input.risk) : null,
    stop: input.stop != null && input.stop !== '' ? Number(input.stop) : null,
    target: input.target != null && input.target !== '' ? Number(input.target) : null,
    fees: input.fees != null && input.fees !== '' ? Number(input.fees) : null,
    date: input.date || now.slice(0, 10), status: input.exit == null || input.exit === '' ? 'Open' : 'Closed',
    adherence: input.adherence || 'Unknown',
  });
  return times({
    ...t, id: tradeId(number),
    // a target or a planned reward the trader did not give stays unknown, never guessed
    target: input.target != null && input.target !== '' ? Number(input.target) : null,
    plannedRR: input.plannedRR != null ? Number(input.plannedRR) : rr(t.entry, input.stop, input.target),
    account: input.account || 'Manual / CSV', source: input.source || 'Manual entry',
    duration: input.duration != null ? Number(input.duration) : null, tags: input.tags || [],
    thesis: input.thesis || '', notes: input.notes || '', emotions: input.emotions || 'Unknown',
    batch: input.batch || null, createdAt: now, updatedAt: now, links: cleanLinks(input.links),
  }, { entryTime: input.entryTime, exitDate: input.exitDate, exitTime: input.exitTime, exitReason: input.exitReason });
}

export async function updateTrade(sb, id, patch) {
  const cur = chk(await sb.from('trade').select('*').eq('id', id).limit(1))[0];
  if (!cur) return null;
  const t = mapTrade(cur);
  if (patch.setup !== undefined) t.setup = patch.setup;
  if (patch.adherence !== undefined) t.adherence = patch.adherence;
  if (patch.emotions !== undefined) t.emotions = patch.emotions;
  if (patch.notes !== undefined) t.notes = patch.notes;
  if (patch.stop !== undefined) t.stop = patch.stop === '' || patch.stop == null ? null : Number(patch.stop);
  if (patch.target !== undefined) t.target = patch.target === '' || patch.target == null ? null : Number(patch.target);
  if (patch.fees !== undefined && patch.fees !== '' && patch.fees != null && Number(patch.fees) !== t.fees) { t.fees = Number(patch.fees); t.tags = t.tags.filter((x) => x !== NO_FEES); }
  // closing an open trade (or correcting an exit); a blank exit re-opens it
  if (patch.exit !== undefined) {
    const x = patch.exit === '' || patch.exit == null ? null : Number(patch.exit);
    if (x != null && !(x >= 0)) throw new Error('exit price must be a number');
    t.exit = x; t.status = x == null ? 'Open' : 'Closed';
  }
  if (patch.links !== undefined) t.links = cleanLinks(patch.links);
  if (t.status === 'Open') { t.exitDate = null; t.exitTime = null; t.exitReason = null; }
  times(t, t.status === 'Open' ? { entryTime: patch.entryTime } : patch);
  const dir = t.side === 'Long' ? 1 : -1, mult = t.mult || 1;
  // a future that is closed without a fee gets the usual one, as when it is written down closed
  if (cur.status === 'Open' && t.status === 'Closed' && t.assetType === 'future' && !t.fees) t.fees = usualFees(t.symbol, t.qty);
  t.movePct = t.status === 'Closed' ? round(((t.exit - t.entry) / t.entry) * 100 * dir, 4) : null;
  if (t.status === 'Open') { t.gross = null; t.net = null; }
  // the broker's own dollars stay as long as the exit does; for all other trades they come from the prices
  if (t.status === 'Closed') { if (!t.fills || t.exit !== Number(cur.exit)) t.gross = round((t.exit - t.entry) * t.qty * mult * dir); t.net = round(t.gross - t.fees); }
  t.initialRisk = t.stop != null ? round(Math.abs(t.entry - t.stop) * t.qty * mult) : null;
  t.r = t.initialRisk && t.status === 'Closed' ? round(t.net / t.initialRisk, 4) : null;
  if (patch.stop !== undefined || patch.target !== undefined) t.plannedRR = rr(t.entry, t.stop, t.target);
  t.updatedAt = new Date().toISOString();
  const upd = {
    setup: t.setup, adherence: t.adherence, emotions: t.emotions, notes: t.notes, stop: t.stop, target: t.target,
    exit: t.exit, status: t.status, move_pct: t.movePct, fees: t.fees, net: t.net, gross: t.gross, initial_risk: t.initialRisk, r: t.r, updated_at: t.updatedAt, duration: t.duration, planned_rr: t.plannedRR,
    links: linksOf(t), tags: t.tags, entry_time: t.entryTime, exit_date: t.exitDate, exit_time: t.exitTime, exit_reason: t.exitReason,
  };
  return mapTrade(chk(await sb.from('trade').update(upd).eq('id', id).select().single()));
}

export async function saveDayNote(sb, uid, day, note) {
  if (note && note.trim()) {
    chk(await sb.from('day_note').upsert({ owner_id: uid, day, note, updated_at: new Date().toISOString() }, { onConflict: 'owner_id,day' }));
  } else {
    chk(await sb.from('day_note').delete().eq('day', day));
  }
  return { day, note: note || '' };
}

export async function addReview(sb, uid, input) {
  const id = 'rev-' + Date.now().toString(36);
  const r = chk(await sb.from('review_note').insert({ owner_id: uid, id, title: input.title || 'Review', body: input.body || '' }).select().single());
  return { id: r.id, title: r.title, body: r.body, createdAt: r.created_at };
}
export async function deleteReview(sb, id) { chk(await sb.from('review_note').delete().eq('id', id)); return { ok: true }; }

// Import a file's rows in one write: all of them or, on a database error, none. Rows
// already in the journal (same symbol, side, size, prices and date) are skipped, so
// importing the same file twice changes nothing; bad rows are reported, not saved as 0.
export async function importTrades(sb, uid, rows) {
  const batch = 'imp-' + Date.now().toString(36);
  const sig = (t) => [t.symbol, t.side, +t.qty, +t.entry, t.exit == null ? '' : +t.exit, t.date].join('|');
  const have = new Map();
  for (const t of await trades(sb)) have.set(sig(t), (have.get(sig(t)) || 0) + 1);
  let n = await nextNumber(sb), duplicates = 0;
  const out = [], errors = [];
  (rows || []).forEach((input, i) => {
    try {
      const t = buildTrade({ ...input, source: input.source || 'File import', batch }, n);
      const k = sig(t), seen = have.get(k) || 0;
      if (seen > 0) { have.set(k, seen - 1); duplicates++; return; }   // two identical fills in one file are both kept
      out.push(toRow(t, uid)); n++;
    } catch (e) { errors.push({ row: i + 1, error: e.message }); }
  });
  if (out.length) chk(await sb.from('trade').insert(out));
  return { ok: true, added: out.length, duplicates, errors: errors.slice(0, 20), skipped: errors.length, batch };
}

// Seed (or re-seed) the signed-in account's demo workspace: clears their journal
// rows, then inserts the sample accounts, setups, trades and a day note. Never over trades of the user's own.
export async function seedDemo(sb, uid) {
  if ((await trades(sb)).some((t) => t.batch !== 'seed')) throw new Error('your own trades are in this Journal, and the examples would replace them');
  for (const tbl of ['trade', 'journal_account', 'setup', 'day_note', 'review_note']) {
    chk(await sb.from(tbl).delete().eq('owner_id', uid));
  }
  const accts = [
    ['acc-alpaca', 'Alpaca — Paper', 'Broker connector', 'Alpaca', 'connected', 'T+1 · synced ' + todayISO(), 'Activities + orders API'],
    ['acc-ibkr', 'Interactive Brokers', 'Broker connector', 'IBKR Flex', 'not-connected', 'Reporting only — cannot trade or move funds', 'Flex Web Service'],
    ['acc-manual', 'Manual / CSV', 'File upload + manual', 'File', 'file', 'Column-mapping wizard', 'CSV · XLSX · broker exports'],
  ].map((a, i) => ({ owner_id: uid, id: a[0], name: a[1], door: a[2], kind: a[3], status: a[4], last: a[5], note: a[6], sort: i }));
  chk(await sb.from('journal_account').insert(accts));
  chk(await sb.from('setup').insert(SETUPS.map((name, i) => ({ owner_id: uid, id: String(i + 1), name }))));

  const rows = SEED_ROWS.map((x, i) => {
    const [symbol, side, setup, assetType, qty, entry, exit, risk, date, status, adherence] = x;
    const acct = (assetType === 'forex' || assetType === 'future') ? 'Interactive Brokers' : (i % 4 === 0) ? 'Manual / CSV' : 'Alpaca — Paper';
    const t = deriveTrade({ symbol, side, setup, assetType, qty, entry, exit, risk, date, status, adherence });
    return toRow({
      ...t, id: 'TD-' + String(1032 - i).padStart(4, '0'),
      account: acct, source: acct === 'Manual / CSV' ? 'File import (demo)' : 'Broker connector (demo)',
      duration: Math.round(12 + ((i * 17) % 250)), tags: i % 3 === 0 ? ['planned'] : i % 3 === 1 ? ['late entry'] : ['clean execution'],
      thesis: 'Illustrative thesis: waited for price to confirm the planned setup and respected the risk level.',
      notes: 'Demo note. Replace with your own trade observations.', plannedRR: 2, emotions: 'Focused', batch: 'seed',
      createdAt: date + 'T14:30:00Z', updatedAt: date + 'T20:00:00Z',
    }, uid);
  });
  chk(await sb.from('trade').insert(rows));
  chk(await sb.from('day_note').insert({ owner_id: uid, day: '2026-10-02', note: 'Chop; sized down and respected stops. Demo note.' }));
  return rows.length;
}

export async function reset(sb, uid) { return { ok: true, trades: await seedDemo(sb, uid) }; }

// Clear the account to a real, empty starting point: no trades, notes or reviews —
// just the setup categories and a single manual account, so the journal holds only
// what the trader adds or imports. (Loading the sample trades is a separate, explicit
// action.) This is how the Journal becomes the trader's own data, not a demo.
// The example trades, with their note and their two made-up accounts; nothing the user wrote is touched.
export async function removeExamples(sb, uid) {
  const all = await trades(sb), n = all.filter((t) => t.batch === 'seed').length, used = new Set(all.filter((t) => t.batch !== 'seed').map((t) => t.account));
  chk(await sb.from('trade').delete().eq('owner_id', uid).eq('batch', 'seed'));
  chk(await sb.from('day_note').delete().eq('owner_id', uid).eq('note', 'Chop; sized down and respected stops. Demo note.'));
  for (const [id, name] of [['acc-alpaca', 'Alpaca — Paper'], ['acc-ibkr', 'Interactive Brokers']]) if (!used.has(name)) chk(await sb.from('journal_account').delete().eq('owner_id', uid).eq('id', id).eq('name', name));
  return { removed: n };
}

/* ---------- Tradovate's files (core/tradovate.mjs) ---------- */
const TRADOVATE = 'Tradovate', NO_FEES = 'fees missing', packed = (p) => [p.key, p.qty, p.buy, p.sell, Math.round(p.tb / 1000), Math.round(p.ts / 1000), p.pnl];
const unpacked = (t) => t.fills.map(([key, qty, buy, sell, tb, ts, pnl]) => ({ key, symbol: t.symbol, qty, buy, sell, tb: tb * 1000, ts: ts * 1000, pnl }));
const SHOWN = ['side', 'qty', 'entry', 'exit', 'gross', 'fees', 'net', 'date', 'entryTime', 'exitDate', 'exitTime'];

// Without `save` it only says what would happen. The lines kept with earlier trades and the lines of these files are put
// together first, so the same file twice changes nothing, a trade that the dates of one file cut in two is completed by
// the next, and the fees can come later. What the user wrote (setup, stop, notes, Playbook) always stays.
export async function importTradovate(sb, uid, { files, zone = null, zones, perContract = null, save = false } = {}) {
  const texts = (Array.isArray(files) ? files : []).filter((x) => typeof x === 'string').slice(0, 10); if (!texts.length) throw new Error('choose a file first');
  for (const z of [zone, ...(zones || [])].filter(Boolean)) try { new Intl.DateTimeFormat('en', { timeZone: z }); } catch { throw new Error('that time zone is not known'); }
  const each = perContract === '' || perContract == null ? null : Number(perContract); if (each != null && !(each >= 0 && each < 1000)) throw new Error('the fees per contract must be a number');
  const read = readFiles(texts, { zone, ...(zones?.length ? { zones } : {}) }); if (read.accounts.length > 1) throw new Error(`these files hold ${read.accounts.length} accounts: download them one account at a time`);
  const all = await trades(sb), mine = all.filter((t) => t.account === TRADOVATE && t.fills), inFile = new Set(read.pairs.map((p) => p.key)), pool = new Map([...mine.flatMap(unpacked), ...read.pairs].map((p) => [p.key, p]));
  const made = tradesOf([...pool.values()]), feesLeft = placeFees(made, read.fees), holder = new Map(mine.flatMap((t) => t.fills.map((f) => [f[0], t]))), used = new Set(), now = new Date().toISOString(), batch = 'tdv-' + Date.now().toString(36), out = [];
  for (const g of made) {
    const olds = [...new Set(g.pairs.map((p) => holder.get(p.key)).filter((t) => t && !used.has(t.id)))], old = olds[0] || null; olds.forEach((t) => used.add(t.id));
    const a = newYork(g.from), b = newYork(g.to), mult = read.worth.get(g.symbol) ?? old?.mult ?? pointValue(g.symbol) ?? 1, known = old && !old.tags.includes(NO_FEES) && old.fills.length === g.pairs.length, fees = g.fees ?? (known ? old.fees : each != null ? round(each * g.qty) : 0), missing = g.fees == null && !known && each == null;
    const t = { ...(old || { setup: null, adherence: 'Unknown', emotions: 'Unknown', thesis: '', notes: '', stop: null, target: null, plannedRR: null, risk: null, links: null, exitReason: null, tags: [], batch, createdAt: now }), symbol: g.symbol, side: g.side, assetType: 'future', status: 'Closed', account: TRADOVATE, source: 'Tradovate file',
      qty: g.qty, entry: g.entry, exit: g.exit, gross: g.gross, mult, fees, net: round(g.gross - fees), date: a.date, entryTime: a.time, exitDate: b.date, exitTime: b.time, duration: Math.round((g.to - g.from) / 60000), movePct: round((g.exit - g.entry) / g.entry * 100 * (g.side === 'Long' ? 1 : -1), 4), fills: g.pairs.map(packed) };
    t.tags = [...(old?.tags || []).filter((x) => x !== NO_FEES), ...(missing ? [NO_FEES] : [])]; t.notes = olds.map((x) => x.notes).filter(Boolean).join('\n'); t.initialRisk = t.stop != null ? round(Math.abs(t.entry - t.stop) * t.qty * mult) : null; t.r = t.initialRisk ? round(t.net / t.initialRisk, 4) : null;
    const same = olds.length === 1 && SHOWN.every((k) => old[k] === t[k]) && JSON.stringify([old.tags, old.fills]) === JSON.stringify([t.tags, t.fills]); out.push({ t, old, drop: olds.slice(1), state: same ? 'same' : old ? 'changed' : 'new', file: g.pairs.some((p) => inFile.has(p.key)), missing, from: g.from });
  }
  const write = out.filter((x) => x.state !== 'same'), here = out.filter((x) => x.file || x.state !== 'same'), total = (k) => round(here.reduce((s, x) => s + x.t[k], 0)), count = (s) => here.filter((x) => x.state === s).length;
  if (save && write.length) {
    let n = await nextNumber(sb); const fresh = write.filter((x) => !x.old).map(({ t }) => toRow({ ...t, id: tradeId(n++), updatedAt: now }, uid)); for (let i = 0; i < fresh.length; i += 500) chk(await sb.from('trade').insert(fresh.slice(i, i + 500)));
    for (const { t, old, drop } of write.filter((x) => x.old)) { const { owner_id, id, created_at, ...row } = toRow({ ...t, updatedAt: now }, uid); chk(await sb.from('trade').update(row).eq('id', old.id)); for (const d of drop) chk(await sb.from('trade').delete().eq('id', d.id)); }
    const last = `${out.length} trades, the newest of ${out.at(-1).t.date}`, acc = chk(await sb.from('journal_account').select('id,name')).find((x) => x.name === TRADOVATE); chk(acc ? await sb.from('journal_account').update({ last }).eq('id', acc.id) : await sb.from('journal_account').insert({ owner_id: uid, id: 'acc-tradovate', name: TRADOVATE, door: 'From its own files', kind: 'File', status: 'file', last, note: null, sort: -1 }));
  }
  return { saved: Boolean(save), zone: read.zone, odd: read.odd, lines: read.pairs.length, bad: read.bad.slice(0, 20), badLines: read.bad.length, unknown: read.unknown, hasFees: read.hasFees, feesLeft, added: count('new'), changed: count('changed'), same: count('same'), trades: here.length, contracts: total('qty'), gross: total('gross'), fees: total('fees'), net: total('net'), noFees: here.filter((x) => x.missing).length,
    list: here.sort((a, b) => b.from - a.from).slice(0, 300).map(({ t, state, from, missing }) => ({ state, at: from, symbol: t.symbol, missing, ...Object.fromEntries(SHOWN.map((k) => [k, t[k]])) })) };
}

export async function clearWorkspace(sb, uid) {
  for (const tbl of ['trade', 'day_note', 'review_note', 'journal_account', 'setup']) {
    chk(await sb.from(tbl).delete().eq('owner_id', uid));
  }
  chk(await sb.from('journal_account').insert([{
    owner_id: uid, id: 'acc-manual', name: 'Manual / CSV', door: 'File upload + manual',
    kind: 'File', status: 'file', last: 'Add trades by hand or import a CSV', note: 'CSV · broker exports', sort: 0,
  }]));
  chk(await sb.from('setup').insert(SETUPS.map((name, i) => ({ owner_id: uid, id: String(i + 1), name }))));
  return { ok: true, cleared: true };
}

// Explicitly load the clearly-labelled sample trades (same as reset) — opt-in only.
export async function loadSamples(sb, uid) { return { ok: true, trades: await seedDemo(sb, uid) }; }
