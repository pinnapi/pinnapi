//! Rust client for [pinnapi.com](https://pinnapi.com), the independent real-time
//! Pinnacle odds API: live and prematch markets over REST, and odds-drop alerts
//! pushed over Server-Sent Events.
//!
//! ```no_run
//! use pinnapi::{sports, Client, StreamParams};
//!
//! let api = Client::new("YOUR_KEY");
//! let events = api.markets(sports::SOCCER, "live", None)?;
//! api.stream_drops(&StreamParams { min_drop: Some(5.0), ..Default::default() }, |d| {
//!     println!("{:?} v {:?}: {:?} -> {:?}", d.home, d.away, d.from_price, d.to_price);
//!     true // keep listening
//! })?;
//! # Ok::<(), pinnapi::Error>(())
//! ```
//!
//! A free key takes seconds at <https://pinnapi.com/> (no card, no Pinnacle
//! account). Docs: <https://pinnapi.com/docs>
//!
//! The client is blocking. In an async program, call it from a blocking task.

use std::fmt;
use std::io::{BufRead, BufReader};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Map, Value};

/// Where the API lives.
pub const DEFAULT_BASE_URL: &str = "https://pinnapi.com";

/// Sport ids accepted by every endpoint's sport parameter.
pub mod sports {
    pub const SOCCER: u32 = 1;
    pub const TENNIS: u32 = 2;
    pub const BASKETBALL: u32 = 3;
    pub const HOCKEY: u32 = 4;
    pub const FOOTBALL: u32 = 5;
    pub const BASEBALL: u32 = 6;
    pub const RUGBY: u32 = 7;
    pub const MMA: u32 = 8;
    pub const BOXING: u32 = 9;
    /// Volleyball and handball.
    pub const OTHER: u32 = 10;
    pub const ESPORTS: u32 = 11;
    /// Moneyline only.
    pub const GOLF: u32 = 12;
    pub const CRICKET: u32 = 13;
}

/// Anything that can go wrong with a call.
#[derive(Debug)]
pub enum Error {
    /// The key is wrong, the account is suspended, or the plan does not include
    /// what was asked for. `status` is `None` when the refusal came inside a stream.
    Auth { status: Option<u16>, message: String, payload: Option<Value> },
    /// Too many requests. `retry_after` says how long to wait, when the API told us.
    RateLimit { retry_after: Option<Duration>, payload: Option<Value> },
    /// Any other non-2xx answer.
    Http { status: u16, payload: Option<Value> },
    /// The request never got an answer (network, DNS, TLS, timeout).
    Transport(String),
    /// The answer was not the JSON we expected.
    Decode(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Auth { status: Some(s), message, .. } => write!(f, "auth failed ({s}): {message}"),
            Error::Auth { message, .. } => write!(f, "auth failed: {message}"),
            Error::RateLimit { .. } => write!(f, "rate limited"),
            Error::Http { status, .. } => write!(f, "HTTP {status}"),
            Error::Transport(m) => write!(f, "transport error: {m}"),
            Error::Decode(m) => write!(f, "could not decode the answer: {m}"),
        }
    }
}

impl std::error::Error for Error {}

/// One odds-drop alert. Fields this struct does not name are kept in `extra`.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct OddsDrop {
    pub ts: Option<i64>,
    pub event_id: Option<i64>,
    pub sport_name: Option<String>,
    pub league: Option<String>,
    pub home: Option<String>,
    pub away: Option<String>,
    pub market: Option<String>,
    pub period: Option<i64>,
    pub side: Option<String>,
    pub points: Option<f64>,
    pub from_price: Option<f64>,
    pub to_price: Option<f64>,
    pub drop_pct: Option<f64>,
    /// Fair (no-vig) price at that moment.
    pub nvp: Option<f64>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// The answer of [`Client::drops`].
#[derive(Debug, Clone, Default, Deserialize)]
pub struct DropsResponse {
    #[serde(default)]
    pub total: u64,
    #[serde(default)]
    pub drops: Vec<OddsDrop>,
    #[serde(default)]
    pub meta: Value,
}

/// Filters for the recent-drops buffer. Anything left as `None` is not sent.
#[derive(Debug, Clone, Default)]
pub struct DropsParams {
    /// `"live"` (default) or `"prematch"`.
    pub mode: Option<String>,
    pub sport_id: Option<u32>,
    pub min_drop_pct: Option<f64>,
    pub max_drop_pct: Option<f64>,
    pub max_age_sec: Option<u32>,
    pub live_only: bool,
    pub markets: Vec<String>,
    pub periods: Vec<u32>,
    pub limit: Option<u32>,
}

/// Settings for [`Client::stream_drops`].
#[derive(Debug, Clone)]
pub struct StreamParams {
    /// `"live"` (default, `/odds-drop`) or `"prematch"` (`/odds-drop-prematch`).
    pub mode: String,
    /// Drop threshold in percent (server default 5, floor 1).
    pub min_drop: Option<f64>,
    /// Prematch only: hold an alert this many seconds and re-verify.
    pub recheck: Option<u32>,
    /// Reconnect after a network error (default true).
    pub reconnect: bool,
    /// Wait between reconnects (default 3 s).
    pub backoff: Duration,
}

impl Default for StreamParams {
    fn default() -> Self {
        StreamParams { mode: "live".into(), min_drop: None, recheck: None, reconnect: true, backoff: Duration::from_secs(3) }
    }
}

/// Talks to the API. Create one with [`Client::new`].
pub struct Client {
    api_key: String,
    base_url: String,
    agent: ureq::Agent,
    stream_agent: ureq::Agent,
}

fn status_error(code: u16, resp: ureq::Response) -> Error {
    let body = resp.into_string().unwrap_or_default();
    let payload: Option<Value> = serde_json::from_str(&body).ok();
    match code {
        401 | 403 => {
            let message = payload.as_ref().and_then(|p| p.get("error")).and_then(Value::as_str).unwrap_or("unauthorized").to_string();
            Error::Auth { status: Some(code), message, payload }
        }
        429 => {
            let retry_after = payload.as_ref().and_then(|p| p.get("retry_after_ms")).and_then(Value::as_f64).map(|ms| Duration::from_millis(ms as u64));
            Error::RateLimit { retry_after, payload }
        }
        _ => Error::Http { status: code, payload },
    }
}

impl Client {
    /// A client for the given API key. REST calls time out after 15 seconds.
    pub fn new(api_key: impl Into<String>) -> Self {
        Client {
            api_key: api_key.into(),
            base_url: DEFAULT_BASE_URL.to_string(),
            agent: ureq::AgentBuilder::new().timeout(Duration::from_secs(15)).build(),
            // A stream stays open, so it only has a connect timeout.
            stream_agent: ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(15)).build(),
        }
    }

    /// Point the client at another address (a proxy, or a test server).
    pub fn with_base_url(mut self, base_url: &str) -> Self {
        self.base_url = base_url.trim_end_matches('/').to_string();
        self
    }

    /// Change the REST timeout.
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.agent = ureq::AgentBuilder::new().timeout(timeout).build();
        self
    }

    fn call(&self, agent: &ureq::Agent, path: &str, params: &[(&str, String)], auth: bool) -> Result<ureq::Response, Error> {
        let mut req = agent.get(&format!("{}{}", self.base_url, path));
        if auth {
            req = req.set("x-portal-apikey", &self.api_key);
        }
        for (k, v) in params {
            req = req.query(k, v);
        }
        match req.call() {
            Ok(resp) => Ok(resp),
            Err(ureq::Error::Status(code, resp)) => Err(status_error(code, resp)),
            Err(e) => Err(Error::Transport(e.to_string())),
        }
    }

    fn get_json<T: serde::de::DeserializeOwned>(&self, path: &str, params: &[(&str, String)]) -> Result<T, Error> {
        let resp = self.call(&self.agent, path, params, true)?;
        serde_json::from_reader(resp.into_reader()).map_err(|e| Error::Decode(e.to_string()))
    }

    /// Live or prematch markets for one sport: moneyline, spreads, totals and team
    /// totals for every period. `event_type` is `"live"` or `"prematch"`; `since`
    /// asks only for events changed after that cursor. `GET /kit/v1/markets`
    pub fn markets(&self, sport_id: u32, event_type: &str, since: Option<i64>) -> Result<Value, Error> {
        let mut p = vec![("sport_id", sport_id.to_string()), ("event_type", event_type.to_string())];
        if let Some(s) = since {
            p.push(("since", s.to_string()));
        }
        self.get_json("/kit/v1/markets", &p)
    }

    /// One live event. `GET /kit/v1/details`
    pub fn details(&self, event_id: i64) -> Result<Value, Error> {
        self.get_json("/kit/v1/details", &[("event_id", event_id.to_string())])
    }

    /// Every prematch fixture of a sport. `GET /kit/v1/prematch/fixtures`
    pub fn prematch_fixtures(&self, sport_id: u32, since: Option<i64>) -> Result<Value, Error> {
        let mut p = vec![("sport_id", sport_id.to_string())];
        if let Some(s) = since {
            p.push(("since", s.to_string()));
        }
        self.get_json("/kit/v1/prematch/fixtures", &p)
    }

    /// The full markets of one prematch event. `GET /kit/v1/prematch/markets`
    pub fn prematch_markets(&self, event_id: i64) -> Result<Value, Error> {
        self.get_json("/kit/v1/prematch/markets", &[("event_id", event_id.to_string())])
    }

    /// A compact line view of one prematch event. `GET /kit/v1/prematch/lines`
    pub fn prematch_lines(&self, event_id: i64, market_type: Option<&str>) -> Result<Value, Error> {
        let mut p = vec![("event_id", event_id.to_string())];
        if let Some(m) = market_type {
            p.push(("market_type", m.to_string()));
        }
        self.get_json("/kit/v1/prematch/lines", &p)
    }

    /// Recent odds drops from a buffer you can query without holding a connection
    /// open. Use [`Client::stream_drops`] for push. `GET /api/drops`
    pub fn drops(&self, params: &DropsParams) -> Result<DropsResponse, Error> {
        let mut p = vec![("mode", params.mode.clone().unwrap_or_else(|| "live".into()))];
        if let Some(v) = params.sport_id {
            p.push(("sport_id", v.to_string()));
        }
        if let Some(v) = params.min_drop_pct {
            p.push(("min_drop_pct", v.to_string()));
        }
        if let Some(v) = params.max_drop_pct {
            p.push(("max_drop_pct", v.to_string()));
        }
        if let Some(v) = params.max_age_sec {
            p.push(("max_age_sec", v.to_string()));
        }
        if params.live_only {
            p.push(("live", "1".into()));
        }
        if !params.markets.is_empty() {
            p.push(("markets", params.markets.join(",")));
        }
        if !params.periods.is_empty() {
            p.push(("periods", params.periods.iter().map(u32::to_string).collect::<Vec<_>>().join(",")));
        }
        if let Some(v) = params.limit {
            p.push(("limit", v.to_string()));
        }
        self.get_json("/api/drops", &p)
    }

    /// Service status. `GET /health`
    pub fn health(&self) -> Result<Value, Error> {
        self.get_json("/health", &[])
    }

    /// Liveness probe that needs no key. Returns `"ok"`. `GET /ping`
    pub fn ping(&self) -> Result<String, Error> {
        let resp = self.call(&self.agent, "/ping", &[], false)?;
        resp.into_string().map(|s| s.trim().to_string()).map_err(|e| Error::Transport(e.to_string()))
    }

    /// Calls `on_drop` for every odds-drop alert as it happens (Server-Sent
    /// Events). Return `false` from `on_drop` to stop. It reconnects after
    /// network errors unless `reconnect` is off, and returns an error on an auth
    /// or plan refusal. Needs a plan with SSE; one connection per account per stream.
    pub fn stream_drops<F: FnMut(OddsDrop) -> bool>(&self, params: &StreamParams, mut on_drop: F) -> Result<(), Error> {
        let path = if params.mode == "prematch" { "/odds-drop-prematch" } else { "/odds-drop" };
        let mut q = vec![("key", self.api_key.clone())];
        if let Some(v) = params.min_drop {
            q.push(("min_drop", v.to_string()));
        }
        if let Some(v) = params.recheck {
            q.push(("recheck", v.to_string()));
        }
        loop {
            match self.stream_once(path, &q, &mut on_drop) {
                Ok(true) => return Ok(()), // the caller asked to stop
                Ok(false) => {}            // the server closed the stream
                Err(e @ Error::Auth { .. }) | Err(e @ Error::RateLimit { .. }) => return Err(e),
                Err(e) => {
                    if !params.reconnect {
                        return Err(e);
                    }
                }
            }
            if !params.reconnect {
                return Ok(());
            }
            std::thread::sleep(params.backoff);
        }
    }

    // Reads one connection to its end. Ok(true) = the caller stopped it.
    fn stream_once<F: FnMut(OddsDrop) -> bool>(&self, path: &str, q: &[(&str, String)], on_drop: &mut F) -> Result<bool, Error> {
        let resp = self.call(&self.stream_agent, path, q, false)?;
        let mut data: Vec<String> = Vec::new();
        let mut reader = BufReader::new(resp.into_reader());
        let mut line = String::new();
        loop {
            line.clear();
            let n = reader.read_line(&mut line).map_err(|e| Error::Transport(e.to_string()))?;
            let text = line.trim_end_matches(['\r', '\n']);
            if text.is_empty() {
                if !data.is_empty() {
                    let payload = data.join("\n");
                    data.clear();
                    if Self::dispatch(&payload, on_drop)? {
                        return Ok(true);
                    }
                }
            } else if let Some(rest) = text.strip_prefix("data:") {
                data.push(rest.strip_prefix(' ').unwrap_or(rest).to_string());
            } // lines starting with ":" are comments or heartbeats
            if n == 0 {
                return Ok(false);
            }
        }
    }

    // One frame: a single alert, a list of alerts, or a refusal. Ok(true) = stop.
    fn dispatch<F: FnMut(OddsDrop) -> bool>(payload: &str, on_drop: &mut F) -> Result<bool, Error> {
        let value: Value = match serde_json::from_str(payload) {
            Ok(v) => v,
            Err(_) => return Ok(false), // keep-alive or other non-JSON frame
        };
        if value.get("type").and_then(Value::as_str) == Some("error") {
            let message = value.get("message").and_then(Value::as_str).unwrap_or("stream rejected").to_string();
            return Err(Error::Auth { status: None, message, payload: Some(value) });
        }
        let items = match value {
            Value::Array(a) => a,
            v @ Value::Object(_) => vec![v],
            _ => return Ok(false),
        };
        for item in items {
            if let Ok(d) = serde_json::from_value::<OddsDrop>(item) {
                if !on_drop(d) {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}
