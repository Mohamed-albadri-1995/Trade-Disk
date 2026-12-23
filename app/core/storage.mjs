// Trade-Disk — how full the database is, and when to stop filling it. A full database on
// Supabase's free plan turns read-only and takes the whole app down with it, so bulk
// collection (snapshots, analysis, market states) pauses at 92% and leaves the rest for
// what matters: the daily register, outcome labels, the Journal and the Lab.
// DB_LIMIT_MB: the plan's limit (500 = free; set it higher after an upgrade).

export const LIMIT_MB = +process.env.DB_LIMIT_MB || 500;
export const PAUSE_AT = 0.92, WARN_AT = 0.8;
let cached = null;                 // { at, mb } — asked at most every 10 minutes

export async function storage(sb, now = Date.now()) {
  if (!cached || now - cached.at > 10 * 60 * 1000) {
    let mb = null;
    try { const { data, error } = await sb.rpc('radar_storage_mb', {}); if (!error && data != null) mb = +data; } catch { /* unknown size → carry on */ }
    cached = { at: now, mb };
  }
  const { mb } = cached, share = mb == null ? null : mb / LIMIT_MB;
  return { mb, limitMb: LIMIT_MB, pct: share == null ? null : Math.round(share * 100), warn: share != null && share >= WARN_AT, paused: share != null && share >= PAUSE_AT };
}
export const _resetStorage = () => { cached = null; };
