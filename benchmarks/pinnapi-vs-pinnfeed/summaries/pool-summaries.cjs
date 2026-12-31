"use strict";
// Adds up the per-segment result files in summaries/ and prints the tables shown in the README.
// usage: node pool-summaries.cjs        (reads only the files in this folder; no network, no keys)
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "summaries");
const pc = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "-");
const zero = () => ({ sec: 0, paired: 0, a: 0, f: 0, a100: 0, f100: 0, tie100: 0, moves: 0, ma: 0, mf: 0, hist: {} });
const T = zero(), runs = []; let lastEnd = 0; // a new run starts after a break of more than 30 minutes
console.log("start (UTC) | seconds | games matched | paired changes | pinnapi first | PinnFeed first | median gap ms | ping round trip ms, median (max): PinnFeed | pinnapi | how it ended");
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const p = j.pairedChanges, z = p.firstByTieThreshold["0ms"], h = p.firstByTieThreshold["100ms"], m = j.distinctMoves, mz = m.firstByTieThreshold["0ms"], ping = j.connection.pingRoundTripMs;
  console.log([j.startedAt.slice(11, 19), j.observedSeconds, j.events.matched, p.n, `${z.pinnapiFirst} (${pc(z.pinnapiFirst, p.n)})`, `${z.pinnfeedFirst} (${pc(z.pinnfeedFirst, p.n)})`, p.differenceMs.median,
    `${ping.pinnfeed.median} (${ping.pinnfeed.max})`, `${ping.pinnapi.median} (${ping.pinnapi.max})`, j.stoppedEarly || "ran its full time"].join(" | "));
  if (!runs.length || Date.parse(j.startedAt) - lastEnd > 30 * 60000) runs.push({ ...zero(), from: j.startedAt.slice(11, 16) });
  lastEnd = Date.parse(j.endedAt); const R = runs[runs.length - 1]; R.to = j.endedAt.slice(11, 16);
  for (const X of [T, R]) {
    X.sec += j.observedSeconds; X.paired += p.n; X.a += z.pinnapiFirst; X.f += z.pinnfeedFirst; X.a100 += h.pinnapiFirst; X.f100 += h.pinnfeedFirst; X.tie100 += h.tie; X.moves += m.n; X.ma += mz.pinnapiFirst; X.mf += mz.pinnfeedFirst;
    for (const [k, v] of Object.entries(j.histogramMs)) X.hist[k] = (X.hist[k] || 0) + v;
  }
}
console.log("");
runs.forEach((R, i) => console.log(`RUN ${i + 1}, ${R.from} to ${R.to} UTC, ${R.sec} seconds: paired ${R.paired} | pinnapi first ${R.a} (${pc(R.a, R.paired)}) | PinnFeed first ${R.f} (${pc(R.f, R.paired)}) | with gaps under 100 ms as ties: ${pc(R.a100, R.paired)} / ${pc(R.f100, R.paired)} / ties ${pc(R.tie100, R.paired)} | distinct moves ${R.moves}, pinnapi first ${pc(R.ma, R.moves)}`));
console.log(`\nALL SEGMENTS, ${T.sec} seconds`);
console.log(`  paired price changes ${T.paired} | pinnapi first ${T.a} (${pc(T.a, T.paired)}) | PinnFeed first ${T.f} (${pc(T.f, T.paired)})`);
console.log(`  counting gaps under 100 ms as ties: pinnapi ${T.a100} (${pc(T.a100, T.paired)}) | PinnFeed ${T.f100} (${pc(T.f100, T.paired)}) | ties ${T.tie100} (${pc(T.tie100, T.paired)})`);
console.log(`  distinct moves ${T.moves} | pinnapi first ${T.ma} (${pc(T.ma, T.moves)}) | PinnFeed first ${T.mf} (${pc(T.mf, T.moves)})`);
console.log("  gap in ms, PinnFeed arrival minus pinnapi arrival (negative = PinnFeed first):");
for (const [k, v] of Object.entries(T.hist)) console.log(`    ${k.padEnd(20)} ${String(v).padStart(7)}  ${pc(v, T.paired)}`);
