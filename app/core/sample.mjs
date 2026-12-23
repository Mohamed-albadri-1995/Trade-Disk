// Trade-Disk — taking a big list in fair parts. A test that can only hold N items must not
// always take the first N: sorted by date, that is always the oldest days. The list is put
// in a fixed mixed order (a hash of each item's key), then cut into parts. Every part is
// spread over the whole period, the same request always gives the same part, and running
// all the parts covers every item exactly once.
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}
export const spread = (list, key) => list.map((x) => [hash(key(x)), key(x), x]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[2]);
export function takePart(list, key, size, part = 1) {
  const parts = Math.max(1, Math.ceil(list.length / size)), n = Math.min(parts, Math.max(1, Math.floor(+part) || 1));
  return { items: parts === 1 ? list : spread(list, key).slice((n - 1) * size, n * size), part: n, parts, total: list.length };
}
