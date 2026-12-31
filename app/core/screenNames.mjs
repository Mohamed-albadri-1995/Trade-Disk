// Trade-Disk — one name per screener, everywhere. The old desk recorded its finds under
// its own names; where it ran the same idea as one of today's screeners, its record takes
// today's name with “(old desk)”: it looked at other times, so its finds stay apart. The rest
// are stopped screeners, each with a plain description.

import { listScreeners } from './screeners.mjs';

export const SAME_AS = { 'big-move': 'volume-surges', 'pre-mkt': 'premarket-movers', trend: 'trend-leaders', 'canslim-pullback': 'growth-pullback', 'ma-stack-breakout': 'ma-stack-breakout' };
export const HIDDEN = new Set(['zz-chart-test']);
const OLD = {
  'ma-stack-pullback': ['MA Stack Pullback', 'Moving averages stacked upward, but the price still below its 1-month high.'],
  'pre-market-gap': ['Pre-Market Gap', 'Opened at least 3% above or below the last close, with heavy pre-market volume.'],
  'stocks-in-play': ['Stocks in Play', 'Any stock above $5: the plain yardstick the other screeners were compared with.'],
  'vwap-reclaim': ['VWAP Cross Up', 'Price rose back above the day’s average price (VWAP) on at least double the usual volume.'],
  'vwap-reclaim-mirror': ['VWAP Cross Down', 'Price fell below the day’s average price (VWAP) on at least double the usual volume.'],
  'after-open-volume': ['After-Open Volume', 'Over 10 million shares traded and a move of 3% or more, after the open.'],
  'gap-volume': ['Gap Up + Volume', 'Up more than 5% before the open, with strong volume.'],
  overextended: ['Overextended', 'The old desk’s “overextended” list. Its exact rules were not kept.'],
  'overextended-mirror': ['Overextended (opposite)', 'The opposite of the old “overextended” list. Its exact rules were not kept.'],
  '20-day-break-mirror': ['1-Month Low Break', 'Price at or below its 1-month low, with rising volume.'],
  '52-week-break': ['52-Week Break', 'The old desk’s 52-week breakout list. Its exact rules were not kept.'],
};
const now = Object.fromEntries(listScreeners().map((s) => [s.key, s]));

// An old-desk screen key → { name, note }. A same-idea screen takes today's name.
export function oldScreen(key, fallback = null) {
  const s = now[SAME_AS[key]];
  if (s) return { name: `${s.name} (old desk)`, note: `${s.note} Recorded by the old desk.` };
  const [name, note] = OLD[key] || [fallback || key, 'A screener from the old desk.'];
  return { name, note };
}
// Catalog rows from the database, renamed and without test entries.
export const renameCatalog = (rows) => (rows || []).filter((r) => !HIDDEN.has(r.screen)).map((r) => ({ ...r, ...oldScreen(r.screen, r.name) }));
