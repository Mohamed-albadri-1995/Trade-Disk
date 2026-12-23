// Test helpers for Radar: an in-memory stand-in for the Supabase client and a
// stand-in for fetch, so the tests run with no network and no database.

// A tiny PostgREST-like query builder over plain arrays. Supports the calls Radar
// makes: select / eq / order / limit / range / insert / upsert / delete, awaited.
export function fakeDb(tables = {}) {
  const db = { tables, log: [] };
  db.from = (name) => {
    tables[name] ||= [];
    const q = { op: 'select', filters: [], rows: null, conflict: null, lim: null };
    const api = {
      select() { return api; },
      eq(col, val) { q.filters.push(String(col).includes('->') ? [col, val, 'eq'] : [col, val]); return api; },
      filter(col, op, val) { q.filters.push([col, val, op]); return api; },
      not(col) { q.filters.push([col, null, 'notnull']); return api; },
      ilike(col, pat) { q.filters.push([col, pat.replace(/%/g, '').toLowerCase(), 'ilike']); return api; },
      like(col, pat) { q.filters.push([col, pat.replace(/%$/, ''), 'like']); return api; },
      single() { q.one = true; return api; },
      gte(col, val) { q.filters.push([col, val, 'gte']); return api; },
      in(col, vals) { q.filters.push([col, vals, 'in']); return api; },
      lte(col, val) { q.filters.push([col, val, 'lte']); return api; },
      order(col, { ascending = true } = {}) { q.sorts = [...(q.sorts || []), [col, ascending]]; return api; },
      limit(n) { q.lim = n; return api; },
      range(a, b) { q.rng = [a, b]; return api; },
      insert(rows) { q.op = 'insert'; q.rows = [].concat(rows); return api; },
      upsert(rows, opts = {}) { q.op = 'upsert'; q.rows = [].concat(rows); q.conflict = opts.onConflict || null; return api; },
      delete() { q.op = 'delete'; return api; },
      update(patch) { q.op = 'update'; q.patch = patch; return api; },
      then(resolve, reject) { return Promise.resolve(run()).then((r) => (q.one && r.data ? { ...r, data: r.data[0] } : r)).then(resolve, reject); },
    };
    const get = (r, c) => { const v = String(c).split(/->>?/).reduce((x, k) => x?.[k], r); return v === undefined ? null : v; };
    const num = (x) => (x !== '' && x != null && Number.isFinite(+x) ? +x : x);
    const tests = { in: (a, v) => v.includes(a), gte: (a, v) => a != null && num(a) >= num(v), lte: (a, v) => a != null && num(a) <= num(v), lt: (a, v) => a != null && num(a) < num(v), eq: (a, v) => String(a) === String(v), is: (a) => a == null, notnull: (a) => a != null,
      ilike: (a, v) => a != null && String(a).toLowerCase().includes(v), like: (a, v) => String(a).startsWith(v) };
    const match = (r) => q.filters.every(([c, v, op]) => (op ? tests[op](get(r, c), v) : r[c] === v));
    function run() {
      db.log.push({ table: name, op: q.op, filters: q.filters.map((f) => f[0]) });
      const t = tables[name];
      if (q.op === 'insert') { t.push(...q.rows); return { data: q.rows, error: null }; }
      if (q.op === 'upsert') {
        const keys = (q.conflict || '').split(',').filter(Boolean);
        for (const row of q.rows) {
          const i = keys.length ? t.findIndex((r) => keys.every((k) => r[k] === row[k])) : -1;
          if (i >= 0) t[i] = { ...t[i], ...row }; else t.push(row);
        }
        return { data: q.rows, error: null };
      }
      if (q.op === 'update') { for (const r of t) if (match(r)) Object.assign(r, q.patch); return { data: t.filter(match), error: null }; }
      if (q.op === 'delete') { tables[name] = t.filter((r) => !match(r)); return { data: null, error: null }; }
      let out = t.filter(match);
      const total = out.length;
      if (q.sorts) out = [...out].sort((a, b) => { for (const [c, asc] of q.sorts) { const x = get(a, c), y = get(b, c); if (x === y) continue; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : 1) * (asc ? 1 : -1); } return 0; });
      if (q.rng) out = out.slice(q.rng[0], q.rng[1] + 1);
      if (q.lim != null) out = out.slice(0, q.lim);
      return { data: out, error: null, count: total };
    }
    return api;
  };
  return db;
}

// Replace global fetch with a handler (url, init) → { status?, json }. Returns a
// restore function and the list of calls made.
export function stubFetch(handler) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), body });
    const r = await handler(String(url), body);
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.json };
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

// A TradingView scanner row for the given columns from a { column: value } object.
export const tvRow = (sym, columns, vals) => ({ s: sym, d: columns.map((c) => (c in vals ? vals[c] : null)) });

// n daily bars ending at `endSec`, closes from a function of the index.
export function dailyBars(n, closeAt, endSec = Date.UTC(2026, 0, 5, 14, 30) / 1000) {
  return Array.from({ length: n }, (_, i) => {
    const c = closeAt(i);
    return { t: endSec - (n - 1 - i) * 86400, o: c, h: c + 1, l: c - 1, c, v: 1000 + i };
  });
}
