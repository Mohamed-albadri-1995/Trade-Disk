// Screener Evaluation — THE frozen method, if there is one. null = none: the method is a draft and
// nothing can be Good. This file is the only way in: evaluate() takes no method from its caller.
// To freeze: put the recorded prices in ./evidence/, and write here
//   { frozenOn, finalCutoff, plan: { swing: [{ screener, rules, tests? }] }, evidence: 'file.json', seal }
// Everything is checked and calculated again when it is used (trusted.mjs). The change is a pull
// request like any other, so the date and the evidence can be reviewed before it counts.
export const RELEASE = null;
