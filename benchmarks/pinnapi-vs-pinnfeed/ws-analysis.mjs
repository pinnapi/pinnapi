// Pure functions for the WebSocket mode: read recorded messages, pair changes, summarise.
export const PAIR_WINDOW_MS = 60_000;
export const MOVE_GROUP_MS = 250;
export const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((x, y) => x - y), i = (s.length - 1) * p, l = Math.floor(i); return Math.round(s[l] + (s[Math.ceil(i)] - s[l]) * (i - l)); };
export const share = (n, d) => d ? +(n / d).toFixed(3) : null;

// Same selection + same new price, nearest in time, each arrival used once.
export function pair(a, b) {
  const byKey = new Map();
  for (const c of b) { const k = c.key + '=' + c.price; (byKey.get(k) ?? byKey.set(k, []).get(k)).push(c); }
  const cand = [];
  for (const x of a) for (const y of byKey.get(x.key + '=' + x.price) ?? [])
    if (Math.abs(x.t - y.t) <= PAIR_WINDOW_MS) cand.push([x, y]);
  cand.sort((p, q) => Math.abs(p[0].t - p[1].t) - Math.abs(q[0].t - q[1].t));
  const used = new Set(), out = [];
  for (const [x, y] of cand) if (!used.has(x) && !used.has(y)) { used.add(x); used.add(y); out.push([x, y]); }
  return out;
}

// A move: paired changes of one event whose earlier arrivals fall within 250 ms of the first one.
// pairs: [{ event, d (difference), first (earlier arrival) }]
export function groupMoves(pairs) {
  const moves = [], open = new Map();
  for (const p of [...pairs].sort((x, y) => x.first - y.first)) {
    let g = open.get(p.event);
    if (!g || p.first - g.start > MOVE_GROUP_MS) moves.push(g = { event: p.event, start: p.first, d: [] }), open.set(p.event, g);
    g.d.push(p.d);
  }
  for (const g of moves) g.median = pct(g.d, .5);
  return moves;
}

// d: differences in ms, positive = PinnAPI first
export const stats = d => ({
  n: d.length,
  firstByTieThreshold: Object.fromEntries([0, 10, 50, 100].map(th => [th + 'ms', {
    pinnfeedFirst: d.filter(x => x < -th).length, pinnapiFirst: d.filter(x => x > th).length, tie: d.filter(x => Math.abs(x) <= th).length,
    pinnfeedShare: share(d.filter(x => x < -th).length, d.length), pinnapiShare: share(d.filter(x => x > th).length, d.length) }])),
  differenceMs: { p10: pct(d, .1), p25: pct(d, .25), median: pct(d, .5), p75: pct(d, .75), p90: pct(d, .9), mean: d.length ? Math.round(d.reduce((x, y) => x + y, 0) / d.length) : null },
});

export function histogramOf(d) {
  const edges = [-Infinity, -5000, -2000, -1000, -500, -250, -100, -50, -10, 0, 10, 50, 100, 250, 500, 1000, 2000, 5000, Infinity];
  const histogram = {};
  for (let i = 1; i < edges.length; i++) histogram[`${edges[i - 1]}..${edges[i]}`] = d.filter(x => x >= edges[i - 1] && x < edges[i]).length;
  return histogram;
}

// Both services keep Pinnacle's own market key: s;{period};{m|s|ou|tt};{line};{side}
const selection = (event, key, outcome) => { const [, period, type, line, side] = key.split(';'); return [event, period, type, line === undefined ? '' : String(Number(line)), side ?? '', outcome].join('|'); };

function* prices(service, m) {
  if (service !== 'pinnfeed') { // PinnAPI and PinnWire send the same layout
    const sport = m.sport_id;
    for (const e of m.type === 'snapshot' ? m.events : m.type === 'live' && m.op !== 'del' ? [m.rec] : [])
      for (const k of e.markets ?? []) if (!k.status || k.status === 'open') for (const p of k.prices)
        yield { key: selection(e.id, k.key, p.designation), price: p.price, sport, version: k.version };
  } else {
    const markets = m.type === 'snapshot' ? m.markets : m.type === 'delta' ? m.changes.filter(c => c.kind === 'market' && c.op === 'upsert').map(c => c.market) : [];
    for (const k of markets) for (const o of k.outcomes) yield { key: selection(k.eventId, k.key, o.name), price: o.american, updatedAt: k.updatedAt };
  }
}

// messages: [{ service, t (performance.now), wall (ms), text }]; [from, to] is the measurement window.
export function analyse(messages, from, to, clockOffsetMs = null) {
  const side = () => ({ last: new Map(), changes: [], messages: 0, bytes: 0, types: {}, sendAge: [], priceAge: [], arrivals: [], repeats: 0, rows: 0 });
  const S = { pinnfeed: side(), pinnapi: side() }, sportOf = new Map(), log = [];
  for (const { service, t, wall, text } of messages) {
    if (t > to) continue;
    const s = S[service] ??= side(), m = JSON.parse(text), inWindow = t >= from, ids = new Set();
    let changed = 0, rows = 0;
    for (const { key, price, sport, version, updatedAt } of prices(service, m)) {
      const event = key.split('|')[0]; ids.add(event); if (sport) sportOf.set(event, sport);
      const prev = s.last.get(key); rows++;
      if (prev === price) continue;
      s.last.set(key, price);
      if (!inWindow || prev === undefined || m.type === 'snapshot') continue;
      changed++;
      s.changes.push({ key, price, t });
      if (updatedAt) s.priceAge.push(wall - Date.parse(updatedAt));
      log.push({ kind: 'change', service, t, wall, key, prev, price, msgTs: m.ts, version, updatedAt });
    }
    if (!inWindow) continue;
    s.messages++; s.bytes += text.length; const k = m.type + (m.op ? ':' + m.op : ''); s.types[k] = (s.types[k] ?? 0) + 1;
    if (m.type === 'live' || m.type === 'delta') { if (m.ts) s.sendAge.push(wall - m.ts); s.arrivals.push(t); s.rows += rows; if (!changed) s.repeats++; }
    log.push({ kind: 'message', service, t, wall, type: k, ts: m.ts, bytes: text.length, events: [...ids], rows, changed });
  }
  const { pinnfeed: F, pinnapi: A } = S;
  const events = s => new Set([...s.last.keys()].map(k => k.split('|')[0]));
  const both = (x, y) => [...x].filter(k => y.has(k)).length;
  const evF = events(F), evA = events(A);
  const f = F.changes.filter(c => A.last.has(c.key)), a = A.changes.filter(c => F.last.has(c.key));
  const pairs = pair(f, a).map(([x, y]) => ({ event: x.key.split('|')[0], d: x.t - y.t, first: Math.min(x.t, y.t) }));

  const moves = groupMoves(pairs);
  const histogram = histogramOf(pairs.map(p => p.d));
  const sports = [...new Set(pairs.map(p => sportOf.get(p.event)))];
  const arrival = s => { const g = s.arrivals.slice(1).map((t, i) => t - s.arrivals[i]); return { dataMessages: s.arrivals.length, messagesWithNoPriceChange: s.repeats, medianPricesPerMessage: s.arrivals.length ? Math.round(s.rows / s.arrivals.length) : null, within5msOfPrevious: share(g.filter(x => x < 5).length, g.length), longestGapMs: g.length ? Math.round(Math.max(...g)) : null }; };
  const age = (d, n = d.length) => ({ n, median: pct(d, .5), medianClockCorrected: clockOffsetMs === null || !n ? null : pct(d, .5) + clockOffsetMs });
  return { log, summary: {
    events: { pinnfeed: evF.size, pinnapi: evA.size, matched: both(evF, evA) },
    selections: { pinnfeed: F.last.size, pinnapi: A.last.size, matched: both(new Set(F.last.keys()), new Set(A.last.keys())) },
    changes: { allSeen: { pinnfeed: F.changes.length, pinnapi: A.changes.length }, onMatchedSelections: { pinnfeed: f.length, pinnapi: a.length }, paired: pairs.length, onlyOneSide: { pinnfeed: f.length - pairs.length, pinnapi: a.length - pairs.length } },
    pairedChanges: stats(pairs.map(p => p.d)), histogramMs: histogram,
    distinctMoves: stats(moves.map(g => g.median)),
    eventSports: Object.fromEntries(sportOf), // local only: publish.mjs uses it to count unpaired changes per sport
    bySport: Object.fromEntries(sports.map(id => [id, { events: new Set(pairs.filter(p => sportOf.get(p.event) === id).map(p => p.event)).size, changes: stats(pairs.filter(p => sportOf.get(p.event) === id).map(p => p.d)), moves: stats(moves.filter(g => sportOf.get(g.event) === id).map(g => g.median)) }])),
    traffic: Object.fromEntries(Object.entries(S).map(([n, s]) => [n, { messages: s.messages, textBytes: s.bytes, types: s.types, ...arrival(s) }])),
    ageOnArrivalMs: { messageSendStamp: { pinnfeed: age(F.sendAge), pinnapi: age(A.sendAge) }, pinnfeedPriceStamp: age(F.priceAge) },
  } };
}
