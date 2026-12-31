# pinnapi: Pinnacle odds API clients for Python, Node.js, Go and Rust

[![PyPI](https://img.shields.io/pypi/v/pinnapi?label=pip%20install%20pinnapi)](https://pypi.org/project/pinnapi/)
[![npm](https://img.shields.io/npm/v/pinnapi?label=npm%20install%20pinnapi)](https://www.npmjs.com/package/pinnapi)
[![CI](https://github.com/pinnapi/pinnapi/actions/workflows/ci.yml/badge.svg)](https://github.com/pinnapi/pinnapi/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**TL;DR:** Pinnacle closed its own public API on 23 July 2025. [pinnapi](https://pinnapi.com) is an independent API for Pinnacle's live and prematch odds across 14 sports, plus closing odds for closing line value (CLV), with official Python, Node.js, Go and Rust clients: `pip install pinnapi` or `npm install pinnapi`.

- **Free key** at [pinnapi.com](https://pinnapi.com/): 20 requests a minute and 150 a day, live and prematch in real time with no added delay, no card, never expires. No Pinnacle account is needed.
- **Paid plans from $99 a month** add drop alerts over Server-Sent Events and a raw WebSocket feed of every Pinnacle odds frame.
- **Closing odds for CLV:** the opening and closing price of every started game, with the no-vig closing price, since 9 October 2026. Included in every paid plan; a free key can look up one game per request. Details: [Pinnacle closing odds API](https://pinnapi.com/pinnacle-closing-odds-api).
- **Speed, measured:** live prices are in the API a median of about 50 ms after they reach our servers. Current figures, no key needed: https://pinnapi.com/speed
- Not affiliated with Pinnacle.

> **Does Pinnacle still have a public API?** No. Pinnacle closed its public API on **July 23, 2025** — only bespoke commercial/academic access remains. [pinnapi](https://pinnapi.com) is an independent **drop-in alternative to the Pinnacle API**: the same familiar response shape, served from its own real-time feed. Swap the base URL and API key in existing Pinnacle-style client code; no Pinnacle account needed.

**Get a free key in seconds** at [pinnapi.com](https://pinnapi.com/) — no card needed; the key is your login.

---

## Install

```bash
pip install pinnapi        # Python 3.8+  (requests only)
npm install pinnapi        # Node 18+     (zero dependencies, TypeScript types included)
go get github.com/pinnapi/pinnapi/go                         # Go 1.21+   (standard library only)
cargo add pinnapi --git https://github.com/pinnapi/pinnapi   # Rust       (blocking client)
```

## Quickstart — Python

```python
from pinnapi import Client, SPORTS

api = Client("YOUR_KEY")

# Live soccer markets — moneyline, spreads, totals, team totals, every period
events = api.markets(sport_id=SPORTS["soccer"])

# Prematch fixtures
fixtures = api.prematch_fixtures(sport_id=SPORTS["tennis"])

# Real-time odds-drop alerts (SSE) — fires as a price falls past your threshold
for drop in api.stream_drops(min_drop=5):
    print(f'{drop["sport"]} · {drop["home"]} v {drop["away"]} · {drop["sect"]} {drop["outcome"]} '
          f'{drop["from_price"]} → {drop["to_price"]} (fair {drop["nvp"]})')
```

## Quickstart — JavaScript / TypeScript

```js
import { Client, SPORTS } from "pinnapi";

const api = new Client("YOUR_KEY");

const events = await api.markets({ sportId: SPORTS.soccer });

for await (const drop of api.streamDrops({ minDrop: 5 })) {
  console.log(`${drop.sport} · ${drop.home} v ${drop.away} · ${drop.sect} ${drop.outcome}`,
              drop.from_price, "→", drop.to_price, `(fair ${drop.nvp})`);
}
```

More runnable code in [`examples/`](examples/).

## Quickstart — Go

```go
import pinnapi "github.com/pinnapi/pinnapi/go"

api := pinnapi.New("YOUR_KEY")
ctx := context.Background()

// Live soccer markets (json.RawMessage: unmarshal into your own types)
events, err := api.Markets(ctx, pinnapi.MarketsParams{SportID: pinnapi.Soccer})

// Every odds drop of 5% or more, pushed as it happens (needs a plan with SSE)
err = api.StreamDrops(ctx, pinnapi.StreamParams{MinDrop: 5}, func(d pinnapi.Drop) error {
	fmt.Println(d.Home, "v", d.Away, d.FromPrice, "->", d.ToPrice)
	return nil
})
```

More in [go/](go).

## Quickstart — Rust

```rust
use pinnapi::{sports, Client, StreamParams};

let api = Client::new("YOUR_KEY");

// Live soccer markets (serde_json::Value)
let events = api.markets(sports::SOCCER, "live", None)?;

// Every odds drop of 5% or more, pushed as it happens (needs a plan with SSE)
api.stream_drops(&StreamParams { min_drop: Some(5.0), ..Default::default() }, |d| {
    println!("{:?} v {:?}: {:?} -> {:?}", d.home, d.away, d.from_price, d.to_price);
    true
})?;
```

More in [rust/](rust).

## Benchmark: pinnapi and PinnFeed side by side

We timed our WebSocket feed against PinnFeed's for two hours of live games on 30 December 2026. Both feeds delivered 613,276 identical price changes, and pinnapi delivered 87.0% of them first.

We ran this test ourselves, on one evening, from one machine in Europe, and PinnFeed's connection was often slow to answer during it. In the two 15-minute segments where its typical ping was as quick as ours, pinnapi was first on 87.3%. Other places and times can give other numbers. A 15-minute run on a GitHub machine in the US on 31 December had pinnapi first on 80.6% of 69,056 shared price changes.

The method, the scripts, every run and its result are in [benchmarks/pinnapi-vs-pinnfeed](benchmarks/pinnapi-vs-pinnfeed).

## Why Pinnacle odds?

Pinnacle is the market's reference price — a low-margin, high-limit book that moves its line instead of banning winners. That makes its odds the closest thing to a consensus "true" probability, which is why **closing-line value (CLV)** is measured against it. When Pinnacle's line breaks, the soft books take seconds to follow; everything in between is the window for **arbitrage**, **+EV betting**, and **steam chasing**. This feed is push, not poll — you hear about the move when it happens, not on your next request.

## What's in the box

| Surface | Endpoint | Use it for |
|---|---|---|
| REST markets | `GET /kit/v1/markets` | Live or prematch snapshots for a sport |
| REST event | `GET /kit/v1/details` | One live event, full structure |
| REST prematch | `GET /kit/v1/prematch/{fixtures,markets,lines}` | Pre-game boards |
| Closing odds | `GET /kit/v1/closing`, `/closing/clv` | Opening and closing price of started games, with the no-vig closing price, for CLV. Since 9 October 2026 |
| Drops buffer | `GET /api/drops` | "What just dropped" without an open connection |
| **SSE streams** | `/odds-drop`, `/odds-drop-prematch` | Real-time drop alerts (the point of the product) |
| WebSocket | `/ws/feed` (add-on) | Every raw Pinnacle frame, byte-identical |

Sports: soccer, tennis, basketball, hockey, football, baseball, rugby, MMA, boxing, volleyball/handball, esports, golf, cricket. No-vig fair prices included.

Stream alerts carry `from_price`, `to_price`, `sect`, `outcome` and `nvp`. The `/api/drops` list uses `from`, `to`, `market` and `drop_pct`.

## Guides

- [Pinnacle Odds API: what it covers and how to call it](https://pinnapi.com/pinnacle-odds-api)
- [Pinnacle WebSocket API: the raw live feed](https://pinnapi.com/pinnacle-websocket-api)
- [Pinnacle closing odds API: closing lines and the no-vig closing price](https://pinnapi.com/pinnacle-closing-odds-api)
- [How to get Pinnacle odds](https://pinnapi.com/how-to-get-pinnacle-odds)
- [Pinnacle API in Python: quick start](https://pinnapi.com/pinnacle-api-python)
- [How to get an API key](https://pinnapi.com/pinnacle-api-key)
- [Odds drops explained](https://pinnapi.com/pinnacle-odds-dropper)
- [Sports, leagues and markets covered](https://pinnapi.com/pinnacle-api-sports-coverage)
- [Pinnacle API alternatives compared](https://pinnapi.com/pinnacle-api-alternatives)
- [Service status](https://pinnapi.com/system-status)

### Tutorials and explainers

- [Pinnacle Odds API tutorial: from zero to your first live board](https://pinnapi.com/blog/pinnacle-odds-api-tutorial-first-live-response)
- [Streaming Pinnacle odds over WebSocket: when you need it instead of SSE](https://pinnapi.com/blog/pinnacle-odds-websocket-guide)
- [Instant alerts when Pinnacle odds drop below your threshold](https://pinnapi.com/blog/pinnacle-odds-drop-alerts)
- [Building a Pinnacle arbitrage bot in Python: from stream to signal](https://pinnapi.com/blog/build-pinnacle-arbitrage-bot-python)
- [Calculating no-vig fair odds from Pinnacle lines](https://pinnapi.com/blog/pinnacle-no-vig-fair-odds)
- [Closing line value (CLV): what it is and how to measure it](https://pinnapi.com/blog/closing-line-value-clv-explained)
- [Is there a free odds API for Pinnacle lines?](https://pinnapi.com/blog/free-pinnacle-odds-api)
- [Where is the official Pinnacle API documentation in 2026?](https://pinnapi.com/blog/pinnacle-odds-api-documentation)
- [Pinnacle API alternative in 2026: how to still get Pinnacle odds](https://pinnapi.com/blog/pinnacle-api-alternative-2026)
- [Why did Pinnacle shut down its public API?](https://pinnapi.com/blog/why-pinnacle-shut-down-its-api)

## FAQ

**Is this an alternative to the closed Pinnacle API?** Yes — drop-in compatible response shapes; migrate by swapping base URL + key.

**How fast is it?** Drop alerts and the WebSocket feed are pushed as they happen, so there is no polling interval. Measure the delay from your own server before relying on any figure.

**Is there a free tier?** A free key (no card, never expires) covers all REST endpoints at 150 requests a day, 20 a minute. SSE drop streams are on paid plans, from $99/mo.

**Historical odds?** Closing odds, yes: `GET /kit/v1/closing` returns the opening and closing prematch price and the no-vig closing price of every started game, since 9 or 10 October 2026 for most sports, and between 18 and 21 November 2026 for tennis, boxing, golf and MMA. It is in every paid plan, and a free key can look up one game per request. There is no archive of every price change: for that, buffer the stream yourself.

**Docs?** Human docs at [pinnapi.com/docs](https://pinnapi.com/docs) · LLM-friendly single-file reference at [pinnapi.com/llms-full.txt](https://pinnapi.com/llms-full.txt) · guides on the [blog](https://pinnapi.com/blog).

## Repository layout

```
python/       pip install pinnapi   — source, tests (unittest)
javascript/   npm install pinnapi   — source, types, tests (node --test)
go/           go get github.com/pinnapi/pinnapi/go — source, tests (go test)
rust/         cargo add pinnapi --git … — source, tests (cargo test)
examples/     runnable drop-alert bots in Python and JavaScript
benchmarks/   timing tests against other feeds, with scripts and results
```

## Contributing & support

Issues and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Commercial support: [info@pinnapi.com](mailto:info@pinnapi.com).

pinnapi is an independent service, **not affiliated with or endorsed by Pinnacle**. MIT licensed.
