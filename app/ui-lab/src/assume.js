// How a test turns a signal into a price, in words. Filled from the server's list when the
// Lab opens (core/lab/run.mjs), so there is one list.
export const ASSUME = [];
export const setAssume = (list) => ASSUME.splice(0, ASSUME.length, ...(list || []));
