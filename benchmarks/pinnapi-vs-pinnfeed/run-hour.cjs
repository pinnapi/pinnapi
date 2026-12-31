"use strict";
// Runs the clean PinnFeed vs pinnapi WebSocket comparison in back-to-back segments until the
// observed time reaches the target. usage: node run-hour.cjs [totalSeconds=3600] [segmentSeconds=900]
// Writes progress to run-hour.log and the list of finished segments to run-hour.json. Prints no keys.
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const HERE = __dirname, TOTAL = +(process.argv[2] || 3600), SEG = +(process.argv[3] || 900);
const LOG = path.join(HERE, "run-hour.log"), OUT = path.join(HERE, "run-hour.json");
const log = (s) => { const line = new Date().toISOString() + " " + s; fs.appendFileSync(LOG, line + "\n"); console.log(line); };
const WAIT_AFTER_FAILURE_S = 60; // a refused or crashed attempt is not retried at once
const sleep = (s) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);
const redact = (s) => String(s).replace(/(ps_live_|key=)[A-Za-z0-9_-]+/g, "$1<hidden>");

// Integrity check before every segment: the hosts file of the test machine may not redirect a feed domain.
function diverted() {
  const found = [];
  try { const h = fs.readFileSync("C:/Windows/System32/drivers/etc/hosts", "utf8"); for (const l of h.split(/\r?\n/)) if (/^\s*[0-9.]+\s+.*(pinnfeed|pinnapi|pinnwire|pinnodds)/i.test(l)) found.push("hosts: " + l.trim()); } catch {}
  return found;
}

const segments = []; let observed = 0, attempts = 0;
fs.writeFileSync(LOG, "");
log(`target ${TOTAL} s in segments of ${SEG} s`);
while (observed < TOTAL - 5 && attempts < Math.ceil(TOTAL / SEG) + 3) {
  attempts++;
  const div = diverted();
  if (div.length) { log("STOPPED: feed domains are diverted on this PC: " + div.join(" | ")); break; }
  const want = Math.min(SEG, Math.max(Math.min(60, TOTAL), TOTAL - observed));
  log(`segment ${attempts}: starting, ${want} s`);
  const r = spawnSync(process.execPath, ["--max-old-space-size=6144", path.join(HERE, "measure.mjs"), "--ws", "--seconds", String(want)], { cwd: HERE, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: (want + 900) * 1000 });
  const out = redact((r.stdout || "") + (r.stderr || ""));
  const connected = out.split(/\r?\n/).filter((l) => l.startsWith("connected"));
  const dirLine = out.split(/\r?\n/).find((l) => /results[\\/]\d{4}-/.test(l) && !l.includes("{"));
  let summary = null; if (dirLine) { try { summary = JSON.parse(fs.readFileSync(path.join(dirLine.trim(), "summary.json"), "utf8")); } catch {} }
  if (!summary) { log(`segment ${attempts}: FAILED (exit ${r.status}, ${r.signal || ""}) ${out.split(/\r?\n/).filter(Boolean).slice(-3).join(" / ").slice(0, 300)}`); log(`waiting ${WAIT_AFTER_FAILURE_S} s before the next attempt`); sleep(WAIT_AFTER_FAILURE_S); continue; }
  const loop = connected.some((l) => /->\s*(127\.|::1)/.test(l));
  observed += summary.observedSeconds || 0;
  segments.push({ dir: dirLine.trim(), connected, viaLoopback: loop, observedSeconds: summary.observedSeconds, stoppedEarly: summary.stoppedEarly });
  fs.writeFileSync(OUT, JSON.stringify({ target: TOTAL, observed, segments }, null, 1));
  const f = summary.pairedChanges && summary.pairedChanges.firstByTieThreshold["0ms"];
  log(`segment ${attempts}: done, ${summary.observedSeconds} s${summary.stoppedEarly ? " (stopped early: " + summary.stoppedEarly + ")" : ""}, ${connected.join("; ")}, paired ${summary.pairedChanges && summary.pairedChanges.n}, pinnapi first ${f && f.pinnapiFirst}, PinnFeed first ${f && f.pinnfeedFirst}${loop ? " — WARNING: a socket went to a loopback address" : ""}`);
}
log(`FINISHED: observed ${observed} s in ${segments.length} segments (${attempts} attempts)`);
