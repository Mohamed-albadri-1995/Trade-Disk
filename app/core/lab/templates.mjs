// Trade-Disk — the Lab's starter strategies. Classic, well-understood daily setups
// written in the engine's own grammar, so a trader can load one, see it on the
// chart, backtest it, then edit or save their own. They are examples, not advice —
// the whole point of the Lab is to test them honestly before trusting any of them.

export const TEMPLATES = [
  {
    id: 'tpl-sma-trend', name: 'SMA 20/50 Trend', side: 'long',
    about: 'Buy when the 20-day average crosses above the 50-day; exit on the cross back down. An ATR stop and a 2R/4R scale-out.',
    doc: {
      name: 'SMA 20/50 Trend', side: 'long', stage: 'development', fill: 'desk',
      entry: { logic: 'AND', rules: [{ left: { kind: 'primitive', name: 'sma', params: { length: 20 } }, op: 'cross_above', right: { kind: 'primitive', name: 'sma', params: { length: 50 } } }] },
      exit: { logic: 'OR', rules: [{ left: { kind: 'primitive', name: 'sma', params: { length: 20 } }, op: 'cross_below', right: { kind: 'primitive', name: 'sma', params: { length: 50 } } }] },
      risk: { sl: { type: 'atr', value: 2.5 }, targets: [{ fraction: 0.5, r_multiple: 2 }, { fraction: 0.5, r_multiple: 4 }] },
    },
  },
  {
    id: 'tpl-rsi2', name: 'RSI(2) Pullback', side: 'long',
    about: "Larry Connors' mean-reversion: in an uptrend (above the 200-day), buy a 2-period RSI under 10; exit when RSI pops over 70 or price reclaims the 5-day average.",
    doc: {
      name: 'RSI(2) Pullback', side: 'long', stage: 'development', fill: 'desk',
      entry: { logic: 'AND', rules: [
        { left: { kind: 'price', source: 'close' }, op: 'gt', right: { kind: 'primitive', name: 'sma', params: { length: 200 } } },
        { left: { kind: 'primitive', name: 'rsi', params: { length: 2 } }, op: 'lt', right: { kind: 'const', value: 10 } },
      ] },
      exit: { logic: 'OR', rules: [
        { left: { kind: 'primitive', name: 'rsi', params: { length: 2 } }, op: 'gt', right: { kind: 'const', value: 70 } },
        { left: { kind: 'price', source: 'close' }, op: 'gt', right: { kind: 'primitive', name: 'sma', params: { length: 5 } } },
      ] },
      risk: { sl: { type: 'pct', value: 6 }, max_entries_per_day: 1 },
    },
  },
  {
    id: 'tpl-donchian', name: '20-day Breakout', side: 'long',
    about: 'A Donchian breakout: buy when price closes above the prior 20-day high; exit when it closes below the prior 10-day low. ATR stop.',
    doc: {
      name: '20-day Breakout', side: 'long', stage: 'development', fill: 'desk',
      entry: { logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op: 'cross_above', right: { kind: 'primitive', name: 'window_high', params: { length: 20 }, offset: 1 } }] },
      exit: { logic: 'OR', rules: [{ left: { kind: 'price', source: 'close' }, op: 'cross_below', right: { kind: 'primitive', name: 'window_low', params: { length: 10 }, offset: 1 } }] },
      risk: { sl: { type: 'atr', value: 3 } },
    },
  },
  {
    id: 'tpl-bb-mr', name: 'Bollinger Mean-Reversion', side: 'long',
    about: 'Buy a close back below the lower Bollinger band (oversold) and exit at the middle band. A fixed percentage stop.',
    doc: {
      name: 'Bollinger Mean-Reversion', side: 'long', stage: 'development', fill: 'desk',
      entry: { logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op: 'cross_below', right: { kind: 'primitive', name: 'bb', sub: 'lower', params: { length: 20, mult: 2 } } }] },
      exit: { logic: 'OR', rules: [{ left: { kind: 'price', source: 'close' }, op: 'ge', right: { kind: 'primitive', name: 'bb', sub: 'middle', params: { length: 20, mult: 2 } } }] },
      risk: { sl: { type: 'pct', value: 6 }, min_hold_bars: 1 },
    },
  },
];

// Examples for futures: the levels day traders watch. Built for buying; the test can turn them around and trade both ways.
const at = (name, sub, params) => ({ kind: 'primitive', name, ...(sub ? { sub } : {}), ...(params ? { params } : {}) }), close = { kind: 'price', source: 'close' };
const one = (id, name, about, doc) => ({ id, name, side: 'long', market: 'futures', about, doc: { name, side: 'long', market: 'futures', stage: 'development', fill: 'next_open', ...doc } });
export const FUTURES_TEMPLATES = [
  one('fut-first30', 'Break of the first 30 minutes', 'Buy when the price closes above the high of the first 30 minutes of the day session. Stop at the low of these 30 minutes, target 1.5 times the risk, once a day.',
    { entry: { logic: 'AND', rules: [{ left: close, op: 'cross_above', right: at('first_range', 'high', { minutes: 30 }) }] }, risk: { sl: { type: 'prim', anchor: 'first_range', sub: 'low', params: { minutes: 30 }, freeze: true }, targets: [{ fraction: 1, r_multiple: 1.5 }], max_entries_per_day: 1 } }),
  one('fut-night', 'Break of the night', 'Buy when the price closes above the high of the night before. Stop 3 average candles away, target twice the risk, once a day.',
    { entry: { logic: 'AND', rules: [{ left: close, op: 'cross_above', right: at('night_range', 'high') }] }, risk: { sl: { type: 'atr', value: 3 }, targets: [{ fraction: 1, r_multiple: 2 }], max_entries_per_day: 1 } }),
  one('fut-yesterday', 'Break of yesterday', 'Buy when the price closes above yesterday’s high. Stop 3 average candles away, target twice the risk, once a day.',
    { entry: { logic: 'AND', rules: [{ left: close, op: 'cross_above', right: at('yesterday', 'high') }] }, risk: { sl: { type: 'atr', value: 3 }, targets: [{ fraction: 1, r_multiple: 2 }], max_entries_per_day: 1 } }),
  one('fut-average', 'Back to the average price', 'Buy when the price is 4 average candles below the average price of the day, sell when it is back. Stop 3 average candles away.',
    { entry: { logic: 'AND', rules: [{ left: close, op: 'lt', right: { kind: 'expr', operator: 'sub', left: at('vwap'), right: { kind: 'expr', operator: 'mul', left: { kind: 'const', value: 4 }, right: at('atr', null, { length: 14 }) } } }] }, exit: { logic: 'OR', rules: [{ left: close, op: 'ge', right: at('vwap') }] }, risk: { sl: { type: 'atr', value: 3 }, max_entries_per_day: 2 } }),
  one('fut-pullback', 'Pullback in a trend', 'The 20-candle average is above the 50-candle one and the price above the average price of the day: buy when a candle bounces up off the 20-candle average. Stop 2 average candles away, target twice the risk.',
    { entry: { logic: 'AND', rules: [{ left: at('ema', null, { length: 20 }), op: 'gt', right: at('ema', null, { length: 50 }) }, { left: close, op: 'gt', right: at('vwap') }, { left: close, op: 'bounce_up', right: at('ema', null, { length: 20 }) }] }, risk: { sl: { type: 'atr', value: 2 }, targets: [{ fraction: 1, r_multiple: 2 }], max_entries_per_day: 2 } }),
];
