// Price research — THE way to collect: one round = the collector and the saving schedule, always both.
//   POLYGON_KEY_FILE=… KEEPER_FILE=… node tools/prices/round.mjs <folder> 115
// First a save and a check that the reader's access really cannot write: if that fails, nothing is
// collected. Then both run. When the collector ends, however it ends, everything is saved once more, and
// every file, the changing ones too, is compared with its copy.
import { pathToFileURL } from 'node:url';
import { check, openBucket, readAccess, save, watch } from './bucket.mjs';
import { client, readKey } from './client.mjs';
import { collect } from './collect.mjs';
import { openStore } from './store.mjs';

export async function round({ folder, bucket, collecting, log = console.log }) {
  await save(folder, bucket); const r = await bucket.refused(); if (r.write !== 'AccessDenied' || r.delete !== 'AccessDenied' || r.there) throw new Error(`the bucket did not clearly refuse the reader (write ${r.write}, delete ${r.delete}): nothing is collected`); log(`the bucket refused the reader: write ${r.write}, delete ${r.delete}`);
  const work = collecting(), saves = await watch(folder, bucket, Infinity, { log, stop: work }), copy = await check(folder, bucket, { final: true }); log(`copy ${copy.whole ? 'whole' : 'NOT WHOLE'}: ${copy.files} files, ${copy.bytes} bytes, ${copy.bad.length} bad, ${copy.differs.length} different, ${copy.notSavedYet} not saved${[...copy.bad, ...copy.differs].slice(0, 5).map((x) => `; ${x}`).join('')}`);
  return { collector: await work, saves, copy };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const [folder, minutes] = process.argv.slice(2), store = openStore(folder), api = client({ key: readKey(process.env.POLYGON_KEY_FILE) });
  const r = await round({ folder, bucket: openBucket(readAccess(process.env.KEEPER_FILE)), collecting: () => collect({ store, api, minutes: Number(minutes) || 60 }) }), { bad, ...c } = r.collector; console.log(JSON.stringify({ collector: { ...c, bad: bad.length, first: bad.slice(0, 5) }, whole: r.copy.whole }));
  process.exitCode = c.status === 'restricted' ? 3 : c.status === 'stopped' || !r.copy.whole ? 1 : 0;
}
