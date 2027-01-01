// Trade-Disk — prices on a contract's own steps, dollars and clock times, written the same in every part of the tool.
export const MINUS = '−', sign = (x) => (x > 0 ? '+' : x < 0 ? MINUS : ''), has = (x) => typeof x === 'number' && Number.isFinite(x);
// how many decimals a step needs: 0.25 → 2, 0.0000005 → 7
export const digits = (tick) => { for (let d = 0; d < 10; d++) { const v = tick * 10 ** d; if (Math.round(v) >= 1 && Math.abs(v - Math.round(v)) < 1e-6) return d; } return 2; };
// c: the market's card. US bonds are written in 32nds: 104.859375 → 104'27.5
export function priceText(x, c, signed = false) {
  if (!has(x)) return '—'; const v = Math.abs(c.tick > 0 ? Math.round(x / c.tick) * c.tick : x), s = signed ? sign(x) : x < 0 ? MINUS : '';
  if (c.group !== 'rates') return s + v.toLocaleString('en-US', { minimumFractionDigits: digits(c.tick), maximumFractionDigits: digits(c.tick) });
  const all = Math.round(v * 256), part = (all % 256) / 8; return `${s}${Math.floor(all / 256)}'${String(Math.floor(part)).padStart(2, '0')}${part % 1 ? String(part % 1).slice(1) : ''}`;
}
export const dollars = (x, signed = false) => { if (!has(x)) return '—'; const v = Math.abs(x), d = v < 20 && v % 1 ? 2 : 0; return `${signed ? sign(x) : x < 0 ? MINUS : ''}$${v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`; };
export const clockText = (min) => `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;
