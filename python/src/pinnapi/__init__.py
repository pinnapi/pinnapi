"""pinnapi — real-time Pinnacle odds & drop alerts for Python.

>>> from pinnapi import Client
>>> api = Client("YOUR_KEY")
>>> events = api.markets(sport_id=1)        # live soccer
>>> for drop in api.stream_drops():         # real-time SSE drop alerts
...     print(drop)

Free trial key in seconds at https://pinnapi.com/ — docs: https://pinnapi.com/docs
"""

from .client import (
    SPORTS,
    AuthError,
    Client,
    PinnapiError,
    RateLimitError,
)

__version__ = "0.1.1"
__all__ = ["Client", "PinnapiError", "AuthError", "RateLimitError", "SPORTS", "__version__"]
