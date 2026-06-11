"""Offline unit tests for the pinnapi client (no network). Run:
    python -m unittest discover -s tests -v
"""
import io
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pinnapi import AuthError, Client, PinnapiError, RateLimitError, SPORTS  # noqa: E402
from pinnapi.client import _iter_sse  # noqa: E402


class FakeResponse:
    def __init__(self, status_code=200, payload=None, lines=None):
        self.status_code = status_code
        self._payload = payload
        self._lines = lines or []

    def json(self):
        if self._payload is None:
            raise ValueError("no json")
        return self._payload

    def iter_lines(self, decode_unicode=True):
        return iter(self._lines)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeSession:
    def __init__(self, response):
        self.response = response
        self.calls = []

    def get(self, url, **kw):
        self.calls.append({"url": url, **kw})
        return self.response


def make(response):
    s = FakeSession(response)
    return Client("test-key", session=s), s


class TestRest(unittest.TestCase):
    def test_markets_builds_request(self):
        c, s = make(FakeResponse(200, {"events": []}))
        out = c.markets(sport_id=SPORTS["soccer"], event_type="prematch")
        self.assertEqual(out, {"events": []})
        call = s.calls[0]
        self.assertEqual(call["url"], "https://pinnapi.com/kit/v1/markets")
        self.assertEqual(call["params"], {"sport_id": 1, "event_type": "prematch"})
        self.assertEqual(call["headers"]["x-portal-apikey"], "test-key")

    def test_drops_filters_and_joins(self):
        c, s = make(FakeResponse(200, {"drops": []}))
        c.drops(mode="prematch", sport_id=2, min_drop_pct=4.5,
                markets=["money_line", "totals"], periods=[0, 1], live_only=True)
        p = s.calls[0]["params"]
        self.assertEqual(p["mode"], "prematch")
        self.assertEqual(p["markets"], "money_line,totals")
        self.assertEqual(p["periods"], "0,1")
        self.assertEqual(p["live"], "1")
        self.assertNotIn("max_age_sec", p)  # None params dropped

    def test_auth_error(self):
        c, _ = make(FakeResponse(401, {"error": "missing_key"}))
        with self.assertRaises(AuthError) as cm:
            c.markets(sport_id=1)
        self.assertEqual(cm.exception.status, 401)

    def test_rate_limit_error_with_retry_after(self):
        c, _ = make(FakeResponse(429, {"error": "rate_limited", "retry_after_ms": 750}))
        with self.assertRaises(RateLimitError) as cm:
            c.markets(sport_id=1)
        self.assertAlmostEqual(cm.exception.retry_after, 0.75)

    def test_generic_http_error(self):
        c, _ = make(FakeResponse(503, {"error": "prematch_disabled"}))
        with self.assertRaises(PinnapiError) as cm:
            c.drops(mode="prematch")
        self.assertEqual(cm.exception.status, 503)

    def test_requires_api_key(self):
        with self.assertRaises(ValueError):
            Client("")


class TestSse(unittest.TestCase):
    def test_parses_arrays_singles_and_skips_noise(self):
        lines = [
            ": heartbeat",
            "data: " + json.dumps([{"market": "a"}, {"market": "b"}]),
            "",
            "data: " + json.dumps({"market": "c"}),
            "",
            "data: not-json",
            "",
        ]
        out = list(_iter_sse(FakeResponse(lines=lines)))
        self.assertEqual(out, [[{"market": "a"}, {"market": "b"}], {"market": "c"}])

    def test_stream_drops_yields_flat_dicts(self):
        lines = [
            "data: " + json.dumps([{"market": "x", "drop_pct": 6.1}]),
            "",
            "data: " + json.dumps({"market": "y", "drop_pct": 5.0}),
            "",
        ]
        c, s = make(FakeResponse(200, lines=lines))
        got = []
        for d in c.stream_drops(min_drop=5, reconnect=False):
            got.append(d["market"])
        self.assertEqual(got, ["x", "y"])
        call = s.calls[0]
        self.assertEqual(call["url"], "https://pinnapi.com/odds-drop")
        self.assertEqual(call["params"], {"key": "test-key", "min_drop": 5})
        self.assertTrue(call["stream"])

    def test_stream_error_frame_raises(self):
        lines = ["data: " + json.dumps({"type": "error", "message": "plan lacks SSE"}), ""]
        c, _ = make(FakeResponse(200, lines=lines))
        with self.assertRaises(AuthError):
            list(c.stream_drops(reconnect=False))

    def test_prematch_path_and_recheck(self):
        c, s = make(FakeResponse(200, lines=[]))
        list(c.stream_drops(mode="prematch", min_drop=3, recheck=10, reconnect=False))
        call = s.calls[0]
        self.assertEqual(call["url"], "https://pinnapi.com/odds-drop-prematch")
        self.assertEqual(call["params"]["recheck"], 10)


if __name__ == "__main__":
    unittest.main()
