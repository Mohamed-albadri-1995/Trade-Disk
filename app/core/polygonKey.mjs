// Trade-Disk — the one shared Polygon API key, kept where no signed-in user can read it.
//
// The key lives in `app_secret`, a table with row-level security on and NO policy for
// signed-in users, so only the server's service-role client can read or write it. (It
// used to sit in `app_setting`, which every signed-in user may read.) The server uses
// the key on a user's behalf; the browser only ever sees a masked form.
//
// Order of lookup: the POLYGON_API_KEY environment variable, then `app_secret` (needs
// SUPABASE_SERVICE_ROLE_KEY on the server). The old readable copy is never used.

import { admin } from '../lib/supabase.mjs';

const NAME = 'polygon_api_key';
const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const mask = (k) => (k ? `${k.slice(0, 3)}…${k.slice(-3)}` : null);
export const hasKey = (k) => typeof k === 'string' && k.length >= 12;

// The caller's own profile row, read through THEIR client: Supabase verifies the login
// token and row security returns only their row, so this proves a real signed-in user
// before the service-role client is used.
export async function callerProfile(sb) {
  const rows = chk(await sb.from('profile').select('id, role').limit(1));
  if (!rows[0]) throw new Error('sign in to use the Polygon key');
  return rows[0];
}

const stored = async (adminClient) => (chk(await adminClient.from('app_secret').select('value').eq('key', NAME).limit(1))[0]?.value || '').trim();
export async function getPolygonKey(sb, { adminClient = admin, env = process.env } = {}) {
  const fromEnv = (env.POLYGON_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  if (!adminClient) return '';
  await callerProfile(sb);
  return stored(adminClient);
}
// The same key for the server itself, with nobody signed in. The caller must have proved who it is
// (api/evaluation.mjs checks a signature first) and must never send the key out unlocked.
export const serverPolygonKey = async ({ adminClient = admin, env = process.env } = {}) => (env.POLYGON_API_KEY || '').trim() || (adminClient ? stored(adminClient) : '');

export async function polygonKeyStatus(sb, opts) {
  const k = await getPolygonKey(sb, opts);
  return { hasKey: hasKey(k), masked: mask(k) };
}

// Save (or, with an empty value, clear) the shared key. Owners and admins only.
export async function savePolygonKey(sb, key, { adminClient = admin } = {}) {
  const v = String(key || '').trim();
  if (!adminClient) throw new Error('This server has no private storage. Set SUPABASE_SERVICE_ROLE_KEY, or POLYGON_API_KEY, on the server.');
  const me = await callerProfile(sb);
  if (!['owner', 'admin'].includes(me.role)) throw new Error('only an owner or admin can change the Polygon key');
  const r = await adminClient.from('app_secret').upsert({ key: NAME, value: v, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (r.error) throw new Error(`could not save the key privately (${r.error.message}) — run db/supabase/2026-11-11-app-secret.sql first`);
  await sb.from('app_setting').delete().eq('key', NAME);     // remove the readable copy; best effort
  return { ok: true, hasKey: hasKey(v), masked: mask(v), private: true };
}
