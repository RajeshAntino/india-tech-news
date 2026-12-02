# India Tech News

Daily digest of technology, startup and business news from 9 Indian publications,
summarized by an LLM and served at **https://briefbytes.in**.

Every morning at 07:00 IST a GitHub Actions job pulls the RSS feeds, de-duplicates
the stories, summarizes each new article with Groq, stores it in Supabase Postgres
and deletes anything older than 14 days. The React UI reads Supabase directly, so
there is no server to run or pay for.

```
GitHub Actions (cron 07:00 IST)                     GitHub Pages
┌───────────────────────────────────────┐           ┌──────────────────────┐
│ backend/run_pipeline.py               │           │ frontend/ (React)    │
│  RSS x9 → dedupe → Groq summary ─────┼─► Supabase ◄──── read-only REST   │
│  → purge > 14 days                    │  Postgres  │  briefbytes.in │
└───────────────────────────────────────┘           └──────────────────────┘
```

Sources: Times of India, The Hindu, Hindustan Times, Economic Times, Indian Express,
Inc42, Lapaas Voice, Analytics India Magazine, Entrackr.

## Repository layout

| Path | What it is |
|---|---|
| `backend/scrapers/` | One module per source + `orchestrator.py` (concurrency, dedupe) |
| `backend/summarizer.py` | Groq call and output parsing (`GROQ_MODEL`, default `openai/gpt-oss-20b`) |
| `backend/database.py` | Storage layer. Postgres when `DATABASE_URL` is set, SQLite otherwise |
| `backend/run_pipeline.py` | One-shot pipeline entry point used by the cron workflow |
| `backend/main.py` | Optional FastAPI server for local development (manual scrape, ad-hoc summaries) |
| `frontend/src/lib/api.js` | UI data layer: Supabase REST in production, FastAPI proxy locally |
| `.github/workflows/scrape.yml` | Daily pipeline (also runnable by hand via "Run workflow") |
| `.github/workflows/deploy-pages.yml` | Builds the UI and publishes it to GitHub Pages |

## Configuration

GitHub → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `DATABASE_URL` | Supabase **transaction pooler** string (port 6543) with password |
| Secret | `GROQ_API_KEY` | From https://console.groq.com/keys |
| Variable | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| Variable | `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable (public, read-only) key |
| Variable | `GROQ_MODEL` | optional, overrides the default model |
| Variable | `RETENTION_DAYS` | optional, default 14 |

The `articles` table has row-level security with a SELECT-only policy for the public
key, so the key embedded in the UI can read but never write.

## Running locally

```bash
# backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # fill GROQ_API_KEY and, optionally, DATABASE_URL
python run_pipeline.py          # one scrape → summarize → store run
python run.py                   # or start the API at http://127.0.0.1:8000 (/docs)

# frontend (talks to the local API through the CRA proxy)
cd frontend
npm install
PORT=3009 npm start
```

To preview the UI against production data instead of the local API:

```bash
REACT_APP_SUPABASE_URL=https://<ref>.supabase.co REACT_APP_SUPABASE_KEY=sb_publishable_... npm start
```

## On-demand refresh

Open the **Daily news pipeline** workflow on GitHub and click **Run workflow**, or:

```bash
gh workflow run scrape.yml
```

A run takes about 10 minutes for ~150 articles (summaries are sequential to stay
within Groq's free-tier rate limits).

## Common changes

- **Add a source:** create `backend/scrapers/<name>.py` with `RSS_URLS`, `SOURCE_NAME` and `async scrape()`, register it in `orchestrator.SCRAPERS`, and add it to `SOURCES` in `frontend/src/App.jsx`.
- **Change the schedule:** edit the cron lines in `.github/workflows/scrape.yml` (UTC; runs at 06:47 and 07:47 IST, the second being a backup in case GitHub drops the first).
- **Change the model:** set the `GROQ_MODEL` repository variable. Current models: https://console.groq.com/docs/models
- **Email digest:** `backend/emailer.py` still exists but is unused by the cron workflow. Set `GMAIL_SENDER`, `GMAIL_APP_PASSWORD`, `RECIPIENT_EMAIL` and run `scheduler.run_pipeline_job` if you want it.

See `KNOWLEDGE_TRANSFER.md` for the deeper technical walkthrough.
