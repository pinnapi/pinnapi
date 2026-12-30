"use strict";
// Prints the result of the run that just finished as a Markdown table (used by the GitHub workflow).
// Reads run-hour.json and each segment's summary.json in this folder. No network, no keys.
const fs = require("fs"), path = require("path");
const here = __dirname, pc = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "-"), n = (x) => Number(x).toLocaleString("en-US");
let run = null; try { run = JSON.parse(fs.readFileSync(path.join(here, "run-hour.json"), "utf8")); } catch {}
const rows = [], T = { sec: 0, paired: 0, a: 0, f: 0, a100: 0, f100: 0, tie100: 0 };
for (const s of (run && run.segments) || []) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(path.isAbsolute(s.dir) ? s.dir : path.join(here, s.dir), "summary.json"), "utf8")); } catch { continue; }
  const p = j.pairedChanges, z = p.firstByTieThreshold["0ms"], h = p.firstByTieThreshold["100ms"], ping = j.connection.pingRoundTripMs;
  rows.push(`| ${j.startedAt.slice(0, 19).replace("T", " ")} | ${j.observedSeconds} | ${j.events.matched} | ${n(p.n)} | ${pc(z.pinnapiFirst, p.n)} | ${pc(z.pinnfeedFirst, p.n)} | ${n(p.differenceMs.median)} ms | ${n(ping.pinnfeed.median)} ms | ${n(ping.pinnapi.median)} ms | ${j.stoppedEarly || "ran its full time"} |`);
  T.sec += j.observedSeconds; T.paired += p.n; T.a += z.pinnapiFirst; T.f += z.pinnfeedFirst; T.a100 += h.pinnapiFirst; T.f100 += h.pinnfeedFirst; T.tie100 += h.tie;
}
console.log("## pinnapi and PinnFeed, WebSocket feeds side by side\n");
console.log(`Run on a GitHub machine (${process.env.RUNNER_OS || "local"}${process.env.RUNNER_ARCH ? ", " + process.env.RUNNER_ARCH : ""}) from commit \`${(process.env.GITHUB_SHA || "local").slice(0, 7)}\`. pinnapi operates one of the two feeds.\n`);
if (!rows.length) { console.log("No segment produced a result. The log of the run is in the attached download and in the step above."); process.exit(0); }
console.log(`**${n(T.paired)} price changes delivered by both feeds in ${Math.round(T.sec / 60) === 1 ? "1 minute" : Math.round(T.sec / 60) + " minutes"}: pinnapi first ${pc(T.a, T.paired)}, PinnFeed first ${pc(T.f, T.paired)}.**\n`);
console.log(`Counting gaps under 100 ms as ties: pinnapi ${pc(T.a100, T.paired)}, PinnFeed ${pc(T.f100, T.paired)}, ties ${pc(T.tie100, T.paired)}.\n`);
console.log("| Start (UTC) | Seconds | Games on both | Paired changes | pinnapi first | PinnFeed first | Median gap | Ping, PinnFeed | Ping, pinnapi | How it ended |\n|---|---|---|---|---|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log("\nThe raw recordings of this run are attached to it as a download. How the test works and how to read it: `benchmarks/pinnapi-vs-pinnfeed/README.md`.");
