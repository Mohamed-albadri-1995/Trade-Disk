// Price research — the recorded finds, from a private file: day,screener,ticker,MMDDHHMMSS (New York, first seen).
// One account only. Repeated sightings become one candidate, by the evaluation's own rule.
import { candidates, secondsAt } from '../../core/evaluation/time.mjs';
import { polygonName } from './market.mjs';

export const NAMES = { ma: 'ma-stack-breakout', gr: 'growth-pullback', pr: 'premarket-movers', vo: 'volume-surges', tr: 'trend-leaders' };
export function readFinds(text) {
  const rows = text.trim().split('\n').map((l) => {
    const [day, s, t, x] = l.split(','); if (!/^\d{4}-\d\d-\d\d$/.test(day) || !NAMES[s] || !t || !/^\d{10}$/.test(x)) throw new Error(`a find that cannot be read: ${l}`);
    const year = +day.slice(0, 4) + (x.slice(0, 2) === '01' && day.slice(5, 7) === '12' ? 1 : 0), discovered = secondsAt(`${year}-${x.slice(0, 2)}-${x.slice(2, 4)}`, +x.slice(4, 6) * 60 + +x.slice(6, 8)) + +x.slice(8);
    return { account: 'main', screener: NAMES[s], symbol: polygonName(t), rules: null, discovered };
  });
  return candidates(rows);
}
