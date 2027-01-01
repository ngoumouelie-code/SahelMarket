"""Lightweight in-memory per-user sliding-window rate limiter to protect free AI quotas."""

from collections import defaultdict, deque
from threading import Lock
import time

from fastapi import HTTPException, status


class SlidingWindowRateLimiter:
    def __init__(self, window_seconds: int = 60) -> None:
        self._window = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, key: str, limit: int) -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            bucket = self._events[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Limite de requêtes IA atteinte. Patientez une minute avant de réessayer.",
                )
            bucket.append(now)


ai_rate_limiter = SlidingWindowRateLimiter(window_seconds=60)
