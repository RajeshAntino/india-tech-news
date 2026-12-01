/**
 * Data layer for the UI.
 *
 * Two modes, picked at build time:
 *   - Supabase (production): REACT_APP_SUPABASE_URL + REACT_APP_SUPABASE_KEY are set.
 *     The UI reads the `articles` table directly through Supabase's REST API using the
 *     public (publishable) key. A row-level-security policy allows SELECT only, so this
 *     key cannot write anything.
 *   - Backend (local dev): env vars unset. Calls the FastAPI server through the CRA proxy
 *     at /api, which also enables the Manual Scrape button.
 */

const SUPABASE_URL = (process.env.REACT_APP_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.REACT_APP_SUPABASE_KEY || '';

export const USING_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);
/** True when a FastAPI backend is reachable (manual scrape, ad-hoc summarize). */
export const HAS_BACKEND = !USING_SUPABASE;

/** Where a manual run happens when there is no backend (GitHub Actions "Run workflow"). */
export const RUN_WORKFLOW_URL = process.env.REACT_APP_RUN_WORKFLOW_URL || '';

const COLUMNS =
  'id,title,url,source,date,image_url,summary_what,summary_why_how,summary_conclusion,scraped_at';

function startOfTodayUtcIso() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

async function sbFetch(path, extraHeaders = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      ...extraHeaders,
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res;
}

/** Re-nest the flat DB row into the shape the components expect. */
function rowToArticle(r) {
  return {
    id: r.id,
    title: r.title,
    url: r.url,
    source: r.source,
    date: r.date,
    image_url: r.image_url,
    summary: {
      what: r.summary_what,
      why_how: r.summary_why_how,
      conclusion: r.summary_conclusion,
    },
    scraped_at: r.scraped_at,
  };
}

/**
 * @param {'today'|'all'} filter
 * @returns {Promise<Array>} articles, newest first
 */
export async function fetchArticles(filter = 'today') {
  if (!USING_SUPABASE) {
    const endpoint = filter === 'today' ? '/api/articles/today' : '/api/articles';
    const data = await (await fetch(endpoint)).json();
    return data.success ? data.articles || [] : [];
  }
  let query = `articles?select=${COLUMNS}&order=scraped_at.desc&limit=1000`;
  if (filter === 'today') query += `&scraped_at=gte.${encodeURIComponent(startOfTodayUtcIso())}`;
  const rows = await (await sbFetch(query)).json();
  return rows.map(rowToArticle);
}

/**
 * @returns {Promise<{last_run:string,total_articles_in_db:number,articles_today:number}>}
 */
export async function fetchStatus() {
  if (!USING_SUPABASE) {
    const data = await (await fetch('/api/status')).json();
    return data.success ? data : null;
  }
  const countOf = async (q) => {
    const res = await sbFetch(`articles?select=id${q}`, { Prefer: 'count=exact', Range: '0-0' });
    const range = res.headers.get('content-range') || '';
    return parseInt(range.split('/')[1], 10) || 0;
  };
  const [total, today, latest] = await Promise.all([
    countOf(''),
    countOf(`&scraped_at=gte.${encodeURIComponent(startOfTodayUtcIso())}`),
    sbFetch('articles?select=scraped_at&order=scraped_at.desc&limit=1').then((r) => r.json()),
  ]);
  return {
    success: true,
    last_run: latest[0]?.scraped_at || 'Unknown',
    total_articles_in_db: total,
    articles_today: today,
    storage: 'supabase',
  };
}

/** Trigger the backend pipeline. Only valid when HAS_BACKEND. */
export async function triggerManualScrape() {
  if (!HAS_BACKEND) throw new Error('No backend available');
  const res = await fetch('/api/scrape/manual', { method: 'POST' });
  if (!res.ok) throw new Error(`Scrape failed: ${res.status}`);
  return res.json();
}

/** Ad-hoc summary for an article that has none. Only valid when HAS_BACKEND. */
export async function summarizeArticle({ url, title }) {
  if (!HAS_BACKEND) throw new Error('No backend available');
  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, title, summary: '' }),
  });
  return res.json();
}
