"""
database.py — storage layer for the India Tech News Scraper.

Two backends, chosen by the DATABASE_URL environment variable:

  * Postgres / Supabase  — DATABASE_URL starts with "postgres://" or "postgresql://".
                            Use the Supabase *transaction pooler* string (port 6543) when
                            running on Render / Vercel; prepared statements are disabled so
                            it works through the pooler.
  * SQLite (default)      — DATABASE_URL unset, or "sqlite:///path/to/file.db".
                            Falls back to backend/news.db next to this file.

The public function signatures are identical for both backends, so the rest of
the app (main.py, scheduler.py / pipeline.py) does not care which one is active.
"""

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

# ---------------------------------------------------------------------------
# Backend selection
# ---------------------------------------------------------------------------

_db_env = os.environ.get("DATABASE_URL", "").strip()

IS_POSTGRES = _db_env.startswith(("postgres://", "postgresql://"))

if IS_POSTGRES:
    import psycopg
    from psycopg_pool import ConnectionPool

    # Keep the pool small: on serverless / Render free tier there is one process,
    # and the Supabase shared pooler is doing the real multiplexing.
    _pool = ConnectionPool(
        conninfo=_db_env,
        min_size=1,
        max_size=int(os.environ.get("DB_POOL_SIZE", "3")),
        # prepare_threshold=None disables server-side prepared statements, which
        # Supabase's shared pooler does not support in transaction mode.
        kwargs={"prepare_threshold": None},
        open=False,
    )
    DB_PATH = None
else:
    if _db_env.startswith("sqlite:///"):
        DB_PATH = _db_env[len("sqlite:///"):]
    elif _db_env:
        DB_PATH = _db_env
    elif os.environ.get("VERCEL"):
        # Vercel's file system is read-only except /tmp (ephemeral!)
        DB_PATH = "/tmp/news.db"
    else:
        DB_PATH = os.path.join(os.path.dirname(__file__), "news.db")


def backend_name() -> str:
    return "postgres" if IS_POSTGRES else f"sqlite ({DB_PATH})"


def close_db():
    """Release pooled Postgres connections. Safe to call for either backend."""
    if IS_POSTGRES and not _pool.closed:
        _pool.close()


if IS_POSTGRES:
    import atexit
    atexit.register(close_db)


@contextmanager
def get_connection():
    """Yield a DB-API connection. Commits on clean exit, rolls back on error."""
    if IS_POSTGRES:
        if _pool.closed:
            _pool.open()
        with _pool.connection() as conn:
            yield conn
    else:
        conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()


def _q(sql: str) -> str:
    """Translate %s placeholders to ? for sqlite. Queries are written for Postgres."""
    return sql if IS_POSTGRES else sql.replace("%s", "?")


SELECT_COLS = (
    "id, title, url, source, date, image_url, "
    "summary_what, summary_why_how, summary_conclusion, scraped_at"
)

# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------

_PG_SCHEMA = """
CREATE TABLE IF NOT EXISTS articles (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title               TEXT NOT NULL,
    url                 TEXT UNIQUE NOT NULL,
    source              TEXT,
    date                TEXT,
    image_url           TEXT,
    summary_what        TEXT,
    summary_why_how     TEXT,
    summary_conclusion  TEXT,
    scraped_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS articles_scraped_at_idx ON articles (scraped_at DESC);
CREATE INDEX IF NOT EXISTS articles_source_idx     ON articles (source);
-- The backend connects as the table owner, which bypasses RLS. Enabling RLS
-- with no policies means the Data API (anon / authenticated) sees nothing,
-- which is what we want: this table is only served through FastAPI.
ALTER TABLE articles ENABLE ROW LEVEL SECURITY;
"""

_SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS articles (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    title               TEXT NOT NULL,
    url                 TEXT UNIQUE NOT NULL,
    source              TEXT,
    date                TEXT,
    image_url           TEXT,
    summary_what        TEXT,
    summary_why_how     TEXT,
    summary_conclusion  TEXT,
    scraped_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""


def init_db():
    """Create table/indexes if they don't exist."""
    try:
        with get_connection() as conn:
            cur = conn.cursor()
            if IS_POSTGRES:
                cur.execute(_PG_SCHEMA)
            else:
                cur.executescript(_SQLITE_SCHEMA)
        print(f"[DB] Ready — backend: {backend_name()}")
    except Exception as e:
        print(f"[DB ERROR] Failed to init DB: {e}")


# ---------------------------------------------------------------------------
# Writes
# ---------------------------------------------------------------------------

def article_exists(url: str) -> bool:
    """Returns True if an article with that URL already exists in the DB."""
    try:
        with get_connection() as conn:
            cur = conn.cursor()
            cur.execute(_q("SELECT 1 FROM articles WHERE url = %s"), (url,))
            return cur.fetchone() is not None
    except Exception as e:
        print(f"[DB ERROR] Failed to check if article exists: {e}")
        return False


def save_article(article: dict):
    """Inserts a new article. If URL already exists, skip silently."""
    try:
        summary = article.get("summary_data") or {}
        params = (
            article.get("title", ""),
            article.get("url", ""),
            article.get("source", ""),
            article.get("date", ""),
            article.get("image_url", ""),
            summary.get("what", ""),
            summary.get("why_how", ""),
            summary.get("conclusion", ""),
        )
        cols = "(title, url, source, date, image_url, summary_what, summary_why_how, summary_conclusion)"
        if IS_POSTGRES:
            sql = f"INSERT INTO articles {cols} VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (url) DO NOTHING"
        else:
            sql = f"INSERT OR IGNORE INTO articles {cols} VALUES (?,?,?,?,?,?,?,?)"
        with get_connection() as conn:
            conn.cursor().execute(sql, params)
    except Exception as e:
        print(f"[DB ERROR] Failed to save article: {e}")


# ---------------------------------------------------------------------------
# Reads
# ---------------------------------------------------------------------------

def _iso_utc(value) -> str | None:
    """Normalise scraped_at to an ISO-8601 UTC string ending in Z."""
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    s = str(value)
    return s if s.endswith("Z") else s + "Z"


def row_to_dict(row) -> dict:
    return {
        "id": row[0],
        "title": row[1],
        "url": row[2],
        "source": row[3],
        "date": row[4],
        "image_url": row[5],
        "summary": {
            "what": row[6],
            "why_how": row[7],
            "conclusion": row[8],
        },
        "scraped_at": _iso_utc(row[9]),
    }


def _fetch(sql: str, params: tuple = ()) -> list[dict]:
    try:
        with get_connection() as conn:
            cur = conn.cursor()
            cur.execute(_q(sql), params)
            return [row_to_dict(r) for r in cur.fetchall()]
    except Exception as e:
        print(f"[DB ERROR] Query failed: {e}")
        return []


def get_all_articles(limit: int = 200) -> list[dict]:
    """Most recent articles ordered by scraped_at DESC."""
    return _fetch(
        f"SELECT {SELECT_COLS} FROM articles ORDER BY scraped_at DESC LIMIT %s",
        (limit,),
    )


def get_today_articles() -> list[dict]:
    """Articles scraped today (UTC)."""
    if IS_POSTGRES:
        sql = (
            f"SELECT {SELECT_COLS} FROM articles "
            "WHERE scraped_at >= date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc' "
            "ORDER BY scraped_at DESC"
        )
        return _fetch(sql)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sql = (
        f"SELECT {SELECT_COLS} FROM articles "
        "WHERE date(scraped_at) = date('now') OR scraped_at LIKE %s "
        "ORDER BY scraped_at DESC"
    )
    return _fetch(sql, (f"{today}%",))


def get_articles_by_source(source: str) -> list[dict]:
    """Articles filtered by newspaper display name."""
    return _fetch(
        f"SELECT {SELECT_COLS} FROM articles WHERE source = %s ORDER BY scraped_at DESC",
        (source,),
    )


RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "14"))


def purge_old_articles(days: int = RETENTION_DAYS) -> int:
    """Delete articles scraped more than `days` ago. Returns number of rows removed."""
    try:
        with get_connection() as conn:
            cur = conn.cursor()
            if IS_POSTGRES:
                cur.execute(
                    "DELETE FROM articles WHERE scraped_at < now() - make_interval(days => %s)",
                    (days,),
                )
            else:
                cur.execute(
                    "DELETE FROM articles WHERE scraped_at < datetime('now', ?)",
                    (f"-{days} days",),
                )
            removed = cur.rowcount or 0
        if removed:
            print(f"[DB] Purged {removed} articles older than {days} days")
        return removed
    except Exception as e:
        print(f"[DB ERROR] Purge failed: {e}")
        return 0


def count_articles() -> int:
    try:
        with get_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) FROM articles")
            return int(cur.fetchone()[0])
    except Exception as e:
        print(f"[DB ERROR] Count failed: {e}")
        return 0
