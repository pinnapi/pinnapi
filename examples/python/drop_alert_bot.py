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
        f'{drop.get("sport")} · {drop.get("home")} v {drop.get("away")} · '
        f'{drop.get("sect")} {drop.get("outcome")} '
        f'{drop.get("from_price")} → {drop.get("to_price")}  (nvp={drop.get("nvp")})'
    )
