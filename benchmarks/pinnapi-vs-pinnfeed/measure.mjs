// Private like-for-like timing test: PinnFeed vs PinnAPI, REST polling on one clock.
// Usage: node benchmarks/pinnacle-feeds/measure.mjs --sport 3 --interval 4000 --ticks 66
//        node benchmarks/pinnacle-feeds/measure.mjs --ws --seconds 240   (WebSocket against WebSocket)
//        node benchmarks/pinnacle-feeds/measure.mjs --ws --three --seconds 1200   (adds PinnWire; then run three-way.mjs on the result folder)
//        node benchmarks/pinnacle-feeds/measure.mjs --ws --four --seconds 1200   (adds PinnWire and PinnOdds; three-way.mjs handles all four)
//        node benchmarks/pinnacle-feeds/measure.mjs --ws --feeds pinnapi,pinnodds --seconds 300   (only the named feeds)
//        node benchmarks/pinnacle-feeds/measure.mjs --selftest      (no network)
// The defaults stay inside PinnAPI's free allowance (20/min, 100/h, 150/day) because
// the API does not say which plan a key is on.
import fs from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { analyse, pair, pct, share } from './ws-analysis.mjs';

import dns from "node:dns";
// Resolve through the DNS servers, not the hosts file, so both feeds are reached at their public addresses.
const directLookup = (host, opts, cb) => { const fn = typeof opts === "function" ? opts : cb, o = typeof opts === "object" && opts ? opts : {}; dns.resolve4(host, (e, a) => e ? fn(e) : o.all ? fn(null, a.map((address) => ({ address, family: 4 }))) : fn(null, a[0], 4)); };


const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : Number(process.argv[i + 1]); };

// ---------- normalise both formats to Map<selection, price> ----------
const sel = (ev, period, type, line, side, outcome) => [ev, period, type, line ?? '', side ?? '', outcome].join('|');
const put = (m, k, v) => { if (typeof v === 'number') m.set(k, { price: v.toFixed(3) }); };

function readPinnFeed(body) {
  const m = new Map();
  for (const e of body.events) for (const k of e.markets) for (const o of k.outcomes) {
    const key = sel(e.id, k.period, k.type, k.line, k.type === 'team_total' ? k.side : '', o.name);
    put(m, key, o.decimal);
    if (m.has(key)) m.get(key).stamp = k.updatedAt;
  }
  return m;
}
function readPinnApi(body) {
  const m = new Map();
  for (const e of body.events) for (const p of Object.values(e.periods ?? {})) {
    if (p.status && p.status !== 'open') continue;
    const id = e.event_id, n = p.number;
    for (const o of ['home', 'draw', 'away']) put(m, sel(id, n, 'moneyline', '', '', o), p.money_line?.[o]);
    for (const s of Object.values(p.spreads ?? {})) for (const o of ['home', 'away']) put(m, sel(id, n, 'spread', s.hdp, '', o), s[o]);
    for (const t of Object.values(p.totals ?? {})) for (const o of ['over', 'under']) put(m, sel(id, n, 'total', t.points, '', o), t[o]);
    for (const side of ['home', 'away']) for (const t of Object.values(p.team_totals?.[side] ?? {}))
      for (const o of ['over', 'under']) put(m, sel(id, n, 'team_total', t.points, side, o), t[o]);
  }
  return m;
}

// Positive difference = PinnFeed saw it later, so PinnAPI was first.
function compare(pfChanges, paChanges) {
  const pairs = pair(pfChanges, paChanges);
  const d = pairs.map(([f, a]) => f.t - a.t), ticks = pairs.map(([f, a]) => f.tick - a.tick), n = pairs.length;
  const cnt = f => ticks.filter(f).length;
  return {
    changesSeen: { pinnfeed: pfChanges.length, pinnapi: paChanges.length },
    changesPaired: n,
    onlyOneSide: { pinnfeed: pfChanges.length - n, pinnapi: paChanges.length - n },
    // Selections of one event move together; this is closer to the number of independent moves.
    distinctEventMoves: new Set(pairs.map(([f, a]) => f.key.split('|')[0] + '@' + Math.min(f.tick, a.tick))).size,
    sameTickTies: cnt(x => x === 0), pinnfeedFirst: cnt(x => x < 0), pinnapiFirst: cnt(x => x > 0),
    shares: { tie: share(cnt(x => x === 0), n), pinnfeedFirst: share(cnt(x => x < 0), n), pinnapiFirst: share(cnt(x => x > 0), n) },
    twoOrMoreTicksApart: { pinnfeedFirst: cnt(x => x <= -2), pinnapiFirst: cnt(x => x >= 2) },
    differenceMs_pinnfeedMinusPinnapi: { median: pct(d, .5), p10: pct(d, .1), p90: pct(d, .9), mean: n ? Math.round(d.reduce((x, y) => x + y, 0) / n) : null },
  };
}

if (process.argv.includes('--selftest')) {
  const c = (key, price, tick, t = tick * 4000) => ({ key, price, tick, t });
  const r = compare(
    [c('1|a', '2.000', 1, 4100), c('1|a', '2.100', 3), c('1|b', '1.500', 5), c('2|x', '3.000', 1), c('1|a', '2.000', 9)],
    [c('1|a', '2.000', 1, 4000), c('1|a', '2.100', 2), c('1|b', '1.500', 7), c('2|x', '3.000', 40)]);
  const ok = r.changesPaired === 3 && r.sameTickTies === 1 && r.pinnapiFirst === 1 && r.pinnfeedFirst === 1
    && r.twoOrMoreTicksApart.pinnfeedFirst === 1 && r.onlyOneSide.pinnfeed === 2 && r.onlyOneSide.pinnapi === 1;
  console.log(ok ? 'selftest ok' : 'selftest FAILED', JSON.stringify(r)); process.exit(ok ? 0 : 1);
}

const env = Object.fromEntries(fs.readFileSync(path.join(HERE, '../../.env'), 'utf8').split(/\r?\n/)
  .filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));

// ---------- WebSocket mode ----------
async function runWs(seconds) {
  if (seconds > 30 * 60) throw new Error('Longer than the 30 minute limit');
  const { default: WebSocket } = await import('ws'); // Node 20 has no stable WebSocket client
  const sports = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]; // same ids on both services
  const now = () => performance.timeOrigin + performance.now(); // wall clock, sub-millisecond

  // PC clock against PinnAPI's server clock. /speed is public: no key is sent.
  const clock = { pinnapi: [], pinnfeed: [], pinnwire: [], pinnodds: [] };
  for (let i = 0; i < 6; i++) { const a = now(), j = await (await fetch('https://pinnapi.com/speed')).json(), b = now(); if (i) clock.pinnapi.push(j.server_time - (a + b) / 2); }

  const messages = [], events = [], rtt = { pinnfeed: [], pinnapi: [], pinnwire: [], pinnodds: [] }, pings = [], connectMs = {}, sockets = {}, ready = {}, snapshots = new Set(), wireSnapshots = new Set(), oddsSnapshots = new Set();
  const four = process.argv.includes('--four');
  const fi = process.argv.indexOf('--feeds'), feeds = fi < 0 ? null : process.argv[fi + 1].split(','); // e.g. --feeds pinnapi,pinnodds opens only those
  const use = (n, byDefault) => feeds ? feeds.includes(n) : byDefault;
  let closing = false, fail;
  const failed = new Promise((_, reject) => { fail = reject; });
  const connect = (service, url, headers, subscribe, isReady) => new Promise(resolve => {
    const began = performance.now(), ws = sockets[service] = new WebSocket(url, { headers, perMessageDeflate: true, maxPayload: 0, lookup: directLookup });
    ready[service] = false;
    ws.on('open', () => { connectMs[service] = Math.round(performance.now() - began); console.log('connected', service, '->', ws._socket.remoteAddress); ws.send(JSON.stringify(subscribe)); });
    ws.on('message', buf => {
      const t = performance.now(), wall = performance.timeOrigin + t, text = buf.toString(); // stamped before anything is read
      if (text.startsWith('{"type":"ping"')) ws.send('{"type":"pong"}');
      if (text.startsWith('{"type":"pong"')) { const sent = ws.clockPing; if (sent) clock[service].push(JSON.parse(text).ts - (sent + wall) / 2); return; }
      messages.push({ service, t, wall, text }); // parsed after the window, so parsing cannot delay the other side
      if (!ready[service] && isReady(text)) { ready[service] = true; resolve(); }
    });
    ws.on('pong', data => { const sent = Number(data.toString()), ms = performance.now() - sent; rtt[service].push(ms); pings.push({ kind: 'ping', service, sentT: sent, ms }); });
    ws.on('unexpected-response', (_q, r) => { fail(new Error(service + ' refused the connection: HTTP ' + r.statusCode)); });
    ws.on('error', e => events.push({ service, event: 'error', code: e.code ?? e.name }));
    ws.on('close', code => { events.push({ service, event: 'close', code, expected: closing, t: performance.now() }); if (!closing) fail(new Error(service + ' closed the connection: ' + code)); });
  });

  let from, to, bytes0, stopped = null, timer;
  const loop = monitorEventLoopDelay(); loop.enable(); // shows whether this process itself was ever too busy to read
  try {
    await Promise.race([failed, new Promise((_, r) => setTimeout(() => r(new Error('no initial state within 60 s')), 60_000).unref()), Promise.all([
      ...(use('pinnfeed', true) ? [connect('pinnfeed', 'wss://pinnfeed.io/v1/stream', { 'x-api-key': env.PINNFEED_KEY }, { type: 'subscribe', sports, live: true, specials: false },
        t => t.startsWith('{"type":"snapshot"') && JSON.parse(t).final)] : []),
      ...(use('pinnapi', true) ? [connect('pinnapi', 'wss://pinnapi.com/ws/feed', { 'x-api-key': env.PINNAPI_KEY }, { type: 'subscribe', streams: ['live'], sport_ids: sports, status: true },
        t => { if (t.startsWith('{"type":"snapshot"')) snapshots.add(JSON.parse(t).sport_id); return snapshots.size === sports.length; })] : []),
      ...(use('pinnwire', process.argv.includes('--three') || four) ? [connect('pinnwire', 'wss://pinnwire.com/ws/feed', { 'x-api-key': env.PINNWIRE_KEY }, { type: 'subscribe', streams: ['live'], sport_ids: sports },
        t => { if (t.startsWith('{"type":"snapshot"')) wireSnapshots.add(JSON.parse(t).sport_id); return wireSnapshots.size === sports.length; })] : []),
      // PinnOdds documents the key as a query parameter and asks for an explicit User-Agent. Its snapshots can come in chunks; the last one has final: true.
      ...(use('pinnodds', four) ? [connect('pinnodds', 'wss://pinnodds.com/ws/feed?key=' + env.PINNODDS_KEY, { 'user-agent': 'pinnacle-feeds-benchmark' }, { type: 'subscribe', streams: ['live'], sport_ids: sports },
        t => { if (t.startsWith('{"type":"snapshot"')) { const m = JSON.parse(t); if (m.final !== false) oddsSnapshots.add(m.sport_id); } return oddsSnapshots.size === sports.length; })] : []),
    ])]);
    from = performance.now(); bytes0 = Object.fromEntries(Object.entries(sockets).map(([n, w]) => [n, w._socket.bytesRead]));
    timer = setInterval(() => { for (const w of Object.values(sockets)) { w.ping(String(performance.now())); } if (sockets.pinnfeed) { sockets.pinnfeed.clockPing = now(); sockets.pinnfeed.send('{"type":"ping"}'); } }, 10_000);
    await Promise.race([failed, new Promise(r => setTimeout(r, seconds * 1000))]);
  } catch (e) { stopped = e.message; }
  to = performance.now(); clearInterval(timer); loop.disable();
  const wire = Object.fromEntries(Object.entries(sockets).map(([n, w]) => [n, (w._socket?.bytesRead ?? 0) - (bytes0?.[n] ?? 0)]));
  closing = true;
  await Promise.all(Object.values(sockets).map(w => new Promise(r => { if (w.readyState === 3) return r(); w.once('close', r); w.close(1000); setTimeout(() => { w.terminate(); r(); }, 5000).unref(); })));
  if (from === undefined) { console.log('Not measured:', stopped); process.exit(1); }

  const offsets = { pinnfeed: pct(clock.pinnfeed, .5), pinnapi: pct(clock.pinnapi, .5) };
  const startedAt = new Date(performance.timeOrigin + from), { log, summary } = analyse(messages, from, to, offsets.pinnfeed);
  const outDir = path.join(HERE, 'results', startedAt.toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'raw.jsonl'), [...log, ...pings].map(l => JSON.stringify(l)).join('\n') + '\n');
  const full = {
    startedAt: startedAt.toISOString(), endedAt: new Date(performance.timeOrigin + to).toISOString(), observedSeconds: Math.round((to - from) / 1000), stoppedEarly: stopped,
    transport: 'WebSocket on both sides', scope: 'live events, sport ids ' + sports.join(','), ...summary,
    connection: { connectMs, thisProcessLongestPauseMs: Math.round(loop.max / 1e6), wireBytes: wire, pingRoundTripMs: Object.fromEntries(Object.entries(rtt).map(([n, v]) => [n, { n: v.length, median: pct(v, .5), max: pct(v, 1) }])), events },
    serverClockMinusThisPcMs: offsets,
    notes: ['Difference = PinnFeed minus PinnAPI: negative means PinnFeed first, positive means PinnAPI first.',
      'Matched by Pinnacle event id and market key only. Live copies of one match with different event ids are not matched.',
      'Ages use this PC\'s clock; the corrected figures add the server clock offset measured against PinnFeed.'],
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(full, null, 2));
  console.log(outDir); console.log(JSON.stringify(full, null, 2));
  process.exit(0);
}
if (process.argv.includes('--ws')) await runWs(arg('seconds', 240));

// ---------- REST run ----------
const SPORT = arg('sport', 3), INTERVAL = arg('interval', 4000), TICKS = arg('ticks', 66);
if (INTERVAL * TICKS > 15 * 60_000) throw new Error('Longer than the 15 minute limit');
const services = {
  pinnfeed: { url: `https://pinnfeed.io/v1/odds?sport=${SPORT}&live=true&limit=1000`, headers: { 'x-api-key': env.PINNFEED_KEY }, read: readPinnFeed },
  pinnapi: { url: `https://pinnapi.com/kit/v1/markets?sport_id=${SPORT}&event_type=live`, headers: { 'x-portal-apikey': env.PINNAPI_KEY }, read: readPinnApi },
};
for (const s of Object.values(services)) Object.assign(s, { last: new Map(), changes: [], ttfb: [], total: [], ages: [], events: new Set(), selections: new Set(), ok: 0, errors: {}, badInARow: 0 });

const startedAt = new Date();
const outDir = path.join(HERE, 'results', startedAt.toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(outDir, { recursive: true });
const log = fs.createWriteStream(path.join(outDir, 'raw.jsonl'));
const write = o => log.write(JSON.stringify(o) + '\n');
let stop = null;

async function poll(name, tick, position) {
  const s = services[name], start = performance.now(), wall = new Date().toISOString();
  try {
    const r = await fetch(s.url, { headers: s.headers, redirect: 'error', signal: AbortSignal.timeout(INTERVAL) });
    const ttfb = performance.now() - start;
    const text = await r.text(), done = performance.now(), doneWall = Date.now();
    write({ kind: 'request', service: name, tick, position, wall, start, ttfbMs: +ttfb.toFixed(1), totalMs: +(done - start).toFixed(1), status: r.status, bytes: text.length });
    if (r.status !== 200) {
      s.errors[r.status] = (s.errors[r.status] ?? 0) + 1;
      if ([401, 403, 429].includes(r.status)) {
        s.pauseUntil = done + Math.max(Number(r.headers.get('retry-after') ?? 0) * 1000, INTERVAL * 2);
        if (++s.badInARow >= 3) stop = `${name}: three refusals in a row (HTTP ${r.status})`;
      }
      return;
    }
    s.badInARow = 0; s.ok++; s.ttfb.push(ttfb); s.total.push(done - start);
    const body = JSON.parse(text);
    if (body.asOf) write({ kind: 'clock', service: name, tick, asOf: body.asOf, receivedWall: new Date(doneWall).toISOString() });
    for (const [key, { price, stamp }] of s.read(body)) {
      s.events.add(key.split('|')[0]); s.selections.add(key);
      const prev = s.last.get(key);
      if (prev === price) continue;
      s.last.set(key, price);
      const ageMs = stamp ? doneWall - Date.parse(stamp) : undefined;
      write({ kind: prev === undefined ? 'first' : 'change', service: name, tick, t: done, wall: new Date(doneWall).toISOString(), key, prev, price, vendorStamp: stamp, ageMs });
      if (prev !== undefined) { s.changes.push({ key, price, t: done, tick }); if (ageMs !== undefined) s.ages.push(ageMs); }
    }
  } catch (e) {
    s.errors[e.name] = (s.errors[e.name] ?? 0) + 1;
    write({ kind: 'error', service: name, tick, wall, error: e.name });
  }
}

const t0 = performance.now(), running = [];
let ticksRun = 0;
for (let tick = 0; tick < TICKS && !stop; tick++) {
  await new Promise(r => setTimeout(r, Math.max(0, t0 + tick * INTERVAL - performance.now())));
  const order = Math.random() < .5 ? ['pinnfeed', 'pinnapi'] : ['pinnapi', 'pinnfeed'];
  order.forEach((n, i) => { if (!(services[n].pauseUntil > performance.now())) running.push(poll(n, tick, i)); });
  ticksRun++;
}
await Promise.all(running);
const { pinnfeed: F, pinnapi: A } = services;
const both = (x, y) => [...x].filter(k => y.has(k)).length;
const shared = c => F.selections.has(c.key) && A.selections.has(c.key);
const lat = s => ({ requestsOk: s.ok, errors: s.errors, ttfbMedianMs: pct(s.ttfb, .5), ttfbP90Ms: pct(s.ttfb, .9), completeMedianMs: pct(s.total, .5) });
const summary = {
  startedAt: startedAt.toISOString(), endedAt: new Date().toISOString(), observedSeconds: Math.round((performance.now() - t0) / 1000), stoppedEarly: stop,
  transport: 'REST polling on both sides, full live board each time', intervalMs: INTERVAL, ticks: ticksRun, sportId: SPORT,
  events: { pinnfeed: F.events.size, pinnapi: A.events.size, matched: both(F.events, A.events) },
  selections: { pinnfeed: F.selections.size, pinnapi: A.selections.size, matched: both(F.selections, A.selections) },
  // Only selections both services listed at some point in the run.
  comparison: compare(F.changes.filter(shared), A.changes.filter(shared)),
  allChangesIncludingUnsharedSelections: { pinnfeed: F.changes.length, pinnapi: A.changes.length },
  latency: { pinnfeed: lat(F), pinnapi: lat(A) },
  ageOnArrivalMs: { pinnfeed: { median: pct(F.ages, .5), n: F.ages.length }, pinnapi: null,
    note: "PinnFeed's updatedAt against this machine's clock, so it includes any clock offset and the wait for the next poll. It also moves when only the stake limit changes. PinnAPI documents that it carries no per-price time stamp." },
  notes: [
    `Differences smaller than the ${INTERVAL} ms polling interval are not meaningful. Changes first seen in the same polling round count as ties.`,
    'A one-round gap shows only which service had the price at that moment, not by how much it led.',
    'Prices that came and went between two polls are missed on both sides.',
    'Difference = PinnFeed minus PinnAPI: negative means PinnFeed first, positive means PinnAPI first.',
  ],
};
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
await new Promise(r => log.end(r));
console.log(outDir); console.log(JSON.stringify(summary, null, 2));
process.exit(0);
