// Trade-Disk — captures that failed, written down. One broken stock must not stop a
// collection, but a silent gap makes the data look complete when it is not. One row per
// stock, day and kind ('analysis' | 'result'); removed when a later try succeeds.
const TABLE = 'radar_capture_failure';
export function reasonOf(e) {
  const m = String(e?.message || e || '');
  return /timeout|timed out|abort/i.test(m) ? 'timeout' : /429|rate/i.test(m) ? 'rate limit' : /404|no data|not found|no prices|delisted/i.test(m) ? 'no data' : /HTTP \d|fetch failed|ECONN/i.test(m) ? 'provider error' : 'other';
}
// Never throws: keeping the note must not break the collection it describes.
export async function failureLog(sb, uid, day, kind) {
  let known = new Set();
  try { const { data } = await sb.from(TABLE).select('ticker').eq('owner_id', uid).eq('day', day).eq('kind', kind); known = new Set((data || []).map((r) => r.ticker)); } catch { /* start empty */ }
  return {
    async failed(ticker, e) {
      try { const { error } = await sb.from(TABLE).upsert({ owner_id: uid, day, ticker, kind, reason: reasonOf(e), detail: String(e?.message || e || '').slice(0, 300), failed_at: new Date().toISOString() }, { onConflict: 'owner_id,day,ticker,kind' }); if (error) throw new Error(error.message); known.add(ticker); }
      catch (x) { console.log('[collect] could not record a failure for', ticker, x.message); }
    },
    async worked(ticker) {
      if (!known.delete(ticker)) return;
      try { await sb.from(TABLE).delete().eq('owner_id', uid).eq('day', day).eq('ticker', ticker).eq('kind', kind); } catch { /* cleared next time */ }
    },
  };
}
