"""Diagram sources: Google Images through SerpAPI (as in v1) and openly licensed files from Wikimedia Commons."""
from __future__ import annotations

import html
import os
import re
from urllib.parse import urlsplit

import httpx

SERP_API_KEY = os.environ.get("SERP_API_KEY", "")
UA = "LumenStudyBot/2.0 (https://edu.anirudhr.tech; educational diagram finder)"
TIMEOUT = httpx.Timeout(15.0, connect=6.0)
LANG_SUFFIX = re.compile(r"[-_ (]([a-z]{2}(?:-[a-z]{2,4})?)\)?$", re.I)


def _strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


async def google_images(query: str, n: int = 10) -> list[dict]:
    if not SERP_API_KEY:
        return []
    params = {"engine": "google_images", "q": query, "safe": "active", "api_key": SERP_API_KEY, "hl": "en"}
    async with httpx.AsyncClient(timeout=TIMEOUT) as c:
        r = await c.get("https://serpapi.com/search.json", params=params)
        r.raise_for_status()
        data = r.json()
    out = []
    for it in data.get("images_results", [])[: n * 2]:
        full, thumb = it.get("original"), it.get("thumbnail")
        if not (full and thumb) or not full.startswith("https://"):
            continue
        out.append({
            "src": "web", "full": full, "thumb": thumb, "title": it.get("title", ""),
            "page": it.get("link", ""), "site": it.get("source") or urlsplit(it.get("link", "")).hostname or "",
            "w": it.get("original_width"), "h": it.get("original_height"), "license": None,
        })
        if len(out) >= n:
            break
    return out


async def commons(query: str, n: int = 10) -> list[dict]:
    params = {
        "action": "query", "format": "json", "formatversion": "2", "generator": "search",
        "gsrsearch": f"{query} diagram filetype:bitmap|drawing", "gsrnamespace": "6", "gsrlimit": str(n * 2),
        "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": "640",
        "iiextmetadatafilter": "LicenseShortName|Artist|ImageDescription",
    }
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": UA}) as c:
        r = await c.get("https://commons.wikimedia.org/w/api.php", params=params)
        r.raise_for_status()
        pages = r.json().get("query", {}).get("pages", [])
    def foreign(title: str) -> bool:
        # Commons titles often end in a language code ("Water cycle-vi.svg"); prefer English or unmarked ones
        m = LANG_SUFFIX.search(re.sub(r"\.\w+$", "", title))
        return bool(m) and m.group(1).lower() not in ("en", "en-us", "en-gb")

    pages.sort(key=lambda p: (foreign(p.get("title", "")), p.get("index", 999)))
    out = []
    for p in pages:
        ii = (p.get("imageinfo") or [{}])[0]
        if not ii.get("thumburl"):
            continue
        meta = ii.get("extmetadata", {})
        title = re.sub(r"^File:|\.\w+$", "", p.get("title", "")).replace("_", " ")
        out.append({
            "src": "commons", "full": ii.get("url"), "thumb": ii["thumburl"], "title": title,
            "page": ii.get("descriptionurl", ""), "site": "Wikimedia Commons",
            "w": ii.get("width"), "h": ii.get("height"),
            "license": _strip_tags(meta.get("LicenseShortName", {}).get("value", "")) or None,
            "author": _strip_tags(meta.get("Artist", {}).get("value", ""))[:80] or None,
        })
        if len(out) >= n:
            break
    return out
