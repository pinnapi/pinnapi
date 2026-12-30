//go:build live

package pinnapi

import (
	"context"
	"errors"
	"testing"
)

// go test -tags live -run Live   (two real requests to pinnapi.com: /ping, and one with a made-up key)
func TestLive(t *testing.T) {
	api := New("not-a-real-key")
	if s, err := api.Ping(context.Background()); err != nil || s != "ok" {
		t.Fatalf("ping: %q, %v", s, err)
	}
	_, err := api.Markets(context.Background(), MarketsParams{SportID: Soccer})
	var ae *AuthError
	if !errors.As(err, &ae) || ae.Status != 401 {
		t.Fatalf("a made-up key must give AuthError 401, got %v", err)
	}
	t.Logf("live: ping ok, made-up key refused with %q", ae.Message)
}
