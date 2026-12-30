# pinnapi: Pinnacle odds API for Go

Real-time **Pinnacle odds and drop alerts** in Go: REST snapshots of live and prematch markets, and a Server-Sent-Events stream that calls your function for every odds drop as it happens. Standard library only, Go 1.21+.

```bash
go get github.com/pinnapi/pinnapi/go
```

> **Does Pinnacle still have a public API?** No. Pinnacle closed its public API on **July 23, 2025**; only bespoke commercial and academic access remains. [pinnapi.com](https://pinnapi.com) is an independent alternative with the same familiar response shape, served from its own real-time feed. No Pinnacle account is needed: your API key is your login, and a free key takes seconds (no card).

## Quickstart

```go
package main

import (
	"context"
	"fmt"
	"log"

	pinnapi "github.com/pinnapi/pinnapi/go"
)

func main() {
	api := pinnapi.New("YOUR_KEY") // free key at https://pinnapi.com/
	ctx := context.Background()

	// Live soccer markets: moneyline, spreads, totals, team totals, every period
	events, err := api.Markets(ctx, pinnapi.MarketsParams{SportID: pinnapi.Soccer})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(len(events), "bytes of JSON") // events is json.RawMessage: unmarshal it into your own types

	// Prematch instead of live
	fixtures, _ := api.PrematchFixtures(ctx, pinnapi.Tennis, 0)
	_ = fixtures

	// What just dropped? (a buffer you can query, no open connection needed)
	recent, _ := api.Drops(ctx, pinnapi.DropsParams{MinDropPct: 5})
	for _, d := range recent.Drops {
		fmt.Println(d.Home, "v", d.Away, d.FromPrice, "->", d.ToPrice)
	}
}
```

## Real-time drop alerts (SSE)

```go
// Needs a plan with SSE (Drops, Edge or Scale)
err := api.StreamDrops(ctx, pinnapi.StreamParams{MinDrop: 5}, func(d pinnapi.Drop) error {
	fmt.Println(d.Home, "v", d.Away, d.Market, d.FromPrice, "->", d.ToPrice)
	return nil // return pinnapi.ErrStop to end the stream
})
```

`Mode: "prematch"` streams pre-game drops (optional `Recheck: N` holds an alert N seconds and re-verifies). The stream reconnects after network errors and ends when the context is cancelled. A key or plan problem is returned as an error.

## API surface

| Method | Endpoint | What it returns |
|---|---|---|
| `Markets(ctx, MarketsParams)` | `GET /kit/v1/markets` | Live (default) or prematch markets for a sport |
| `Details(ctx, eventID)` | `GET /kit/v1/details` | One live event |
| `PrematchFixtures(ctx, sportID, since)` | `GET /kit/v1/prematch/fixtures` | All prematch fixtures with markets |
| `PrematchMarkets(ctx, eventID)` | `GET /kit/v1/prematch/markets` | Markets for one prematch event |
| `PrematchLines(ctx, eventID, marketType)` | `GET /kit/v1/prematch/lines` | Compact line view |
| `Drops(ctx, DropsParams)` | `GET /api/drops` | Recent dropping-odds buffer, filterable |
| `StreamDrops(ctx, StreamParams, func)` | SSE `/odds-drop[-prematch]` | Calls your function for each drop alert |
| `Health(ctx)` / `Ping(ctx)` | `GET /health` / `/ping` | Service status / liveness |

**Sports:** `pinnapi.Soccer` = 1, `Tennis` = 2, `Basketball` = 3, `Hockey` = 4, `Football` = 5, `Baseball` = 6, `Rugby` = 7, `MMA` = 8, `Boxing` = 9, `Other` = 10 (volleyball, handball), `Esports` = 11, `Golf` = 12, `Cricket` = 13.

**Errors:** use `errors.As` with `*pinnapi.AuthError` (bad key, or the plan lacks the feature), `*pinnapi.RateLimitError` (with `RetryAfter`), or `*pinnapi.APIError` (anything else, with `Status` and `Payload`).

## Limits

Free key: 20 REST requests a minute and 150 a day, no card, never expires. Paid plans add the SSE drop streams, 10 to 30 requests a second and a raw WebSocket feed. Details: [pinnapi.com](https://pinnapi.com/#pricing) · [API docs](https://pinnapi.com/docs) · [LLM-friendly reference](https://pinnapi.com/llms-full.txt).

## Notes

- One SSE connection per account per stream (live and prematch are counted separately).
- Other clients: [Python](https://pypi.org/project/pinnapi/), [Node.js](https://www.npmjs.com/package/pinnapi), [Rust](../rust).
- pinnapi is an independent service, **not affiliated with or endorsed by Pinnacle**.

MIT licensed.
