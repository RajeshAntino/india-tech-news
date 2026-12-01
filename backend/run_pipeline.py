"""
run_pipeline.py — run the scrape → summarize → store pipeline once and exit.

Used by the GitHub Actions schedule (.github/workflows/scrape.yml) and handy for
a one-off local run:

    cd backend && python run_pipeline.py

Reads GROQ_API_KEY, GROQ_MODEL, DATABASE_URL and RETENTION_DAYS from the
environment (or backend/.env when present).
"""

import asyncio
import os
import sys

from dotenv import load_dotenv

load_dotenv()

# feedparser/urllib need a CA bundle on some Python builds (notably macOS).
try:
    import certifi
    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
except ImportError:
    pass

from scheduler import run_pipeline_job  # noqa: E402  (after load_dotenv)
from database import count_articles, backend_name, close_db  # noqa: E402


def main() -> int:
    if not os.environ.get("GROQ_API_KEY"):
        print("[run_pipeline] GROQ_API_KEY is not set; summaries would be empty. Aborting.")
        return 2
    print(f"[run_pipeline] Storage backend: {backend_name()}")
    before = count_articles()
    asyncio.run(run_pipeline_job(is_manual=False))
    after = count_articles()
    close_db()
    print(f"[run_pipeline] Articles in DB: {before} -> {after}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
