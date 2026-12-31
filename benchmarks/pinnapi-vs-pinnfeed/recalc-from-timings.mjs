// Recalculates the timing figures of the README from the published arrival times alone (timings.csv).
// No network, no keys, no prices.   usage: node recalc-from-timings.mjs [timings.csv]
// The count of distinct moves is not here: it needs to know which game a change belongs to, and timings.csv
// carries no games. pool-summaries.cjs prints it from the result file of each segment.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { histogramOf } from './ws-analysis.mjs';

const file = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), 'timings.csv'));
const pc = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
const median = d => { const s = [...d].sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)]) : null; };
const all = [], once = [], bySeg = new Map(), bySport = new Map();
const add = (m, k, d) => { let a = m.get(k); if (!a) m.set(k, a = []); a.push(d); };
let head = true;
for await (const line of readline.createInterface({ input: fs.createReadStream(file) })) {
  if (head) { head = false; continue; }
  if (!line) continue;
  const [, segment, sport, a, f, o] = line.split(','), d = +f - +a; // d > 0: pinnapi arrived first
  all.push(d); if (o === '1') once.push(d); add(bySeg, +segment, d); add(bySport, sport || 'unknown', d);
}
const first = d => d.filter(x => x > 0).length;
console.log('segment | matched changes | pinnapi first | median gap ms');
for (const [k, d] of [...bySeg].sort((x, y) => x[0] - y[0])) console.log(`${k} | ${d.length} | ${pc(first(d), d.length)} | ${median(d)}`);
console.log('\nsport id | matched changes | pinnapi first');
for (const [k, d] of [...bySport].sort((x, y) => y[1].length - x[1].length)) console.log(`${k} | ${d.length} | ${pc(first(d), d.length)}`);
const n = all.length;
console.log(`\nALL: ${n} matched changes | pinnapi first ${first(all)} (${pc(first(all), n)}) | PinnFeed first ${all.filter(x => x < 0).length} (${pc(all.filter(x => x < 0).length, n)})`);
console.log(`counting gaps under 100 ms as ties: pinnapi ${pc(all.filter(x => x > 100).length, n)} | PinnFeed ${pc(all.filter(x => x < -100).length, n)} | ties ${pc(all.filter(x => Math.abs(x) <= 100).length, n)}`);
console.log('\nstricter check, only prices that appeared exactly once on each side:');
for (const s of [60, 30, 10, 5]) { const v = once.filter(x => Math.abs(x) <= s * 1000); console.log(`  at most ${String(s).padStart(2)} seconds apart: ${v.length} pairs | pinnapi first ${pc(first(v), v.length)}`); }
console.log('\ngap in ms, PinnFeed arrival minus pinnapi arrival (negative = PinnFeed first):');
for (const [k, v] of Object.entries(histogramOf(all))) console.log(`  ${k.padEnd(20)} ${String(v).padStart(7)}  ${pc(v, n)}`);
