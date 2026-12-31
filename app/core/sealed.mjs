// Trade-Disk — how the nightly price program (tools/prices/worker.mjs) and this server trust each other without a shared secret.
// The program keeps two private keys and nobody else ever sees them. This server knows only the public halves: one proves that a request
// is the program's (Ed25519), with the other a secret is locked so that only the program can open it (X25519, AES-256-GCM).
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign, verify } from 'node:crypto';

const pub = (k) => createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }), priv = (k) => createPrivateKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'pkcs8' }), b64 = (b) => Buffer.from(b).toString('base64'), WINDOW = 120000;       // two minutes
export function newKeys() {
  const one = (kind) => { const p = generateKeyPairSync(kind); return { open: b64(p.publicKey.export({ format: 'der', type: 'spki' })), own: b64(p.privateKey.export({ format: 'der', type: 'pkcs8' })) }; }, s = one('ed25519'), l = one('x25519');
  return { open: `${s.open}.${l.open}`, own: `${s.own}.${l.own}` };       // open may be shown to anybody; own never leaves the program's private storage
}
const text = (method, path, at, once) => Buffer.from(['evaluation', method, path, at, once].join('\n'));
export function signed(own, method, path, now = Date.now()) { const at = String(now), once = randomBytes(16).toString('hex'); return { 'x-at': at, 'x-once': once, 'x-sign': b64(sign(null, text(method, path, at, once), priv(own.split('.')[0]))) }; }
const used = new Map();
export function isSigned(open, method, path, headers, now = Date.now()) {
  const at = String(headers['x-at'] || ''), once = String(headers['x-once'] || ''); if (!open || !(Math.abs(now - Number(at)) <= WINDOW) || !/^[0-9a-f]{32}$/.test(once)) return false;
  for (const [k, t] of used) if (now - t > 3 * WINDOW) used.delete(k); if (used.has(once)) return false;
  let ok = false; try { ok = verify(null, text(method, path, at, once), pub(open.split('.')[0]), Buffer.from(String(headers['x-sign'] || ''), 'base64')); } catch { ok = false; } if (ok) used.set(once, now); return ok;
}
const keyFor = (privateKey, publicKey) => Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey, publicKey }), Buffer.alloc(0), 'trade-disk evaluation', 32));
export function seal(open, secret) { const p = generateKeyPairSync('x25519'), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyFor(p.privateKey, pub(open.split('.')[1])), iv), data = Buffer.concat([c.update(secret, 'utf8'), c.final()]); return [p.publicKey.export({ format: 'der', type: 'spki' }), iv, c.getAuthTag(), data].map(b64).join('.'); }
export function unseal(own, sealed) { const [k, iv, tag, data] = sealed.split('.').map((x) => Buffer.from(x, 'base64')), d = createDecipheriv('aes-256-gcm', keyFor(priv(own.split('.')[1]), createPublicKey({ key: k, format: 'der', type: 'spki' })), iv); d.setAuthTag(tag); return Buffer.concat([d.update(data), d.final()]).toString('utf8'); }
