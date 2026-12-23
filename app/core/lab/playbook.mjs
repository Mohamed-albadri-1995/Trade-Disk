// Trade-Disk — a Playbook: one screener's rules and one strategy version, pinned, with the
// tests that support them. It never places a trade; it tells the trader what was tested.
export const STATUSES = [
  { id: 'draft', label: 'Draft', about: 'Saved, but not tested enough.' }, { id: 'testing', label: 'Testing', about: 'You are still testing it in the Lab.' },
  { id: 'paper', label: 'Paper', about: 'You watch it live and write down what would have happened. No money.' },
  { id: 'proven', label: 'Proven', about: 'It passed every check you set.' }, { id: 'retired', label: 'Retired', about: 'No longer used.' }];
// Starting points the trader can change, not laws: no number here promises a profit.
export const CRITERIA = { minTrades: 100, minDays: 40, minSymbols: 20, minAverage: 0, maxDropR: 15, checkPeriod: true, consistent: true, doubleCost: true };
export const criteriaOf = (c = {}) => { const o = { ...CRITERIA }; for (const k of Object.keys(CRITERIA)) if (c?.[k] !== undefined && c[k] !== '' && c[k] !== null) o[k] = typeof CRITERIA[k] === 'boolean' ? !!c[k] : Number.isFinite(+c[k]) ? Math.max(0, +c[k]) : CRITERIA[k]; return o; };

export function checklist(criteria, summary, run) {
  const c = criteriaOf(criteria), s = summary, row = (label, ok, have) => ({ label, ok: !!ok, have });
  if (!s) return [row('At least one finished test', false, 'none')];
  const rows = [
    row('The test is complete, not one part of it', run?.status === 'completed', run?.status === 'completed' ? 'complete' : 'part of it'),
    row(`At least ${c.minTrades} trades`, s.trades >= c.minTrades, `${s.trades}`), row(`On at least ${c.minDays} different days`, s.days >= c.minDays, `${s.days}`), row(`In at least ${c.minSymbols} different stocks`, s.symbols >= c.minSymbols, `${s.symbols}`),
    row(`More than ${c.minAverage}% a trade on average, after costs`, s.avg > c.minAverage, s.avg == null ? 'no trades' : `${s.avg}%`),
    row(`Largest drop no more than ${c.maxDropR} R`, s.dropR != null && s.dropR <= c.maxDropR, s.dropR == null ? 'unknown: some trades have no stop' : `${s.dropR} R`)];
  if (c.checkPeriod) rows.push(row('Still made money in the last part of the period', s.check?.verdict === 'held', s.check?.after?.average != null ? `${s.check.after.average}% over ${s.check.after.trades} trades` : 'not enough trades'));
  if (c.consistent) { const g = (s.blocks || []).filter((b) => b.trades && b.avg > 0).length; rows.push(row('Made money in at least 3 of 4 parts of the period', g >= 3, `${g} of 4`)); }
  if (c.doubleCost) rows.push(row('Still makes money if costs are double', s.cost?.double > 0, s.cost ? `${s.cost.double}%` : 'no trades'));
  return rows;
}
// Does this test support this Playbook? The rules, the strategy and the candles must be the same.
export function mismatch(config, run) {
  if (!run) return 'this old test did not record what it tested';
  if (!run.screener) return 'this test did not use a screener’s finds';
  if (run.screener.id !== config.screener.id) return 'this test used another screener';
  if (run.strategy.hash !== config.strategy.hash) return 'this test used another version of the strategy';
  if (String(run.timeframe) !== String(config.timeframe)) return 'this test used other candles';
  return null;
}
