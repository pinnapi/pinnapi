package pinnapi_test

import (
	"context"
	"errors"
	"fmt"
	"log"

	pinnapi "github.com/pinnapi/pinnapi/go"
)

// Live soccer markets, then the drops of the last few minutes.
func Example() {
	api := pinnapi.New("YOUR_KEY") // free key at https://pinnapi.com/
	ctx := context.Background()

	events, err := api.Markets(ctx, pinnapi.MarketsParams{SportID: pinnapi.Soccer})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(len(events), "bytes of live soccer markets")

	recent, err := api.Drops(ctx, pinnapi.DropsParams{MinDropPct: 5})
	if err != nil {
		log.Fatal(err)
	}
	for _, d := range recent.Drops {
		fmt.Println(d.Home, "v", d.Away, d.FromPrice, "->", d.ToPrice)
	}
}

// Every odds drop of 5% or more, pushed as it happens. Needs a plan with SSE.
func ExampleClient_StreamDrops() {
	api := pinnapi.New("YOUR_KEY")
	err := api.StreamDrops(context.Background(), pinnapi.StreamParams{MinDrop: 5}, func(d pinnapi.Drop) error {
		fmt.Println(d.Home, "v", d.Away, d.Market, d.FromPrice, "->", d.ToPrice)
		return nil // return pinnapi.ErrStop to end the stream
	})
	var auth *pinnapi.AuthError
	if errors.As(err, &auth) {
		log.Fatal("key or plan problem: ", auth.Message)
	}
}
