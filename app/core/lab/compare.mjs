// Trade-Disk — what differs between tests. Two results can only be compared when everything
// except the thing being tried is the same; anything else that differs is named.
const LABEL = { screener: 'Stocks', strategy: 'Strategy', timeframe: 'Candles', period: 'Dates', provider: 'Prices', eligibility: 'How long a stock can be bought', entryAssumption: 'Entry assumption', cost: 'Costs', accounting: 'Money', complete: 'Complete' };
const S = (x) => JSON.stringify(x ?? null);
export function settingsOf(run) {
  if (!run) return null;
  return { screener: run.screener ? [run.screener.id, [...(run.screener.versions || [])].sort()] : [run.universe?.kind, run.universe?.symbols], strategy: run.strategy.hash, timeframe: run.timeframe, period: [run.start, run.end], provider: run.provider, eligibility: run.eligibility, entryAssumption: run.entryAssumption, cost: run.cost, accounting: run.accounting, complete: run.status === 'completed' };
}
export function compareRuns(runs) {
  const known = runs.filter(Boolean), st = known.map(settingsOf);
  const differ = Object.keys(LABEL).filter((k) => new Set(st.map((x) => S(x[k]))).size > 1), tried = differ.filter((k) => ['screener', 'strategy', 'timeframe'].includes(k)), other = differ.filter((k) => !tried.includes(k) && !(tried.includes('timeframe') && ['eligibility', 'provider', 'accounting'].includes(k)));
  const warnings = [];
  if (known.length < runs.length) warnings.push('One of these is an old test that did not record its settings, so it cannot be compared fairly.');
  if (other.length) warnings.push(`These settings also differ: ${other.map((k) => LABEL[k].toLowerCase()).join(', ')}. The difference in results may come from them.`);
  if (tried.length > 1) warnings.push(`More than one thing was changed (${tried.map((k) => LABEL[k].toLowerCase()).join(' and ')}), so you cannot tell which one made the difference.`);
  return { differ: differ.map((k) => ({ key: k, label: LABEL[k] })), tried, fair: !warnings.length && known.length > 1, warnings };
}
