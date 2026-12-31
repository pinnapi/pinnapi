// From raw recordings, writes timings.csv: one row per matched price change, with no prices, games or markets.
//   row      row number
//   segment  number of the segment, in the order the folders are listed (printed when the script runs)
//   sport    pinnapi's sport id
//   pinnapi_ms, pinnfeed_ms   when each feed delivered the change, in milliseconds on the test machine's clock
//                             since that segment's process started
//   once     1 when that price appeared exactly once on each side for its selection, else 0
// The pairing is repeated with the function the measurement used (pair in ws-analysis.mjs) and each segment is
// checked against its summary.json.
//   node export-timings.mjs                   every folder under results/, file written to results/timings.csv
//   node export-timings.mjs --out DIR DIR...  the given result folders, file written to the --out folder
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { pair } from './ws-analysis.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const o = args.indexOf('--out'), outArg = o < 0 ? null : args.splice(o, 2)[1];
let dirs = args.map(d => path.resolve(d));
if (!dirs.length) { const r = path.join(HERE, 'results'); dirs = fs.existsSync(r) ? fs.readdirSync(r).map(d => path.join(r, d)).filter(d => fs.existsSync(path.join(d, 'raw.jsonl'))) : []; }
if (!dirs.length) { console.log('no raw recording found'); process.exit(0); }
dirs.sort((x, y) => path.basename(x) < path.basename(y) ? -1 : 1);
const out = path.join(outArg ? path.resolve(outArg) : path.join(HERE, 'results'), 'timings.csv');
const num = x => String(Math.round(x * 1000) / 1000), pc = (x, y) => y ? (100 * x / y).toFixed(1) + '%' : '-';
const csv = fs.createWriteStream(out); csv.write('row,segment,sport,pinnapi_ms,pinnfeed_ms,once\n');
let row = 0, total = 0, firstA = 0, once = 0, onceA = 0, bad = 0;
for (const [i, dir] of dirs.entries()) {
  const changes = { pinnfeed: [], pinnapi: [] }, seen = { pinnfeed: new Map(), pinnapi: new Map() };
  for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(dir, 'raw.jsonl')) })) {
    if (!line.startsWith('{"kind":"change"')) continue;
    const r = JSON.parse(line); if (!changes[r.service]) continue;
    changes[r.service].push({ key: r.key, price: r.price, t: r.t });
    const k = r.key + '=' + r.price; seen[r.service].set(k, (seen[r.service].get(k) ?? 0) + 1);
  }
  let sportOf = {}, expect = null;
  try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); sportOf = s.eventSports ?? {}; expect = [s.pairedChanges.n, s.pairedChanges.firstByTieThreshold['0ms'].pinnapiFirst]; } catch {}
  const pairs = pair(changes.pinnfeed, changes.pinnapi).map(([f, a]) => {
    const k = a.key + '=' + a.price;
    return { key: a.key, a: a.t, f: f.t, sport: sportOf[a.key.split('|')[0]] ?? '', once: seen.pinnapi.get(k) === 1 && seen.pinnfeed.get(k) === 1 ? 1 : 0 };
  }).sort((x, y) => Math.min(x.a, x.f) - Math.min(y.a, y.f) || x.a - y.a || x.f - y.f || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  for (const p of pairs) csv.write(`${++row},${i + 1},${p.sport},${num(p.a)},${num(p.f)},${p.once}\n`);
  const a = pairs.filter(p => p.f > p.a).length, ok = !expect || (expect[0] === pairs.length && expect[1] === a); if (!ok) bad++;
  total += pairs.length; firstA += a; once += pairs.filter(p => p.once).length; onceA += pairs.filter(p => p.once && p.f > p.a).length;
  console.log(`segment ${i + 1} ${path.basename(dir)}: ${pairs.length} matched changes, pinnapi first ${a}${expect ? (ok ? ' (same as its summary)' : ` (DIFFERS from its summary: ${expect[0]} and ${expect[1]})`) : ''}`);
}
await new Promise(r => csv.end(r));
console.log(`ALL: ${total} matched changes, pinnapi first ${firstA} (${pc(firstA, total)}) | prices seen once on each side: ${once}, pinnapi first ${pc(onceA, once)}`);
console.log(`written: ${out} (${row} rows)`);
if (bad) process.exitCode = 1;
