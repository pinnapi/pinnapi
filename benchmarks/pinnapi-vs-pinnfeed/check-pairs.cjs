"use strict";
// Independent check of a segment: only (selection, price) pairs that occur exactly once on each side,
// so the pairing cannot be ambiguous; split by how long the connection had been open.
const fs = require("fs"), path = require("path"), readline = require("readline");
const dir = process.argv[2];
const q = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]); };
(async () => {
  const seen = { pinnfeed: new Map(), pinnapi: new Map() }; let t0 = Infinity, t1 = 0, sample = null; const kinds = {};
  const feedAge = []; // PinnFeed: arrival minus its own send stamp, by time
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, "raw.jsonl")) });
  for await (const line of rl) {
    if (!line) continue; const r = JSON.parse(line); kinds[r.kind + ":" + (r.service || "")] = (kinds[r.kind + ":" + (r.service || "")] || 0) + 1;
    if (r.kind !== "change" || !seen[r.service]) continue;
    if (r.service === "pinnfeed" && !sample) sample = r;
    t0 = Math.min(t0, r.t); t1 = Math.max(t1, r.t);
    const k = r.key + "=" + r.price, m = seen[r.service]; const e = m.get(k); if (e) e.n++; else m.set(k, { n: 1, t: r.t });
    if (r.service === "pinnfeed" && r.msgTs && r.wall) feedAge.push([r.t, r.wall - r.msgTs]);
  }
  console.log("line kinds:", JSON.stringify(kinds)); console.log("pinnfeed change sample:", JSON.stringify(sample));
  const d = [];
  for (const [k, a] of seen.pinnapi) { const f = seen.pinnfeed.get(k); if (f && a.n === 1 && f.n === 1) d.push([Math.min(a.t, f.t) - t0, f.t - a.t]); }
  const all = d.map((x) => x[1]);
  const line = (name, v) => console.log(`  ${name.padEnd(26)} n=${v.length} | pinnapi first ${v.filter((x) => x > 0).length} (${Math.round((100 * v.filter((x) => x > 0).length) / (v.length || 1))}%) | PinnFeed first ${v.filter((x) => x < 0).length} | gap ms p10 ${q(v, 0.1)} p25 ${q(v, 0.25)} median ${q(v, 0.5)} p75 ${q(v, 0.75)} p90 ${q(v, 0.9)} | over 5 s pinnapi-first ${v.filter((x) => x > 5000).length}, PinnFeed-first ${v.filter((x) => x < -5000).length} | within 60 s ${v.filter((x) => Math.abs(x) <= 60000).length}`);
  console.log(`unambiguous pairs (price seen exactly once per side on that selection), segment length ${Math.round((t1 - t0) / 1000)} s:`);
  line("whole segment", all); line("  limited to 60 s gaps", all.filter((x) => Math.abs(x) <= 60000));
  for (const [a, b] of [[0, 15], [15, 60], [60, 180], [180, 420], [420, 660], [660, 900]]) line(`connection age ${a}-${b} s`, d.filter((x) => x[0] >= a * 1000 && x[0] < b * 1000 && Math.abs(x[1]) <= 60000).map((x) => x[1]));
  if (feedAge.length) { console.log("PinnFeed arrival minus its own message stamp (this PC's clock, not corrected), by connection age:"); for (const [a, b] of [[0, 15], [15, 60], [60, 180], [180, 420], [420, 660], [660, 900]]) { const v = feedAge.filter((x) => x[0] - t0 >= a * 1000 && x[0] - t0 < b * 1000).map((x) => x[1]); console.log(`  ${a}-${b} s: n=${v.length} median ${q(v, 0.5)} p90 ${q(v, 0.9)}`); } }
})();
