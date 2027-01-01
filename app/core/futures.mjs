// Trade-Disk — futures contracts: which product a contract name belongs to, and what one full point of its price is
// worth in dollars (the exchange's contract size). A product that is not listed is unknown: nothing is guessed.
const POINT = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, EMD: 100, NKD: 5,                                      // share indexes
  CL: 1000, QM: 500, MCL: 100, NG: 10000, QG: 2500, MNG: 1000, RB: 42000, HO: 42000,                                      // energy
  GC: 100, QO: 50, MGC: 10, SI: 5000, QI: 2500, SIL: 1000, HG: 25000, QC: 12500, MHG: 2500, PL: 50, PA: 100,              // metals
  '6E': 125000, E7: 62500, M6E: 12500, '6B': 62500, M6B: 6250, '6A': 100000, M6A: 10000, '6C': 100000, '6J': 12500000, '6S': 125000, '6N': 100000, '6M': 500000,   // currencies
  ZT: 2000, ZF: 1000, ZN: 1000, TN: 1000, ZB: 1000, UB: 1000,                                                             // interest rates
  ZC: 50, ZS: 50, ZW: 50, KE: 50, XC: 10, XK: 10, XW: 10, ZM: 100, ZL: 600, LE: 400, HE: 400, GF: 500,                    // farm
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,                                                                                    // crypto
};
// 'MNQH7', 'MNQH27', 'M2KZ6', '6EH7' or just 'ES' → the product
export function productOf(contract) {
  const s = String(contract || '').trim().toUpperCase().replace(/^[/@]/, ''); if (s in POINT) return s;
  return /^([A-Z0-9]{1,4}?)[FGHJKMNQUVXZ]\d{1,4}$/.exec(s)?.[1] || null;
}
export const pointValue = (contract) => POINT[productOf(contract)] ?? null;
// The small (micro) contracts, and about what one contract costs one way with all fees together (Tradovate's free plan). Used only
// where the real fee is not known
export const isMicro = (contract) => /^(M|SIL$)/.test(productOf(contract) || '');
export const FEES = { micro: 0.95, standard: 2.9 };
export const usualFees = (contract, qty) => Math.round(2 * qty * FEES[isMicro(contract) ? 'micro' : 'standard'] * 100) / 100;   // bought and sold again
export const isCrypto = (contract) => ['BTC', 'MBT', 'ETH', 'MET'].includes(productOf(contract));
