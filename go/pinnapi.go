// Package pinnapi is the Go client for pinnapi.com, the independent real-time
// Pinnacle odds API: live and prematch markets over REST, and odds-drop alerts
// pushed over Server-Sent Events. It uses only the standard library.
//
//	api := pinnapi.New("YOUR_KEY")
//	events, err := api.Markets(ctx, pinnapi.MarketsParams{SportID: pinnapi.Soccer})
//	err = api.StreamDrops(ctx, pinnapi.StreamParams{MinDrop: 5}, func(d pinnapi.Drop) error {
//		fmt.Println(d.Home, d.Away, d.FromPrice, "->", d.ToPrice)
//		return nil
//	})
//
// A free key takes seconds at https://pinnapi.com/ (no card, no Pinnacle
// account). Docs: https://pinnapi.com/docs
package pinnapi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// DefaultBaseURL is where the API lives.
const DefaultBaseURL = "https://pinnapi.com"

// Sport ids accepted by every endpoint's sport parameter.
const (
	Soccer     = 1
	Tennis     = 2
	Basketball = 3
	Hockey     = 4
	Football   = 5
	Baseball   = 6
	Rugby      = 7
	MMA        = 8
	Boxing     = 9
	Other      = 10 // volleyball and handball
	Esports    = 11
	Golf       = 12 // moneyline only
	Cricket    = 13
)

// APIError is any non-2xx answer. AuthError and RateLimitError wrap it.
type APIError struct {
	Status  int             // HTTP status, 0 when the error came inside a stream
	Message string          // short description
	Payload json.RawMessage // the JSON body the API sent, if any
}

func (e *APIError) Error() string { return e.Message }

// AuthError: the key is wrong, the account is suspended, or the plan does not
// include what was asked for.
type AuthError struct{ *APIError }

// Unwrap lets errors.As find the underlying *APIError.
func (e *AuthError) Unwrap() error { return e.APIError }

// RateLimitError: too many requests. RetryAfter says how long to wait, when the
// API told us.
type RateLimitError struct {
	*APIError
	RetryAfter time.Duration
}

// Unwrap lets errors.As find the underlying *APIError.
func (e *RateLimitError) Unwrap() error { return e.APIError }

// Client talks to the API. Create one with New.
type Client struct {
	APIKey  string
	BaseURL string
	// HTTP is used for REST calls. Streams use the same transport without a timeout.
	HTTP *http.Client
}

// Option changes a Client at creation.
type Option func(*Client)

// WithBaseURL points the client at another address (a proxy, or a test server).
func WithBaseURL(u string) Option {
	return func(c *Client) { c.BaseURL = strings.TrimRight(u, "/") }
}

// WithHTTPClient replaces the HTTP client used for REST calls.
func WithHTTPClient(h *http.Client) Option { return func(c *Client) { c.HTTP = h } }

// New returns a client for the given API key. REST calls time out after 15 seconds.
func New(apiKey string, opts ...Option) *Client {
	c := &Client{APIKey: apiKey, BaseURL: DefaultBaseURL, HTTP: &http.Client{Timeout: 15 * time.Second}}
	for _, o := range opts {
		o(c)
	}
	return c
}

func statusError(res *http.Response) error {
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	var p struct {
		Error        string  `json:"error"`
		RetryAfterMs float64 `json:"retry_after_ms"`
	}
	payload := json.RawMessage(nil)
	if json.Unmarshal(body, &p) == nil {
		payload = body
	}
	base := &APIError{Status: res.StatusCode, Payload: payload}
	switch res.StatusCode {
	case 401, 403:
		if p.Error == "" {
			p.Error = "unauthorized"
		}
		base.Message = fmt.Sprintf("auth failed (%d): %s", res.StatusCode, p.Error)
		return &AuthError{base}
	case 429:
		base.Message = "rate limited"
		return &RateLimitError{APIError: base, RetryAfter: time.Duration(p.RetryAfterMs) * time.Millisecond}
	}
	base.Message = fmt.Sprintf("HTTP %d", res.StatusCode)
	return base
}

func (c *Client) get(ctx context.Context, path string, q url.Values, auth bool) ([]byte, error) {
	u := c.BaseURL + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	if auth {
		req.Header.Set("x-portal-apikey", c.APIKey)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, statusError(res)
	}
	return io.ReadAll(res.Body)
}

func (c *Client) getJSON(ctx context.Context, path string, q url.Values) (json.RawMessage, error) {
	b, err := c.get(ctx, path, q, true)
	return json.RawMessage(b), err
}

func setInt(q url.Values, k string, v int64) {
	if v != 0 {
		q.Set(k, strconv.FormatInt(v, 10))
	}
}

func setFloat(q url.Values, k string, v float64) {
	if v != 0 {
		q.Set(k, strconv.FormatFloat(v, 'f', -1, 64))
	}
}

// MarketsParams selects what Markets returns.
type MarketsParams struct {
	SportID   int
	EventType string // "live" (default) or "prematch"
	Since     int64  // only events changed after this cursor (the `last` of an earlier answer)
}

// Markets returns live (default) or prematch markets for one sport: moneyline,
// spreads, totals and team totals for every period. GET /kit/v1/markets
func (c *Client) Markets(ctx context.Context, p MarketsParams) (json.RawMessage, error) {
	q := url.Values{}
	setInt(q, "sport_id", int64(p.SportID))
	if p.EventType == "" {
		p.EventType = "live"
	}
	q.Set("event_type", p.EventType)
	setInt(q, "since", p.Since)
	return c.getJSON(ctx, "/kit/v1/markets", q)
}

// Details returns one live event. GET /kit/v1/details
func (c *Client) Details(ctx context.Context, eventID int64) (json.RawMessage, error) {
	return c.getJSON(ctx, "/kit/v1/details", url.Values{"event_id": {strconv.FormatInt(eventID, 10)}})
}

// PrematchFixtures returns every prematch fixture of a sport. Pass since = 0 for
// all of them. GET /kit/v1/prematch/fixtures
func (c *Client) PrematchFixtures(ctx context.Context, sportID int, since int64) (json.RawMessage, error) {
	q := url.Values{}
	setInt(q, "sport_id", int64(sportID))
	setInt(q, "since", since)
	return c.getJSON(ctx, "/kit/v1/prematch/fixtures", q)
}

// PrematchMarkets returns the full markets of one prematch event. GET /kit/v1/prematch/markets
func (c *Client) PrematchMarkets(ctx context.Context, eventID int64) (json.RawMessage, error) {
	return c.getJSON(ctx, "/kit/v1/prematch/markets", url.Values{"event_id": {strconv.FormatInt(eventID, 10)}})
}

// PrematchLines returns a compact line view of one prematch event. marketType may
// be empty. GET /kit/v1/prematch/lines
func (c *Client) PrematchLines(ctx context.Context, eventID int64, marketType string) (json.RawMessage, error) {
	q := url.Values{"event_id": {strconv.FormatInt(eventID, 10)}}
	if marketType != "" {
		q.Set("market_type", marketType)
	}
	return c.getJSON(ctx, "/kit/v1/prematch/lines", q)
}

// Drop is one odds-drop alert. Raw holds the whole JSON object, including any
// field this struct does not name.
type Drop struct {
	Ts        int64    `json:"ts"`
	EventID   int64    `json:"event_id"`
	SportName string   `json:"sport_name"`
	League    string   `json:"league"`
	Home      string   `json:"home"`
	Away      string   `json:"away"`
	Market    string   `json:"market"`
	Period    int      `json:"period"`
	Side      string   `json:"side"`
	Points    *float64 `json:"points"`
	FromPrice float64  `json:"from_price"`
	ToPrice   float64  `json:"to_price"`
	DropPct   float64  `json:"drop_pct"`
	NVP       *float64 `json:"nvp"` // fair (no-vig) price at that moment

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON fills the named fields and keeps the whole object in Raw.
func (d *Drop) UnmarshalJSON(b []byte) error {
	type plain Drop
	if err := json.Unmarshal(b, (*plain)(d)); err != nil {
		return err
	}
	d.Raw = append(d.Raw[:0], b...)
	return nil
}

// DropsParams filters the recent-drops buffer. Zero values are left out.
type DropsParams struct {
	Mode       string // "live" (default) or "prematch"
	SportID    int
	MinDropPct float64
	MaxDropPct float64
	MaxAgeSec  int
	LiveOnly   bool
	Markets    []string
	Periods    []int
	Limit      int
}

// DropsResult is the answer of Drops.
type DropsResult struct {
	Total int             `json:"total"`
	Drops []Drop          `json:"drops"`
	Meta  json.RawMessage `json:"meta"`
}

// Drops returns recent odds drops from a buffer you can query without holding a
// connection open. Use StreamDrops for push. GET /api/drops
func (c *Client) Drops(ctx context.Context, p DropsParams) (*DropsResult, error) {
	q := url.Values{}
	if p.Mode == "" {
		p.Mode = "live"
	}
	q.Set("mode", p.Mode)
	setInt(q, "sport_id", int64(p.SportID))
	setFloat(q, "min_drop_pct", p.MinDropPct)
	setFloat(q, "max_drop_pct", p.MaxDropPct)
	setInt(q, "max_age_sec", int64(p.MaxAgeSec))
	if p.LiveOnly {
		q.Set("live", "1")
	}
	if len(p.Markets) > 0 {
		q.Set("markets", strings.Join(p.Markets, ","))
	}
	if len(p.Periods) > 0 {
		s := make([]string, len(p.Periods))
		for i, v := range p.Periods {
			s[i] = strconv.Itoa(v)
		}
		q.Set("periods", strings.Join(s, ","))
	}
	setInt(q, "limit", int64(p.Limit))
	b, err := c.get(ctx, "/api/drops", q, true)
	if err != nil {
		return nil, err
	}
	var out DropsResult
	if err := json.Unmarshal(b, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Health returns the service status. GET /health
func (c *Client) Health(ctx context.Context) (json.RawMessage, error) {
	return c.getJSON(ctx, "/health", nil)
}

// Ping is a liveness probe that needs no key. It returns "ok". GET /ping
func (c *Client) Ping(ctx context.Context) (string, error) {
	b, err := c.get(ctx, "/ping", nil, false)
	return strings.TrimSpace(string(b)), err
}

// StreamParams configures StreamDrops. Zero values use the server's defaults.
type StreamParams struct {
	Mode        string        // "live" (default, /odds-drop) or "prematch" (/odds-drop-prematch)
	MinDrop     float64       // drop threshold in percent (server default 5, floor 1)
	Recheck     int           // prematch only: hold an alert this many seconds and re-verify
	NoReconnect bool          // return on the first network error instead of reconnecting
	Backoff     time.Duration // wait between reconnects (default 3 s)
}

// ErrStop can be returned by a StreamDrops handler to end the stream without an error.
var ErrStop = errors.New("pinnapi: stop stream")

// StreamDrops calls handle for every odds-drop alert as it happens (Server-Sent
// Events). It reconnects after network errors, and returns when ctx is
// cancelled, when handle returns an error (ErrStop ends it with nil), or on an
// auth or plan error. It needs a plan with SSE, and allows one connection per
// account per stream.
func (c *Client) StreamDrops(ctx context.Context, p StreamParams, handle func(Drop) error) error {
	path := "/odds-drop"
	if p.Mode == "prematch" {
		path = "/odds-drop-prematch"
	}
	q := url.Values{"key": {c.APIKey}}
	setFloat(q, "min_drop", p.MinDrop)
	setInt(q, "recheck", int64(p.Recheck))
	if p.Backoff <= 0 {
		p.Backoff = 3 * time.Second
	}
	stream := &http.Client{Transport: c.HTTP.Transport} // no overall timeout: the stream stays open
	for {
		err := c.streamOnce(ctx, stream, c.BaseURL+path+"?"+q.Encode(), handle)
		if errors.Is(err, ErrStop) {
			return nil
		}
		var ae *AuthError
		var re *RateLimitError
		var he handlerError
		if errors.As(err, &ae) || errors.As(err, &re) {
			return err
		}
		if errors.As(err, &he) {
			return he.err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if p.NoReconnect {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(p.Backoff):
		}
	}
}

// handlerError marks an error that came from the caller's handler, so it is
// returned as is instead of triggering a reconnect.
type handlerError struct{ err error }

func (h handlerError) Error() string { return h.err.Error() }

func (c *Client) streamOnce(ctx context.Context, hc *http.Client, u string, handle func(Drop) error) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	res, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return statusError(res)
	}
	emit := func(raw json.RawMessage) error {
		var d Drop
		if json.Unmarshal(raw, &d) != nil {
			return nil
		}
		if err := handle(d); err != nil {
			if errors.Is(err, ErrStop) {
				return ErrStop
			}
			return handlerError{err}
		}
		return nil
	}
	var data []string
	flush := func() error {
		if len(data) == 0 {
			return nil
		}
		payload := []byte(strings.Join(data, "\n"))
		data = data[:0]
		var probe struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		}
		if json.Unmarshal(payload, &probe) == nil && probe.Type == "error" {
			if probe.Message == "" {
				probe.Message = "stream rejected"
			}
			return &AuthError{&APIError{Message: probe.Message, Payload: payload}}
		}
		var many []json.RawMessage
		if json.Unmarshal(payload, &many) == nil { // some frames carry several alerts
			for _, m := range many {
				if err := emit(m); err != nil {
					return err
				}
			}
			return nil
		}
		return emit(payload)
	}
	r := bufio.NewReaderSize(res.Body, 64*1024)
	for {
		line, err := r.ReadString('\n')
		line = strings.TrimRight(line, "\r\n")
		switch {
		case line == "":
			if ferr := flush(); ferr != nil {
				return ferr
			}
		case strings.HasPrefix(line, ":"): // comment or heartbeat
		case strings.HasPrefix(line, "data:"):
			data = append(data, strings.TrimPrefix(strings.TrimPrefix(line, "data:"), " "))
		}
		if err != nil {
			if ferr := flush(); ferr != nil {
				return ferr
			}
			return err
		}
	}
}
