"use strict";
// Prints the result of the run that just finished as a Markdown table (used by the GitHub workflow).
// Reads run-hour.json, run-hour.log, each segment's summary.json, results/timings.csv and runner-location.txt
// in this folder. No network, no keys.
const fs = require("fs"), path = require("path");
const here = __dirname, pc = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "-"), n = (x) => Number(x).toLocaleString("en-US");
const read = (f) => { try { return fs.readFileSync(path.join(here, f), "utf8"); } catch { return ""; } };
let run = null; try { run = JSON.parse(read("run-hour.json")); } catch {}
const place = read("runner-location.txt").trim().replace(/[|\r\n]/g, " ") || "not known";
const failed = read("run-hour.log").split(/\r?\n/).filter((l) => l.includes(": FAILED"));
const rows = [], T = { sec: 0, paired: 0, a: 0, f: 0, a100: 0, f100: 0, tie100: 0 };
for (const s of (run && run.segments) || []) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(path.isAbsolute(s.dir) ? s.dir : path.join(here, s.dir), "summary.json"), "utf8")); } catch { continue; }
  const p = j.pairedChanges, z = p.firstByTieThreshold["0ms"], h = p.firstByTieThreshold["100ms"], ping = j.connection.pingRoundTripMs;
  rows.push(`| ${j.startedAt.slice(0, 19).replace("T", " ")} | ${j.observedSeconds} | ${j.events.matched} | ${n(p.n)} | ${pc(z.pinnapiFirst, p.n)} | ${pc(z.pinnfeedFirst, p.n)} | ${n(p.differenceMs.median)} ms | ${n(ping.pinnfeed.median)} / ${n(ping.pinnfeed.max)} ms | ${n(ping.pinnapi.median)} / ${n(ping.pinnapi.max)} ms | ${place} | ${j.stoppedEarly || "ran its full time"} |`);
  T.sec += j.observedSeconds; T.paired += p.n; T.a += z.pinnapiFirst; T.f += z.pinnfeedFirst; T.a100 += h.pinnapiFirst; T.f100 += h.pinnfeedFirst; T.tie100 += h.tie;
}
console.log("## pinnapi and PinnFeed, WebSocket feeds side by side\n");
console.log(`Run on a GitHub machine (${process.env.RUNNER_OS || "local"}${process.env.RUNNER_ARCH ? ", " + process.env.RUNNER_ARCH : ""}) from commit \`${(process.env.GITHUB_SHA || "local").slice(0, 7)}\`. Where the machine is: ${place}. pinnapi operates one of the two feeds.\n`);
if (failed.length) console.log(`Attempts in this run that produced no data: ${failed.length}.\n\n\`\`\`\n${failed.join("\n")}\n\`\`\`\n`);
if (!rows.length) { console.log("No segment produced a result. The log of the run is in the attached download and in the step above."); process.exit(0); }
console.log(`**${n(T.paired)} price changes delivered by both feeds in ${Math.round(T.sec / 60) === 1 ? "1 minute" : Math.round(T.sec / 60) + " minutes"}: pinnapi first ${pc(T.a, T.paired)}, PinnFeed first ${pc(T.f, T.paired)}.**\n`);
console.log(`Counting gaps under 100 ms as ties: pinnapi ${pc(T.a100, T.paired)}, PinnFeed ${pc(T.f100, T.paired)}, ties ${pc(T.tie100, T.paired)}.\n`);
// The stricter check, from the arrival times of this run: only prices that appeared exactly once on each side.
const once = read("results/timings.csv").split("\n").slice(1).map((l) => l.split(",")).filter((c) => c[5] === "1").map((c) => +c[4] - +c[3]);
if (once.length) console.log("Stricter check, only prices that appeared exactly once on each side: " + [60, 30, 10, 5].map((s) => { const v = once.filter((x) => Math.abs(x) <= s * 1000); return `at most ${s} s apart ${n(v.length)} pairs, pinnapi first ${pc(v.filter((x) => x > 0).length, v.length)}`; }).join("; ") + ".\n");
console.log("| Start (UTC) | Seconds | Games on both | Paired changes | pinnapi first | PinnFeed first | Median gap | Ping, PinnFeed (median / longest) | Ping, pinnapi (median / longest) | Test machine | How it ended |\n|---|---|---|---|---|---|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log("\nA ping is the round trip between the test machine and a service, so it depends on where the machine is. It is not the delay inside either feed.");
console.log("\nAttached to this run as a download: the summary file of each segment, the log, the arrival times of every matched price change (`timings.csv`: no prices, games or markets) and the output of the stricter check. The raw recording is deleted at the end of the run, because it holds PinnFeed's prices. How the test works and how to read it: `benchmarks/pinnapi-vs-pinnfeed/README.md`.");
