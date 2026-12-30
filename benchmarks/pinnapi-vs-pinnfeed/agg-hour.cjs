"use strict";
// Pools the segments listed in run-hour.json. usage: node agg-hour.cjs
const fs = require("fs"), path = require("path");
const run = JSON.parse(fs.readFileSync(path.join(__dirname, "run-hour.json"), "utf8"));
const SPORT = { 1: "soccer", 2: "tennis", 3: "basketball", 4: "hockey", 5: "volleyball", 6: "handball", 7: "football", 8: "mma", 9: "baseball", 10: "other", 11: "rugby", 12: "cricket", 13: "esports" };
const pc = (a, b) => (b ? Math.round((1000 * a) / b) / 10 + "%" : "-");
const tot = { paired: 0, a0: 0, f0: 0, a100: 0, f100: 0, tie100: 0, moves: 0, ma: 0, mf: 0, seenA: 0, seenF: 0, onlyA: 0, onlyF: 0, sec: 0, hist: {}, sport: {} };
console.log(`segments: ${run.segments.length}, observed ${run.observed} s of ${run.target} s target\n`);
console.log("segment | start (UTC) | seconds | PinnFeed address | games matched | paired changes | pinnapi first | PinnFeed first | median gap ms | distinct moves pinnapi:PinnFeed | notes");
run.segments.forEach((s, i) => {
  const j = JSON.parse(fs.readFileSync(path.join(s.dir, "summary.json"), "utf8"));
  const p = j.pairedChanges, f = p.firstByTieThreshold["0ms"], g = p.firstByTieThreshold["100ms"], m = j.distinctMoves, mf = m.firstByTieThreshold["0ms"], c = j.changes;
  const addr = (s.connected.find((l) => l.includes("pinnfeed")) || "").split("->")[1] || "?";
  console.log([i + 1, j.startedAt.slice(11, 19), j.observedSeconds, addr.trim(), j.events.matched, p.n, f.pinnapiFirst + " (" + pc(f.pinnapiFirst, p.n) + ")", f.pinnfeedFirst + " (" + pc(f.pinnfeedFirst, p.n) + ")", p.differenceMs.median, mf.pinnapiFirst + ":" + mf.pinnfeedFirst, (s.stoppedEarly ? "stopped early: " + s.stoppedEarly : "") + (s.viaLoopback ? " LOOPBACK" : "")].join(" | "));
  tot.paired += p.n; tot.a0 += f.pinnapiFirst; tot.f0 += f.pinnfeedFirst; tot.a100 += g.pinnapiFirst; tot.f100 += g.pinnfeedFirst; tot.tie100 += g.tie;
  tot.moves += m.n; tot.ma += mf.pinnapiFirst; tot.mf += mf.pinnfeedFirst; tot.sec += j.observedSeconds;
  tot.seenA += c.onMatchedSelections.pinnapi; tot.seenF += c.onMatchedSelections.pinnfeed; tot.onlyA += c.onlyOneSide.pinnapi; tot.onlyF += c.onlyOneSide.pinnfeed;
  for (const [k, v] of Object.entries(j.histogramMs)) tot.hist[k] = (tot.hist[k] || 0) + v;
  for (const [sp, v] of Object.entries(j.bySport || {})) { const x = (v.changes.firstByTieThreshold || {})["0ms"] || {}, y = ((v.moves || {}).firstByTieThreshold || {})["0ms"] || {}; const t = (tot.sport[sp] ||= { n: 0, a: 0, f: 0, mn: 0, ma: 0, mf: 0, med: [] }); t.n += v.changes.n || 0; t.a += x.pinnapiFirst || 0; t.f += x.pinnfeedFirst || 0; t.mn += (v.moves || {}).n || 0; t.ma += y.pinnapiFirst || 0; t.mf += y.pinnfeedFirst || 0; if (v.changes.differenceMs && v.changes.differenceMs.median != null) t.med.push(v.changes.differenceMs.median); }
});
console.log(`\nPOOLED over ${(tot.sec / 60).toFixed(1)} minutes`);
console.log(`  paired price changes: ${tot.paired} | pinnapi first ${tot.a0} (${pc(tot.a0, tot.paired)}) | PinnFeed first ${tot.f0} (${pc(tot.f0, tot.paired)})`);
console.log(`  counting gaps under 100 ms as ties: pinnapi ${tot.a100} (${pc(tot.a100, tot.paired)}) | PinnFeed ${tot.f100} (${pc(tot.f100, tot.paired)}) | ties ${tot.tie100}`);
console.log(`  distinct moves: ${tot.moves} | pinnapi first ${tot.ma} (${pc(tot.ma, tot.moves)}) | PinnFeed first ${tot.mf} (${pc(tot.mf, tot.moves)})`);
console.log(`  price changes on selections both carry: pinnapi ${tot.seenA}, PinnFeed ${tot.seenF} | seen on one side only: pinnapi ${tot.onlyA}, PinnFeed ${tot.onlyF}`);
const bins = Object.entries(tot.hist); const neg = bins.filter(([k]) => k.startsWith("-")).reduce((a, [, v]) => a + v, 0);
console.log("  gap histogram, ms (PinnFeed minus pinnapi; negative = PinnFeed first): " + bins.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" | "));
let acc = 0, medBin = "?"; for (const [k, v] of bins) { acc += v; if (acc >= tot.paired / 2) { medBin = k; break; } }
console.log(`  pooled median gap lies in the bin ${medBin} ms; share inside 100 ms either way: ${pc(bins.filter(([k]) => ["-100..-50", "-50..-10", "-10..0", "0..10", "10..50", "50..100"].includes(k)).reduce((a, [, v]) => a + v, 0), tot.paired)}`);
console.log("  by sport:");
for (const [sp, t] of Object.entries(tot.sport).sort((a, b) => b[1].n - a[1].n)) console.log(`    ${(SPORT[sp] || sp).padEnd(11)} changes ${t.n} | pinnapi ${t.a} (${pc(t.a, t.n)}) | PinnFeed ${t.f} (${pc(t.f, t.n)}) | moves ${t.mn} (${t.ma}:${t.mf}) | segment medians ms ${t.med.join(", ")}`);
