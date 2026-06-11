"use strict";
// Offline unit tests (no network). Run: node --test
const { test } = require("node:test");
const assert = require("node:assert");
const { Client, AuthError, RateLimitError, PinnapiError, SPORTS } = require("..");

function jsonResponse(status, payload) {
  return {
    ok: status < 400,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

function sseResponse(lines) {
  const body = (async function* () {
    yield Buffer.from(lines.join("\n") + "\n");
  })();
  return { ok: true, status: 200, body, json: async () => { throw new Error("no json"); } };
}

function make(response) {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push({ url, init }); return response; };
  return { client: new Client("test-key", { fetch: fakeFetch }), calls };
}

test("markets builds url, params and auth header", async () => {
  const { client, calls } = make(jsonResponse(200, { events: [] }));
  const out = await client.markets({ sportId: SPORTS.soccer, eventType: "prematch" });
  assert.deepStrictEqual(out, { events: [] });
  const u = new URL(calls[0].url);
  assert.strictEqual(u.origin + u.pathname, "https://pinnapi.com/kit/v1/markets");
  assert.strictEqual(u.searchParams.get("sport_id"), "1");
  assert.strictEqual(u.searchParams.get("event_type"), "prematch");
  assert.strictEqual(calls[0].init.headers["x-portal-apikey"], "test-key");
});

test("drops joins arrays and skips undefined params", async () => {
  const { client, calls } = make(jsonResponse(200, { drops: [] }));
  await client.drops({ mode: "prematch", sportId: 2, minDropPct: 4.5,
                       markets: ["money_line", "totals"], periods: [0, 1], liveOnly: true });
  const u = new URL(calls[0].url);
  assert.strictEqual(u.searchParams.get("markets"), "money_line,totals");
  assert.strictEqual(u.searchParams.get("periods"), "0,1");
  assert.strictEqual(u.searchParams.get("live"), "1");
  assert.strictEqual(u.searchParams.get("max_age_sec"), null);
});

test("401 raises AuthError with status", async () => {
  const { client } = make(jsonResponse(401, { error: "missing_key" }));
  await assert.rejects(client.markets({ sportId: 1 }), (e) => {
    assert.ok(e instanceof AuthError);
    assert.strictEqual(e.status, 401);
    return true;
  });
});

test("429 raises RateLimitError with retryAfter seconds", async () => {
  const { client } = make(jsonResponse(429, { error: "rate_limited", retry_after_ms: 750 }));
  await assert.rejects(client.markets({ sportId: 1 }), (e) => {
    assert.ok(e instanceof RateLimitError);
    assert.strictEqual(e.retryAfter, 0.75);
    return true;
  });
});

test("5xx raises PinnapiError", async () => {
  const { client } = make(jsonResponse(503, { error: "prematch_disabled" }));
  await assert.rejects(client.drops({ mode: "prematch" }), (e) => {
    assert.ok(e instanceof PinnapiError);
    assert.strictEqual(e.status, 503);
    return true;
  });
});

test("constructor requires api key", () => {
  assert.throws(() => new Client(""), /apiKey is required/);
});

test("streamDrops yields flat drops from arrays and singles", async () => {
  const lines = [
    ": heartbeat",
    "data: " + JSON.stringify([{ market: "x", drop_pct: 6.1 }]),
    "",
    "data: " + JSON.stringify({ market: "y", drop_pct: 5.0 }),
    "",
    "data: not-json",
    "",
  ];
  const { client, calls } = make(sseResponse(lines));
  const got = [];
  for await (const d of client.streamDrops({ minDrop: 5, reconnect: false })) got.push(d.market);
  assert.deepStrictEqual(got, ["x", "y"]);
  const u = new URL(calls[0].url);
  assert.strictEqual(u.pathname, "/odds-drop");
  assert.strictEqual(u.searchParams.get("key"), "test-key");
  assert.strictEqual(u.searchParams.get("min_drop"), "5");
});

test("streamDrops prematch path + recheck param", async () => {
  const { client, calls } = make(sseResponse([]));
  // eslint-disable-next-line no-unused-vars
  for await (const _ of client.streamDrops({ mode: "prematch", minDrop: 3, recheck: 10, reconnect: false })) {}
  const u = new URL(calls[0].url);
  assert.strictEqual(u.pathname, "/odds-drop-prematch");
  assert.strictEqual(u.searchParams.get("recheck"), "10");
});

test("stream error frame raises AuthError", async () => {
  const lines = ["data: " + JSON.stringify({ type: "error", message: "plan lacks SSE" }), ""];
  const { client } = make(sseResponse(lines));
  await assert.rejects(
    (async () => { for await (const _ of client.streamDrops({ reconnect: false })) {} })(),
    (e) => e instanceof AuthError
  );
});
