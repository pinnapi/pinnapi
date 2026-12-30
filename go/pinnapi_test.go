package pinnapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func server(t *testing.T, h http.HandlerFunc) (*Client, func()) {
	t.Helper()
	s := httptest.NewServer(h)
	return New("k-123", WithBaseURL(s.URL+"/")), s.Close
}

func TestMarketsSendsKeyAndParams(t *testing.T) {
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/kit/v1/markets" || r.Header.Get("x-portal-apikey") != "k-123" {
			t.Errorf("path %q key %q", r.URL.Path, r.Header.Get("x-portal-apikey"))
		}
		if q := r.URL.Query(); q.Get("sport_id") != "1" || q.Get("event_type") != "live" || q.Has("since") {
			t.Errorf("query %q", r.URL.RawQuery)
		}
		fmt.Fprint(w, `{"events":[{"event_id":7}],"last":42}`)
	})
	defer done()
	b, err := api.Markets(context.Background(), MarketsParams{SportID: Soccer})
	if err != nil || string(b) != `{"events":[{"event_id":7}],"last":42}` {
		t.Fatalf("got %s, %v", b, err)
	}
}

func TestPrematchAndSinceParams(t *testing.T) {
	var got []string
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.URL.Path+"?"+r.URL.RawQuery)
		fmt.Fprint(w, `{}`)
	})
	defer done()
	ctx := context.Background()
	api.Markets(ctx, MarketsParams{SportID: Tennis, EventType: "prematch", Since: 99})
	api.Details(ctx, 5)
	api.PrematchFixtures(ctx, Basketball, 0)
	api.PrematchMarkets(ctx, 6)
	api.PrematchLines(ctx, 6, "spreads")
	api.Health(ctx)
	want := []string{
		"/kit/v1/markets?event_type=prematch&since=99&sport_id=2", "/kit/v1/details?event_id=5",
		"/kit/v1/prematch/fixtures?sport_id=3", "/kit/v1/prematch/markets?event_id=6",
		"/kit/v1/prematch/lines?event_id=6&market_type=spreads", "/health?",
	}
	for i := range want {
		if i >= len(got) || got[i] != want[i] {
			t.Fatalf("call %d: got %v, want %q", i, got, want[i])
		}
	}
}

func TestDropsParamsAndDecoding(t *testing.T) {
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("mode") != "prematch" || q.Get("min_drop_pct") != "5.5" || q.Get("live") != "1" || q.Get("markets") != "moneyline,totals" || q.Get("periods") != "0,1" || q.Get("limit") != "10" {
			t.Errorf("query %q", r.URL.RawQuery)
		}
		fmt.Fprint(w, `{"total":1,"drops":[{"event_id":9,"home":"A","away":"B","from_price":2.1,"to_price":1.9,"drop_pct":9.5,"nvp":1.95,"points":null,"extra":"x"}],"meta":{"mode":"prematch"}}`)
	})
	defer done()
	r, err := api.Drops(context.Background(), DropsParams{Mode: "prematch", MinDropPct: 5.5, LiveOnly: true, Markets: []string{"moneyline", "totals"}, Periods: []int{0, 1}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	d := r.Drops[0]
	if r.Total != 1 || d.EventID != 9 || d.Home != "A" || d.ToPrice != 1.9 || d.NVP == nil || *d.NVP != 1.95 || d.Points != nil {
		t.Fatalf("decoded %+v", d)
	}
	if string(d.Raw) == "" || string(r.Meta) != `{"mode":"prematch"}` {
		t.Fatalf("raw %q meta %q", d.Raw, r.Meta)
	}
}

func TestErrors(t *testing.T) {
	status := 401
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		switch status {
		case 401:
			fmt.Fprint(w, `{"error":"invalid_key","message":"That API key is not recognised."}`)
		case 429:
			fmt.Fprint(w, `{"error":"rate_limited","retry_after_ms":2500}`)
		default:
			fmt.Fprint(w, `oops`)
		}
	})
	defer done()
	ctx := context.Background()

	_, err := api.Health(ctx)
	var ae *AuthError
	if !errors.As(err, &ae) || ae.Status != 401 || ae.Message != "auth failed (401): invalid_key" || len(ae.Payload) == 0 {
		t.Fatalf("auth: %v", err)
	}
	status = 429
	_, err = api.Health(ctx)
	var re *RateLimitError
	if !errors.As(err, &re) || re.RetryAfter != 2500*time.Millisecond {
		t.Fatalf("rate limit: %v", err)
	}
	status = 500
	_, err = api.Health(ctx)
	var e *APIError
	if !errors.As(err, &e) || e.Status != 500 || e.Message != "HTTP 500" || e.Payload != nil || errors.As(err, &ae) {
		t.Fatalf("other: %v", err)
	}
}

func TestPingNeedsNoKey(t *testing.T) {
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-portal-apikey") != "" {
			t.Error("ping must not send the key")
		}
		fmt.Fprint(w, "ok\n")
	})
	defer done()
	if s, err := api.Ping(context.Background()); err != nil || s != "ok" {
		t.Fatalf("got %q, %v", s, err)
	}
}

func TestStreamDrops(t *testing.T) {
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/odds-drop-prematch" || r.URL.Query().Get("key") != "k-123" || r.URL.Query().Get("min_drop") != "5" || r.URL.Query().Get("recheck") != "3" {
			t.Errorf("stream request %q", r.URL.String())
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, ": heartbeat\n\n")
		fmt.Fprint(w, "data: {\"event_id\":1,\"home\":\"A\"}\n\n")
		fmt.Fprint(w, "data: not json\n\n")
		fmt.Fprint(w, "data: [{\"event_id\":2},\r\ndata: {\"event_id\":3}]\r\n\r\n")
		w.(http.Flusher).Flush()
	})
	defer done()
	var ids []int64
	err := api.StreamDrops(context.Background(), StreamParams{Mode: "prematch", MinDrop: 5, Recheck: 3, NoReconnect: true}, func(d Drop) error {
		ids = append(ids, d.EventID)
		if d.EventID == 3 {
			return ErrStop
		}
		return nil
	})
	if err != nil || fmt.Sprint(ids) != "[1 2 3]" {
		t.Fatalf("ids %v err %v", ids, err)
	}
}

func TestStreamErrorsAndReconnect(t *testing.T) {
	var calls int32
	api, done := server(t, func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(&calls, 1)
		if r.URL.Path == "/odds-drop" && n == 1 {
			return // closes at once: the client must reconnect
		}
		if n == 2 {
			fmt.Fprint(w, "data: {\"event_id\":8}\n\n")
			return
		}
		fmt.Fprint(w, "data: {\"type\":\"error\",\"message\":\"plan has no SSE\"}\n\n")
	})
	defer done()
	var got []int64
	err := api.StreamDrops(context.Background(), StreamParams{Backoff: 10 * time.Millisecond}, func(d Drop) error { got = append(got, d.EventID); return nil })
	var ae *AuthError
	if !errors.As(err, &ae) || ae.Message != "plan has no SSE" || fmt.Sprint(got) != "[8]" || atomic.LoadInt32(&calls) != 3 {
		t.Fatalf("got %v, calls %d, err %v", got, calls, err)
	}

	boom := errors.New("handler failed")
	atomic.StoreInt32(&calls, 1)
	if err := api.StreamDrops(context.Background(), StreamParams{}, func(Drop) error { return boom }); err != boom {
		t.Fatalf("handler error must come back as is, got %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	atomic.StoreInt32(&calls, 0)
	go func() { time.Sleep(60 * time.Millisecond); cancel() }()
	api2, done2 := server(t, func(w http.ResponseWriter, r *http.Request) {})
	defer done2()
	if err := api2.StreamDrops(ctx, StreamParams{Backoff: 20 * time.Millisecond}, func(Drop) error { return nil }); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel: %v", err)
	}
}
