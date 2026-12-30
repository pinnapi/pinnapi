// Tests against a tiny local HTTP server, so nothing here touches the network.
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::mpsc::{channel, Receiver};
use std::time::Duration;

use pinnapi::{sports, Client, DropsParams, Error, StreamParams};

// Serves the given raw responses, one per connection, and reports each request's
// first line plus its x-portal-apikey header.
fn serve(responses: Vec<String>) -> (String, Receiver<(String, String)>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        for body in responses {
            let (mut sock, _) = match listener.accept() { Ok(x) => x, Err(_) => return };
            let mut reader = BufReader::new(sock.try_clone().unwrap());
            let (mut first, mut key) = (String::new(), String::new());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" { break; }
                if first.is_empty() { first = line.trim().to_string(); }
                if let Some(v) = line.to_lowercase().strip_prefix("x-portal-apikey:") { key = v.trim().to_string(); }
            }
            let _ = tx.send((first, key));
            let _ = sock.write_all(body.as_bytes());
        }
    });
    (base, rx)
}

fn json(status: &str, body: &str) -> String {
    format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
}
fn sse(body: &str) -> String {
    format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}")
}

#[test]
fn rest_calls_send_the_key_and_the_right_parameters() {
    let ok = || json("200 OK", "{\"events\":[{\"event_id\":7}],\"last\":42}");
    let (base, rx) = serve(vec![ok(), ok(), ok(), ok(), ok(), ok()]);
    let api = Client::new("k-123").with_base_url(&format!("{base}/"));
    let v = api.markets(sports::SOCCER, "live", None).unwrap();
    assert_eq!(v["events"][0]["event_id"], 7);
    api.markets(sports::TENNIS, "prematch", Some(99)).unwrap();
    api.details(5).unwrap();
    api.prematch_fixtures(sports::BASKETBALL, None).unwrap();
    api.prematch_lines(6, Some("spreads")).unwrap();
    api.health().unwrap();
    let got: Vec<(String, String)> = rx.iter().take(6).collect();
    let lines: Vec<&str> = got.iter().map(|g| g.0.as_str()).collect();
    assert_eq!(lines, vec![
        "GET /kit/v1/markets?sport_id=1&event_type=live HTTP/1.1",
        "GET /kit/v1/markets?sport_id=2&event_type=prematch&since=99 HTTP/1.1",
        "GET /kit/v1/details?event_id=5 HTTP/1.1",
        "GET /kit/v1/prematch/fixtures?sport_id=3 HTTP/1.1",
        "GET /kit/v1/prematch/lines?event_id=6&market_type=spreads HTTP/1.1",
        "GET /health HTTP/1.1",
    ]);
    assert!(got.iter().all(|g| g.1 == "k-123"));
}

#[test]
fn drops_are_filtered_and_decoded() {
    let body = "{\"total\":1,\"drops\":[{\"event_id\":9,\"home\":\"A\",\"away\":\"B\",\"from_price\":2.1,\"to_price\":1.9,\"drop_pct\":9.5,\"nvp\":1.95,\"points\":null,\"extra_field\":\"x\"}],\"meta\":{\"mode\":\"prematch\"}}";
    let (base, rx) = serve(vec![json("200 OK", body)]);
    let api = Client::new("k").with_base_url(&base);
    let r = api.drops(&DropsParams { mode: Some("prematch".into()), min_drop_pct: Some(5.5), live_only: true, markets: vec!["moneyline".into(), "totals".into()], periods: vec![0, 1], limit: Some(10), ..Default::default() }).unwrap();
    assert_eq!(rx.recv().unwrap().0, "GET /api/drops?mode=prematch&min_drop_pct=5.5&live=1&markets=moneyline%2Ctotals&periods=0%2C1&limit=10 HTTP/1.1");
    let d = &r.drops[0];
    assert_eq!((r.total, d.event_id, d.home.as_deref(), d.to_price, d.nvp, d.points), (1, Some(9), Some("A"), Some(1.9), Some(1.95), None));
    assert_eq!(d.extra["extra_field"], "x");
    assert_eq!(r.meta["mode"], "prematch");
}

#[test]
fn errors_are_told_apart() {
    let (base, _rx) = serve(vec![
        json("401 Unauthorized", "{\"error\":\"invalid_key\",\"message\":\"That API key is not recognised.\"}"),
        json("429 Too Many Requests", "{\"error\":\"rate_limited\",\"retry_after_ms\":2500}"),
        json("500 Internal Server Error", "oops"),
    ]);
    let api = Client::new("k").with_base_url(&base);
    match api.health() { Err(Error::Auth { status: Some(401), message, payload: Some(_) }) => assert_eq!(message, "invalid_key"), other => panic!("auth: {other:?}") }
    match api.health() { Err(Error::RateLimit { retry_after: Some(d), .. }) => assert_eq!(d, Duration::from_millis(2500)), other => panic!("rate limit: {other:?}") }
    match api.health() { Err(Error::Http { status: 500, payload: None }) => {}, other => panic!("other: {other:?}") }
    let dead = Client::new("k").with_base_url("http://127.0.0.1:1").with_timeout(Duration::from_secs(2));
    assert!(matches!(dead.health(), Err(Error::Transport(_))));
}

#[test]
fn ping_needs_no_key() {
    let (base, rx) = serve(vec!["HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\nok\n".to_string()]);
    assert_eq!(Client::new("k").with_base_url(&base).ping().unwrap(), "ok");
    assert_eq!(rx.recv().unwrap(), ("GET /ping HTTP/1.1".to_string(), String::new()));
}

#[test]
fn stream_reads_alerts_lists_and_heartbeats_and_stops_on_request() {
    let body = ": heartbeat\n\ndata: {\"event_id\":1,\"home\":\"A\"}\n\ndata: not json\n\ndata: [{\"event_id\":2},\r\ndata: {\"event_id\":3}]\r\n\r\ndata: {\"event_id\":4}\n\n";
    let (base, rx) = serve(vec![sse(body)]);
    let api = Client::new("k-123").with_base_url(&base);
    let mut ids = Vec::new();
    let params = StreamParams { mode: "prematch".into(), min_drop: Some(5.0), recheck: Some(3), reconnect: false, ..Default::default() };
    api.stream_drops(&params, |d| { ids.push(d.event_id.unwrap()); d.event_id != Some(3) }).unwrap();
    assert_eq!(ids, vec![1, 2, 3]);
    assert_eq!(rx.recv().unwrap().0, "GET /odds-drop-prematch?key=k-123&min_drop=5&recheck=3 HTTP/1.1");
}

#[test]
fn stream_reconnects_and_stops_on_a_refusal() {
    let (base, rx) = serve(vec![
        sse(""),                                                             // closes at once: reconnect
        sse("data: {\"event_id\":8}\n\n"),                                   // one alert, then closes
        sse("data: {\"type\":\"error\",\"message\":\"plan has no SSE\"}\n\n"), // refusal ends it
    ]);
    let api = Client::new("k").with_base_url(&base);
    let mut ids = Vec::new();
    let params = StreamParams { backoff: Duration::from_millis(10), ..Default::default() };
    let err = api.stream_drops(&params, |d| { ids.push(d.event_id.unwrap()); true }).unwrap_err();
    assert!(matches!(&err, Error::Auth { status: None, message, .. } if message == "plan has no SSE"), "{err:?}");
    assert_eq!(ids, vec![8]);
    assert_eq!(rx.iter().take(3).count(), 3);
    assert!(rx.try_recv().is_err());
}
