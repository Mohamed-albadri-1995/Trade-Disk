// Trade-Disk — what a trade costs in spread and slippage, by how easily the stock trades.
// These are ESTIMATES for a small market order, not quotes: the free feeds carry no bid and
// ask. A stock trading billions a day costs a few hundredths of a percent; one trading a
// million a day can cost a percent and a half to get in and out. Never less than half a cent
// a share each way, which is what makes cheap stocks expensive.
const TIERS = [[500e6, 3], [100e6, 6], [20e6, 15], [5e6, 35], [1e6, 80], [0, 200]];   // average $ traded a day → bps per side
export const UNKNOWN_BPS = 35;
export function sideBps({ price, dollarVol } = {}) {
  const tier = dollarVol == null || !Number.isFinite(dollarVol) ? UNKNOWN_BPS : TIERS.find(([min]) => dollarVol >= min)[1];
  return Math.min(300, Math.max(tier, price > 0 ? 50 / price : 0));
}
// average dollars traded a day over the 20 daily bars BEFORE index i (never the day itself)
export function dollarVolBefore(bars, i) {
  const w = bars.slice(Math.max(0, i - 20), Math.max(0, i)).filter((b) => b.v > 0 && b.c > 0);
  return w.length >= 5 ? w.reduce((s, b) => s + b.v * b.c, 0) / w.length : null;
}
