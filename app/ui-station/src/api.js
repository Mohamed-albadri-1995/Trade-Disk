// Trade-Disk — what the home page asks the server, as the signed-in user.
import { supabase } from './supabase.js';
export async function get(path) {
  const { data } = await supabase.auth.getSession(), token = data.session?.access_token, r = await fetch(path, { headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } }), body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'The server did not answer. Try again.'); return body;
}
