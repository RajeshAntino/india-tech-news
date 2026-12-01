# Knowledge Transfer — India Tech News Scraper

> A full-stack, self-hosted news aggregation platform. It scrapes technology,
> startup, and business news from 7 major Indian publications via their RSS
> feeds, summarizes each new article with an LLM (Groq / Llama 3.1), stores it
> in SQLite, surfaces it in a React UI, and emails a daily HTML digest.

**Audience:** any engineer taking over or extending this project.
**Last updated:** 2026-06-16

---

## 1. System at a glance

| Layer | Technology |
|---|---|
| Backend API | FastAPI (Python 3.13), Uvicorn |
| Scheduling | APScheduler (`AsyncIOScheduler`) — local cron |
| Scraping | `feedparser` + `urllib` over RSS, `httpx`, `BeautifulSoup`, `trafilatura` |
| Summarization | Groq SDK (`AsyncGroq`), model `llama-3.1-8b-instant` |
| Storage | SQLite (`news.db`, stdlib `sqlite3`) |
| Email | `smtplib` over Gmail SMTP SSL (port 465) |
| Frontend | React 18 (Create React App / `react-scripts`), Framer Motion, Tailwind utility classes, `react-hot-toast`, `lucide-react` |
| Deployment | Vercel (`@vercel/python`) with Vercel Cron |

### Data flow

```
            ┌─────────────────────────── DAILY @ 07:00 IST (APScheduler) ──────────────────────────┐
            │                          or POST /api/scrape/manual (UI button)                       │
            ▼                                                                                        │
  7 RSS scrapers ──► orchestrator.scrape_all() ──► dedupe by headline ──► for each NEW url:         │
  (toi, hindu, ht,        (asyncio.gather,            (token overlap         ├─ summarize() → Groq   │
   et, ie, inc42,          concurrent)                 ≥ 0.55)               ├─ save_article() → DB  │
   lapaas)                                                                   └─ collect new[]        │
                                                                                     │               │
                                                                                     ▼               │
                                                                        send_digest_email() ─────────┘
                                                                          (Gmail SMTP, top 30)

  React UI  ──GET /api/articles, /api/articles/today, /api/status──►  FastAPI  ──►  SQLite
            (CRA dev proxy → :8000 in dev; same origin on Vercel)
```

---

## 2. Repository structure

```
india-tech-news-scraper/
├── README.md
├── KNOWLEDGE_TRANSFER.md          ← this file
├── backend/
│   ├── main.py                    FastAPI app: routes, lifespan, CORS, error handler
│   ├── run.py                     Local launcher (uvicorn, reload, port 8000)
│   ├── scheduler.py               APScheduler job + the core pipeline (run_pipeline_job)
│   ├── database.py                SQLite schema + all queries
│   ├── summarizer.py              Groq summarization + article-text extraction
│   ├── emailer.py                 HTML digest builder + Gmail SMTP send
│   ├── requirements.txt           Python deps (⚠ see §8 — incomplete)
│   ├── vercel.json                Vercel build + cron config
│   ├── news.db                    SQLite database (gitignored in prod, local file here)
│   ├── .env                       Secrets (gitignored) — GROQ_API_KEY, GMAIL_*, RECIPIENT_EMAIL
│   ├── .env.example               Template
│   └── scrapers/
│       ├── orchestrator.py        Registry of sources, scrape_source/scrape_all, dedupe
│       ├── utils.py               Shared RSS-entry parsing, image/date extraction, filters
│       ├── toi.py                 Times of India   (3 feeds: Tech, Tech-alt, Business)
│       ├── thehindu.py            The Hindu
│       ├── hindustantimes.py      Hindustan Times
│       ├── economictimes.py       Economic Times
│       ├── indianexpress.py       Indian Express
│       ├── inc42.py               Inc42
│       └── lapaas.py              Lapaas Voice
└── frontend/
    ├── package.json               CRA scripts + "proxy": "http://127.0.0.1:8000"
    └── src/
        ├── index.js               React entrypoint
        ├── App.jsx                Main app: state, filters, fetch, layout
        ├── index.css              Theme variables, animations
        └── components/
            ├── ArticleCard.jsx     Grid card (clickable, opens detail)
            ├── ArticleDetail.jsx   Full-screen detail / single-view reader
            ├── FilterBar.jsx       Source/domain/date/search/view + Manual Scrape button
            ├── SourceSection.jsx
            ├── LoadingSpinner.jsx
            └── ui/                 badge.jsx, button.jsx, card.jsx (shadcn-style primitives)
```

---

## 3. Backend deep-dive

### 3.1 `main.py` — the API surface
- Loads `.env` via `load_dotenv()` **before** importing app modules (order matters — `summarizer.py` reads `GROQ_API_KEY` at import time).
- **Lifespan**: on startup `init_db()`; if **not** running on Vercel (`VERCEL` env unset) it also starts APScheduler. Vercel is stateless/serverless, so on Vercel the cron is driven externally by `vercel.json` hitting `/api/scrape/cron` instead.
- CORS is wide open (`allow_origins=["*"]`).
- Global exception handler returns `{success: false, error, message}` with HTTP 500.

**Endpoints**

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Liveness — `{"status":"ok"}` |
| `GET /api/status` | Cron status: `last_run` (always "Unknown", see §8), `next_run`, `total_articles_in_db`, `articles_today` |
| `GET /api/articles` | All articles (most recent first, default limit 200) |
| `GET /api/articles/today` | Only today's articles |
| `GET /api/articles/source/{source_name}` | Filter by source **display name** (e.g. "Times of India") |
| `POST /api/scrape/manual` | Run the full pipeline now; emails top-30 even if nothing new |
| `GET /api/scrape/cron` | Same pipeline, triggered by Vercel Cron; optional `CRON_SECRET` bearer auth |
| `GET /api/scrape/{toi,thehindu,...,all}` | **Legacy** live scrape (returns articles, does NOT write to DB) |
| `POST /api/summarize` | Ad-hoc summarize `{url,title,summary}` |
| `POST /api/article/text` | Extract full article text from a URL (trafilatura) |

### 3.2 `scrapers/` — fetching & normalizing
- **`orchestrator.py`** holds the `SCRAPERS` registry: `(display_name, key, module)`. Each module exposes an `async scrape() -> list[dict]`.
  - `scrape_all()` runs all 7 concurrently with `asyncio.gather(..., return_exceptions=True)` — one source failing does not abort the rest.
  - **Dedupe**: headline token-overlap (Jaccard-style on `min` set size, threshold **0.55**, stopwords removed) merges the same breaking story across papers.
  - Results sorted by `date` desc.
- **Per-source module** (e.g. `toi.py`): defines `RSS_URLS` + `SOURCE_NAME`, fetches each feed with a `Mozilla/5.0` User-Agent via `urllib.request.urlopen`, parses with `feedparser`, then `utils.process_feed(...)`.
- **`utils.py`**: `parse_entry()` standardizes each entry into
  `{title, summary, url, source, date, image_url}`. `process_feed()` applies a
  **year filter** (`"2026"` must appear in the date string) and a `max_items` cap.
  Image extraction tries `media_content` → `media_thumbnail` → enclosures → `<img>` in summary HTML.

> **Article dict shape** (pre-summary): `title, summary, url, source, date, image_url`.

### 3.3 `summarizer.py` — LLM summaries
- `summarize(url, title, summary_text)`:
  1. `fetch_article_text(url)` — `httpx` GET → `trafilatura.extract()` (falls back to `<p>` scraping). Cleans nav/cookie/paywall noise.
  2. Builds context: always title; uses the RSS excerpt if it's >40 chars, otherwise the fetched website text (capped at 1500 chars).
  3. Calls Groq `llama-3.1-8b-instant`, `max_tokens=300`, `temperature=0.15`, with a strict 3-section prompt.
  4. `parse_summary()` regex-parses the model output into `{what, why_how, conclusion}`.
- Returns a **fallback dict** (`{what:"Unavailable", why_how:"Groq error", conclusion:""}`) if no key or the API errors — the pipeline never crashes on a bad summary.

### 3.4 `database.py` — storage
- DB path: `/tmp/news.db` on Vercel (read-only FS except `/tmp`), else `backend/news.db`.
- Single table `articles`:

| Column | Notes |
|---|---|
| `id` | PK autoincrement |
| `title`, `url`, `source`, `date`, `image_url` | `url` is **UNIQUE** — natural dedupe key |
| `summary_what`, `summary_why_how`, `summary_conclusion` | flattened summary |
| `scraped_at` | `TIMESTAMP DEFAULT CURRENT_TIMESTAMP` |

- `save_article()` uses `INSERT OR IGNORE` (dup URLs silently skipped). It reads the summary from `article["summary_data"]` (set by the pipeline).
- `row_to_dict()` re-nests the summary as `{summary: {what, why_how, conclusion}}` for the API, and normalizes `scraped_at` to end with `Z` (UTC).
- `article_exists(url)` is the dedupe gate before summarizing (saves Groq quota).

### 3.5 `scheduler.py` — the pipeline
`run_pipeline_job(is_manual=False)`:
1. `scrape_all()` → list of (deduped) articles.
2. For each: skip if `article_exists(url)`; else `summarize()`, attach as `summary_data`, `save_article()`, collect into `new_articles`.
3. Email: if there are new articles, send them. If `is_manual` and none are new, send the **top 30 of today** instead (so the button always produces a visible email). Pure cron with nothing new sends nothing.
- Job registered as `daily_news_pipeline`, `CronTrigger(hour=7, minute=0, timezone="Asia/Kolkata")`.

### 3.6 `emailer.py` — digest
- Reads `GMAIL_SENDER`, `GMAIL_APP_PASSWORD`, `RECIPIENT_EMAIL`; **no-ops with a log line if any are missing** (the current state — only `GROQ_API_KEY` is set).
- Builds an HTML email: source breakdown + top-30 article cards (What / Why-How bullets / Conclusion / link). Sends via `smtplib.SMTP_SSL('smtp.gmail.com', 465)`.
- Requires a Gmail **App Password** (not the account password) — needs 2-Step Verification enabled.

---

## 4. Frontend deep-dive (`App.jsx`)

- **State**: `articles`, `status`, filters (`globalSearch`, `dateFilter`, `activeSource`, `activeDomain`), `viewMode` (`grid` | single), `darkMode`, `selectedArticle`.
- **Data fetch**: on mount, `fetchArticles('today')` + `fetchStatus()`. All requests use **relative `/api/...`** paths — in dev the CRA `proxy` field forwards them to `:8000`; on Vercel the API is same-origin.
- **Client-side filtering** (`filteredArticles`, `useMemo`): date window (today/yesterday/last7days/all), source (matched by display **label**), domain (keyword match over title+summary — `tech`, `ai`, `startups`, `economy`), and free-text search.
- **Manual scrape**: `POST /api/scrape/manual`, wrapped in a `toast.promise`, then refetches status + articles.
- **Presentation**: animated counter, marquee news ticker, "Live" indicator, skeleton loaders, dark/light theming via CSS vars, Framer Motion staggered grid. Cards are fully clickable → open `ArticleDetail`.
- `SOURCES` (7, each with a brand color) and `DOMAINS` (4 keyword buckets) are defined at the top of `App.jsx`.

---

## 5. Configuration & secrets

`backend/.env` (gitignored):

| Var | Required for | Notes |
|---|---|---|
| `GROQ_API_KEY` | Summarization | **Set.** Without it, summaries fall back to "Unavailable". |
| `GMAIL_SENDER` | Email digest | Currently blank → email no-ops |
| `GMAIL_APP_PASSWORD` | Email digest | Gmail **App Password**, not login password |
| `RECIPIENT_EMAIL` | Email digest | Where the digest is sent |
| `VERCEL` | Runtime branch | Set automatically by Vercel; toggles `/tmp` DB + disables APScheduler |
| `CRON_SECRET` | Cron auth (optional) | If set, `/api/scrape/cron` requires `Authorization: Bearer <secret>` |

---

## 6. Running locally

**Backend**
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pip install trafilatura certifi          # ⚠ trafilatura is imported but missing from requirements.txt
# macOS only: feedparser/urllib have no CA bundle → SSL_CERTIFICATE_VERIFY_FAILED on every feed
export SSL_CERT_FILE="$(python -c 'import certifi; print(certifi.where())')"
python run.py                            # → http://127.0.0.1:8000  (/docs for Swagger)
```

**Frontend**
```bash
cd frontend
npm install
PORT=3009 npm start                      # 3000–3003 are often taken by other local apps
# → http://localhost:3009 ; /api proxies to :8000
```

Populate data without waiting for 7 AM: click **Manual Scrape** in the UI, or
`curl -X POST http://127.0.0.1:8000/api/scrape/manual`.

> Verified 2026-06-16: with the two fixes above, a manual scrape pulled ~68
> articles across all 7 sources with Groq summaries. Without `SSL_CERT_FILE`,
> every feed fails and the pipeline reports "success" with 0 articles.

---

## 7. Deployment (Vercel)

- `vercel.json` builds `main.py` with `@vercel/python` and routes everything to it.
- **Cron**: `"schedule": "30 1 * * *"` (01:30 UTC = **07:00 IST**) hits `/api/scrape/cron`.
- On Vercel, APScheduler is disabled (serverless has no long-lived process); the platform cron is the trigger.
- DB lives in `/tmp` and is **ephemeral** — it does not persist across serverless invocations/cold starts. For durable storage on Vercel, migrate to a hosted DB (see §8).

---

## 8. Known issues / gotchas / tech debt

1. **`trafilatura` missing from `requirements.txt`** — it's imported in `summarizer.py`; a clean install crashes on startup until installed manually. _Fix: add it (and `certifi`)._
2. **macOS SSL** — `feedparser`/`urllib` use the system default SSL context, which has no CA bundle on the Python.org framework build → all feeds fail. _Fix: set `SSL_CERT_FILE` from `certifi`, or bake it into the code at startup._
3. **Ephemeral DB on Vercel** — `/tmp/news.db` resets on cold start. The UI on prod may appear empty. _Fix: use Postgres/Turso/Supabase for real persistence._
4. **`status.last_run` is always "Unknown"** — APScheduler has no jobstore, so last-run time isn't tracked (acknowledged in a code comment). The UI shows "Just now" as a cosmetic stand-in.
5. **Email summary-shape mismatch** — `scheduler.py` attaches the summary as `summary_data`, but `emailer.py` reads `a.get("summary", {})`. For freshly-scraped `new_articles`, `summary` is still the RSS **string** excerpt, so `.get("what")` would raise. It only works for DB-loaded dicts (the manual top-30 path). Currently masked because email is unconfigured. _Worth fixing before enabling email._
6. **Year filter is hardcoded** to `"2026"` in `utils.process_feed` — articles dated outside 2026 are dropped. Will need updating each year (or switch to a relative window).
7. **README says Vite + 5 sources**; it's actually **Create React App** and **7 sources**. Treat this KT + code as the source of truth.
8. **Secrets** — a real `GROQ_API_KEY` currently sits in `backend/.env`. Ensure `.env` stays gitignored; rotate the key if it has ever been committed.

---

## 9. Common tasks (cheat sheet)

- **Add a news source**: create `scrapers/<name>.py` with `RSS_URLS`, `SOURCE_NAME`, and `async scrape()`; register it in `orchestrator.SCRAPERS`; add it to `SOURCES` in `App.jsx` (key/label/color).
- **Change the schedule**: edit `CRON_HOUR`/`CRON_MINUTE` in `scheduler.py` (local) **and** the `crons.schedule` in `vercel.json` (prod).
- **Change the summary model/prompt**: `MODEL_NAME` / `SUMMARY_PROMPT` in `summarizer.py`. If you change the section format, update `parse_summary()` too.
- **Tune dedupe aggressiveness**: `threshold` in `orchestrator.is_duplicate` (lower = more merging).
- **Inspect the DB**: `sqlite3 backend/news.db "SELECT source, count(*) FROM articles GROUP BY source;"`
- **Enable email**: fill the 3 `GMAIL_*`/`RECIPIENT_EMAIL` vars; fix issue #5 first.
