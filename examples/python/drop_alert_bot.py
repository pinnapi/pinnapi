"""Minimal dropping-odds alert bot.

Streams real-time Pinnacle odds drops and prints every market that falls
5%+ against its recent history. Swap print() for your bet logic, a Telegram
message, or a queue.

    pip install pinnapi
    PINNAPI_KEY=your_key python drop_alert_bot.py

Requires a plan with SSE (Drops / Edge / Scale) — https://pinnapi.com/#pricing
"""
import os

from pinnapi import Client

api = Client(os.environ["PINNAPI_KEY"])

print("listening for drops… (Ctrl+C to stop)")
for drop in api.stream_drops(mode="live", min_drop=5):
    print(
        f'▼{drop.get("drop_pct")}%  {drop.get("sport_name")} · '
        f'{drop.get("home")} v {drop.get("away")} · {drop.get("market")} '
        f'{drop.get("from")} → {drop.get("to")}  (nvp={drop.get("nvp")})'
    )
