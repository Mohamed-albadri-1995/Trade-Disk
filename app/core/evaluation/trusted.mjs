// Screener Evaluation — the one method evaluate() uses: the draft, or the release after full checking.
// A release that does not add up is an error, never a quiet return to the draft.
import { readFileSync } from 'node:fs';
import { freeze } from './freeze.mjs';
import { METHOD } from './method.mjs';
import { RELEASE } from './release.mjs';

let checked = null;
export function trustedMethod() {
  if (checked) return checked; if (RELEASE === null) return (checked = METHOD);
  const { evidence: file, seal, ...r } = RELEASE; if (!/^[a-z0-9-]+\.json$/.test(file || '')) throw new Error('the release names no evidence file');
  const m = freeze(METHOD, { ...r, evidence: JSON.parse(readFileSync(new URL(`./evidence/${file}`, import.meta.url), 'utf8')) });
  if (m.seal !== seal) throw new Error('the release does not match its seal: the method, the plan or the evidence was changed'); return (checked = m);
}
