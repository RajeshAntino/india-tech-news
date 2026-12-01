"""
Analytics India Magazine — RSS Scraper

AIM's own WordPress feed (/feed) is broken behind Cloudflare and returns HTML
instead of XML, so we source its articles via Google News RSS scoped to the
site. Google appends a " - Analytics India Magazine" suffix to each headline,
which we strip below.
"""

import feedparser
from .utils import process_feed

RSS_URLS = [
    "https://news.google.com/rss/search?q=site:analyticsindiamag.com+when:7d&hl=en-IN&gl=IN&ceid=IN:en"
]
SOURCE_NAME = "Analytics India Magazine"

# Generic landing/section pages Google News sometimes returns instead of articles.
# Matched as case-insensitive substrings against the cleaned title.
_SKIP_SUBSTRINGS = (
    "analytics india magazine",
    "ai & data science news",
    "ai & data science media platform",
)


async def scrape() -> list[dict]:
    all_articles = []
    seen_urls = set()

    for url in RSS_URLS:
        try:
            import urllib.request
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            response = urllib.request.urlopen(req, timeout=10).read()
            feed = feedparser.parse(response)

            articles = process_feed(feed, SOURCE_NAME, max_items=20, strict_filter=True, year_filter="2026")

            for article in articles:
                # Strip the " - Analytics India Magazine" publisher suffix Google appends.
                title = article.get("title", "")
                if " - " in title:
                    title = title.rsplit(" - ", 1)[0].strip()
                    article["title"] = title

                # Skip generic landing pages and empty titles.
                lowered = title.lower()
                if not title or any(s in lowered for s in _SKIP_SUBSTRINGS):
                    continue

                if article["url"] not in seen_urls:
                    seen_urls.add(article["url"])
                    all_articles.append(article)
        except Exception as e:
            print(f"[{SOURCE_NAME}] Error fetching feed {url}: {e}")

    return all_articles[:20]
