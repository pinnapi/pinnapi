# pinnapi: Pinnacle odds API for Rust

Real-time **Pinnacle odds and drop alerts** in Rust: REST snapshots of live and prematch markets, and a Server-Sent-Events stream that calls your closure for every odds drop as it happens. A small blocking client on `ureq` and `serde_json`, for stable Rust.

```bash
cargo add pinnapi --git https://github.com/pinnapi/pinnapi
```

> **Does Pinnacle still have a public API?** No. Pinnacle closed its public API on **July 23, 2025**; only bespoke commercial and academic access remains. [pinnapi.com](https://pinnapi.com) is an independent alternative with the same familiar response shape, served from its own real-time feed. No Pinnacle account is needed: your API key is your login, and a free key takes seconds (no card).

## Quickstart

```rust
use pinnapi::{sports, Client, DropsParams};

fn main() -> Result<(), pinnapi::Error> {
    let api = Client::new("YOUR_KEY"); // free key at https://pinnapi.com/

    // Live soccer markets: moneyline, spreads, totals, team totals, every period
    let events = api.markets(sports::SOCCER, "live", None)?; // serde_json::Value
    println!("{} live events", events["events"].as_array().map_or(0, |a| a.len()));

    // Prematch instead of live
    let _fixtures = api.prematch_fixtures(sports::TENNIS, None)?;

    // What just dropped? (a buffer you can query, no open connection needed)
    let recent = api.drops(&DropsParams { min_drop_pct: Some(5.0), ..Default::default() })?;
    for d in &recent.drops {
        println!("{:?} v {:?}: {:?} -> {:?}", d.home, d.away, d.from_price, d.to_price);
    }
    Ok(())
}
```

## Real-time drop alerts (SSE)

```rust
use pinnapi::StreamParams;

// Needs a plan with SSE (Drops, Edge or Scale)
api.stream_drops(&StreamParams { min_drop: Some(5.0), ..Default::default() }, |d| {
    println!("{:?} v {:?} {:?}: {:?} -> {:?}", d.home, d.away, d.market, d.from_price, d.to_price);
    true // return false to stop
})?;
```

`mode: "prematch".into()` streams pre-game drops (optional `recheck: Some(n)` holds an alert n seconds and re-verifies). The stream reconnects after network errors. A key or plan problem is returned as an error.

The client is blocking. In an async program, run it on a blocking task, for example `tokio::task::spawn_blocking`.

## API surface

| Method | Endpoint | What it returns |
|---|---|---|
| `markets(sport_id, event_type, since)` | `GET /kit/v1/markets` | Live or prematch markets for a sport |
| `details(event_id)` | `GET /kit/v1/details` | One live event |
| `prematch_fixtures(sport_id, since)` | `GET /kit/v1/prematch/fixtures` | All prematch fixtures with markets |
| `prematch_markets(event_id)` | `GET /kit/v1/prematch/markets` | Markets for one prematch event |
| `prematch_lines(event_id, market_type)` | `GET /kit/v1/prematch/lines` | Compact line view |
| `drops(&DropsParams)` | `GET /api/drops` | Recent dropping-odds buffer, filterable |
| `stream_drops(&StreamParams, closure)` | SSE `/odds-drop[-prematch]` | Calls your closure for each drop alert |
| `health()` / `ping()` | `GET /health` / `/ping` | Service status / liveness |

**Sports:** `sports::SOCCER` = 1, `TENNIS` = 2, `BASKETBALL` = 3, `HOCKEY` = 4, `FOOTBALL` = 5, `BASEBALL` = 6, `RUGBY` = 7, `MMA` = 8, `BOXING` = 9, `OTHER` = 10 (volleyball, handball), `ESPORTS` = 11, `GOLF` = 12, `CRICKET` = 13.

**Errors:** `Error::Auth` (bad key, or the plan lacks the feature), `Error::RateLimit` (with `retry_after`), `Error::Http` (any other status, with the payload), `Error::Transport` and `Error::Decode`.

## Limits

Free key: 20 REST requests a minute and 150 a day, no card, never expires. Paid plans add the SSE drop streams, 10 to 30 requests a second and a raw WebSocket feed. Details: [pinnapi.com](https://pinnapi.com/#pricing) · [API docs](https://pinnapi.com/docs) · [LLM-friendly reference](https://pinnapi.com/llms-full.txt).

## Notes

- One SSE connection per account per stream (live and prematch are counted separately).
- Other clients: [Python](https://pypi.org/project/pinnapi/), [Node.js](https://www.npmjs.com/package/pinnapi), [Go](../go).
- pinnapi is an independent service, **not affiliated with or endorsed by Pinnacle**.

MIT licensed.
