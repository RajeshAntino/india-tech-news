"""
migrate_sqlite_to_postgres.py — one-off copy of the local SQLite data into Supabase.

Usage (from backend/, with DATABASE_URL pointing at Supabase):

    DATABASE_URL="postgresql://..." python migrate_sqlite_to_postgres.py [path/to/news.db]

Idempotent: rows whose URL already exists in Postgres are skipped.
Original scraped_at timestamps (stored by SQLite as naive UTC) are preserved.
"""

import os
import sqlite3
import sys

import psycopg

SQLITE_PATH = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "news.db")
PG_URL = os.environ.get("DATABASE_URL", "")

if not PG_URL.startswith(("postgres://", "postgresql://")):
    sys.exit("DATABASE_URL must be a postgres:// connection string (use the Supabase pooler string).")
if not os.path.exists(SQLITE_PATH):
    sys.exit(f"SQLite file not found: {SQLITE_PATH}")

# Make sure the target table exists (reuses the app's schema definition).
os.environ["DATABASE_URL"] = PG_URL
import database  # noqa: E402

database.init_db()

src = sqlite3.connect(SQLITE_PATH)
rows = src.execute(
    "SELECT title, url, source, date, image_url, summary_what, summary_why_how, "
    "summary_conclusion, scraped_at FROM articles ORDER BY id"
).fetchall()
print(f"[Migrate] Read {len(rows)} rows from {SQLITE_PATH}")

INSERT = """
INSERT INTO articles
    (title, url, source, date, image_url, summary_what, summary_why_how, summary_conclusion, scraped_at)
VALUES
    (%s, %s, %s, %s, %s, %s, %s, %s, (%s::timestamp AT TIME ZONE 'utc'))
ON CONFLICT (url) DO NOTHING
"""

inserted = 0
with psycopg.connect(PG_URL, prepare_threshold=None) as conn:
    with conn.cursor() as cur:
        before = cur.execute("SELECT COUNT(*) FROM articles").fetchone()[0]
        BATCH = 200
        for i in range(0, len(rows), BATCH):
            cur.executemany(INSERT, rows[i:i + BATCH])
            conn.commit()
            print(f"[Migrate] {min(i + BATCH, len(rows))}/{len(rows)} processed")
        after = cur.execute("SELECT COUNT(*) FROM articles").fetchone()[0]
        inserted = after - before

print(f"[Migrate] Done. Inserted {inserted} new rows; Postgres now holds {after} articles.")
