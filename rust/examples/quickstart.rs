//! cargo run --example quickstart
//! Set PINNAPI_KEY to your key (free at https://pinnapi.com/).
use pinnapi::{sports, Client, DropsParams, Error};

fn main() {
    let key = std::env::var("PINNAPI_KEY").unwrap_or_else(|_| "YOUR_KEY".into());
    let api = Client::new(key);

    println!("ping: {:?}", api.ping());

    match api.markets(sports::SOCCER, "live", None) {
        Ok(v) => println!("live soccer events: {}", v["events"].as_array().map_or(0, |a| a.len())),
        Err(Error::Auth { message, .. }) => println!("key problem: {message}"),
        Err(e) => println!("failed: {e}"),
    }

    if let Ok(recent) = api.drops(&DropsParams { min_drop_pct: Some(5.0), ..Default::default() }) {
        for d in recent.drops.iter().take(5) {
            println!("{:?} v {:?}: {:?} -> {:?}", d.home, d.away, d.from_price, d.to_price);
        }
    }
}
