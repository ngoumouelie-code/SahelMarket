from collections.abc import Iterator
from contextlib import contextmanager
from threading import Lock

import psycopg
from psycopg.rows import dict_row

from .config import get_settings

try:
    from psycopg_pool import ConnectionPool
except ImportError:  # pragma: no cover - fallback when pool extra is unavailable
    ConnectionPool = None  # type: ignore[assignment]

_pool: "ConnectionPool | None" = None
_pool_lock = Lock()


def _get_pool() -> "ConnectionPool | None":
    global _pool
    if ConnectionPool is None:
        return None
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                settings = get_settings()
                _pool = ConnectionPool(
                    conninfo=settings.database_url,
                    min_size=settings.db_pool_min_size,
                    max_size=settings.db_pool_max_size,
                    kwargs={"row_factory": dict_row},
                    open=True,
                )
    return _pool


def close_pool() -> None:
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.close()
            _pool = None


@contextmanager
def get_connection() -> Iterator[psycopg.Connection]:
    """Yield a PostgreSQL connection wrapped in a real transaction.

    Commits on normal exit and rolls back automatically if an exception is raised.
    """
    pool = _get_pool()
    if pool is not None:
        with pool.connection() as connection:
            with connection.transaction():
                yield connection
        return

    with psycopg.connect(get_settings().database_url, row_factory=dict_row) as connection:
        yield connection
