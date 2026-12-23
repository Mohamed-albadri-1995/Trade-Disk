// Trade-Disk — Supabase access (hosted mode). All database access goes through
// Supabase's HTTPS API (PostgREST) via supabase-js; raw Postgres TCP is not used
// (it is blocked in some run environments, and HTTPS scales/pools better anyway).
//
// Public config (URL + publishable key) is safe to ship in code. The service-role
// key is a secret, read only from the environment, and is used solely for
// background jobs / global writes that have no signed-in user. Per-user requests
// act AS the user via their JWT, so row-level security scopes every query to that
// account — no secret required for the interactive app.

import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.SUPABASE_URL || 'https://ahuqsbkzeyxwtxzjnaug.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_Sy0xHVv3OFQ_Z45Vk1Kl3A_YHrOaTlI';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const BASE = { auth: { persistSession: false, autoRefreshToken: false } };

// A client that acts as the signed-in user (their access token). Row-level
// security then limits every read/write to that account's own rows.
export function userClient(accessToken) {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    ...BASE,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

// The service-role client bypasses RLS — for background jobs and global/operator
// writes only. null when the secret is not configured (the interactive app does
// not need it).
export const admin = SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, BASE) : null;
export const hasServiceRole = !!SERVICE_ROLE_KEY;

// Verify a login token with Supabase and return its user id, or null when Supabase says it
// is not valid. Throws when Supabase cannot be reached (that is not the user's fault). A good
// answer is kept for a minute, and never past the token's own expiry, so opening a page does
// not ask once per request; signing out therefore takes up to a minute to reach here.
const checked = new Map();          // token → { uid, until }
const authClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BASE);
export async function verifyToken(token, { client = authClient, now = Date.now() } = {}) {
  const hit = checked.get(token);
  if (hit && hit.until > now) return hit.uid;
  checked.delete(token);
  let claims;
  try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { return null; }
  if (!claims?.sub) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error) {
    if (error.status >= 400 && error.status < 500 && error.status !== 429) return null;
    throw new Error('The login service did not answer. Try again in a moment.');
  }
  const uid = data?.user?.id;
  if (!uid) return null;
  if (checked.size > 500) checked.clear();
  checked.set(token, { uid, until: Math.min(now + 60e3, (+claims.exp || 0) * 1000) });
  return uid;
}
