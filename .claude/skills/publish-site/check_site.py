#!/usr/bin/env python3
"""Check that a published site can be found by search engines and AI assistants.

    check_site.py HOST [--max-pages N] [--indexnow-key KEY]

Reads public pages only and submits nothing. Exits 1 if any check fails.
Stdlib only.
"""
import argparse
import json
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit

AGENT = "Mozilla/5.0 (compatible; site-check)"
# Search crawlers and the fetchers assistants use to read a page. Training
# crawlers (GPTBot, ClaudeBot) are a separate choice and don't affect search.
BOTS = ("Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User",
        "PerplexityBot", "Applebot")
# The group's shared key, public by design (docs/shared-ci.md in OCarroEletrico).
INDEXNOW_KEY = "5162276ff8f52857dee877725610e84e"
SM = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
XL = "{http://www.w3.org/1999/xhtml}link"
MAX_BYTES = 20_000_000

failures = 0


def report(level, msg):
    global failures
    failures += level == "FAIL"
    print(f"{level:4}  {msg}")


def check(ok, msg, level="FAIL"):
    report("ok" if ok else level, msg)
    return ok


def get(url):
    """(status, headers, body, final URL); status 0 when the request itself fails."""
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.headers, r.read(MAX_BYTES), r.url
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.headers, e.read(MAX_BYTES), e.url
        except OSError:
            return e.code, e.headers, b"", e.url
    except OSError as e:
        print(f"      {url}: {e}", file=sys.stderr)
        return 0, {}, b"", url


class Head(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.lang, self.title, self.canonical = "", "", ""
        self.meta, self.hreflang, self.jsonld, self.robots = {}, set(), [], []
        self._in = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "html":
            self.lang = a.get("lang", "")
        elif tag == "title" and not self.title:
            self._in = "title"
        elif tag == "meta":
            key = (a.get("name") or a.get("property") or "").lower()
            self.meta.setdefault(key, a.get("content", ""))
            if key in ("robots", "googlebot", "bingbot"):
                self.robots.append(a.get("content", "").lower())
        elif tag == "link":
            rel = a.get("rel", "").lower().split()
            if "canonical" in rel:
                self.canonical = a.get("href", "")
            if "alternate" in rel and a.get("hreflang"):
                self.hreflang.add(a["hreflang"].lower())
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in = "jsonld"
            self.jsonld.append("")

    def handle_endtag(self, tag):
        if tag in ("title", "script"):
            self._in = None

    def handle_data(self, data):
        if self._in == "title":
            self.title += data
        elif self._in == "jsonld":
            self.jsonld[-1] += data


def noindex(headers, head):
    """True if any robots meta tag (generic or Google/Bing) or X-Robots-Tag header excludes the page."""
    rules = head.robots + [(headers.get_all("X-Robots-Tag") if hasattr(headers, "get_all") else None) or []][0]
    words = {w.strip().split(":")[-1].strip() for r in rules for w in r.lower().split(",")}
    return bool(words & {"noindex", "none"})


class Robots:
    """robots.txt as Google and Bing read it (RFC 9309): the most specific user-agent group,
    * and $ in paths, and the longest matching rule wins, allow on a tie. urllib.robotparser
    ignores wildcards, so it would miss "Disallow: /*"."""

    def __init__(self, text):
        self.groups, agents, rules = {}, [], None
        for line in text.splitlines():
            field, _, value = line.split("#", 1)[0].partition(":")
            field, value = field.strip().lower(), value.strip()
            if field == "user-agent":
                if rules is not None:
                    agents, rules = [], None
                agents.append(value.lower())
            elif field in ("allow", "disallow") and agents:
                if rules is None:
                    rules = []
                    for a in agents:
                        self.groups.setdefault(a, []).append(rules)
                if value:
                    rules.append((field == "allow", value))

    def allowed(self, bot, path):
        bot = bot.lower()
        names = [a for a in self.groups if a != "*" and a in bot]
        key = max(names, key=len) if names else "*"
        best = (-1, True)
        for rules in self.groups.get(key, []):
            for allow, pattern in rules:
                rx = "".join(".*" if c == "*" else re.escape(c) for c in pattern.rstrip("$"))
                if re.match(rx + ("$" if pattern.endswith("$") else ""), path):
                    best = max(best, (len(pattern), allow))
        return best[1]


def check_robots(base):
    """The parsed robots.txt, or None when it isn't served."""
    status, _, body, _ = get(base + "robots.txt")
    if not check(status == 200, "robots.txt is served"):
        return None
    text = body.decode("utf-8", "replace")
    robots = Robots(text)
    blocked = [b for b in BOTS if not robots.allowed(b, "/")]
    check(not blocked, "robots.txt lets search and assistant crawlers in" + (f" (blocked: {', '.join(blocked)})" if blocked else ""))
    maps = re.findall(r"^\s*sitemap:\s*(\S+)", text, re.I | re.M)
    check(base + "sitemap.xml" in maps, "robots.txt points to the sitemap")
    return robots


def check_crawlable(robots, urls):
    """Every sitemap URL must be open to every crawler in BOTS."""
    blocked = [(u, b) for u in urls for b in BOTS
               if not robots.allowed(b, unquote(urlsplit(u).path or "/") + (f"?{urlsplit(u).query}" if urlsplit(u).query else ""))]
    check(not blocked, "robots.txt allows every sitemap URL" + (f" ({blocked[0][1]} can't read {blocked[0][0]}, {len(blocked)} in all)" if blocked else ""))


def read_sitemap(base):
    """The page URLs on this host, following one level of sitemap index."""
    queue, urls, dated, langs = [base + "sitemap.xml"], [], True, {}
    for depth in range(2):
        children = []
        for loc in queue:
            status, _, body, _ = get(loc)
            if status != 200 or re.search(rb"<!(?:DOCTYPE|ENTITY)\b", body, re.I):
                report("FAIL", f"{loc}: HTTP {status} or not a plain sitemap")
                continue
            try:
                root = ET.fromstring(body)
            except ET.ParseError as e:
                report("FAIL", f"{loc}: {e}")
                continue
            children += [(e.text or "").strip() for e in root.findall(f"{SM}sitemap/{SM}loc")]
            for u in root.findall(f"{SM}url"):
                loc = (u.findtext(f"{SM}loc") or "").strip()
                urls.append(loc)
                langs[loc] = {(x.get("hreflang") or "").lower() for x in u.findall(XL)}
                dated = dated and u.find(f"{SM}lastmod") is not None
        queue = [c for c in children if c.startswith(base)]
    check(bool(urls), f"sitemap.xml lists pages ({len(urls)})")
    foreign = [u for u in urls if not u.startswith(base)]
    check(not foreign, "every sitemap URL is on this host" + (f" (not: {foreign[0]})" if foreign else ""))
    if urls:
        check(dated, "every sitemap URL has lastmod", "WARN")
    return [u for u in urls if u.startswith(base)], langs


def check_page(url, images, bilingual):
    status, headers, body, final = get(url)
    if status != 200 or final != url:
        report("FAIL", f"{url}: HTTP {status}" + (f", redirects to {final}" if final != url else ""))
        return
    h = Head(body.decode("utf-8", "replace"))
    title, desc = " ".join(h.title.split()), h.meta.get("description", "")
    bad, look = [], []
    if noindex(headers, h):
        bad.append("noindex")
    if not h.lang:
        bad.append("no <html lang>")
    if not title:
        bad.append("no title")
    elif len(title) > 60:
        look.append(f"title has {len(title)} characters (60)")
    if not desc:
        bad.append("no description")
    elif len(desc) > 160:
        look.append(f"description has {len(desc)} characters (160)")
    if not h.canonical or urljoin(url, h.canonical) != url:
        bad.append(f"canonical is {h.canonical or 'missing'}")
    if bilingual and (not {"en", "x-default"} <= h.hreflang or not h.hreflang & {"pt", "pt-pt"}):
        look.append("hreflang lacks pt, en or x-default")
    image = h.meta.get("og:image", "")
    if image:
        images.add(urljoin(url, image))
    else:
        bad.append("no og:image")
    if not h.meta.get("twitter:card"):
        look.append("no twitter:card")
    if not h.jsonld:
        look.append("no JSON-LD")
    entities = []
    for block in h.jsonld:
        try:
            data = json.loads(block)
        except ValueError:
            bad.append("invalid JSON-LD")
            continue
        stack = [data]
        while stack:
            item = stack.pop()
            if isinstance(item, list):
                stack += item
            elif isinstance(item, dict):
                entities.append(item)
                stack += [v for v in item.values() if isinstance(v, (dict, list))]
    publisher = any(isinstance(e.get("publisher"), dict) and e["publisher"].get("name") == "O Carro Elétrico" for e in entities)
    if h.jsonld and not publisher:
        look.append("JSON-LD lacks the group as publisher (DESIGN.md)")
    for b in bad:
        report("FAIL", f"{url}: {b}")
    for w in look:
        report("WARN", f"{url}: {w}")
    if not bad and not look:
        report("ok", url)


def check_rest(base, key):
    status, headers, body, _ = get(base + "llms.txt")
    text = body.decode("utf-8", "replace")
    check(status == 200 and text.lstrip("\ufeff").startswith("# "), "llms.txt is served and starts with a title")
    status, _, body, _ = get(f"{base}{key}.txt")
    check(status == 200 and body.decode("utf-8", "replace").strip() == key,
          "IndexNow key file is served (a site with its own key: pass --indexnow-key)", "WARN")
    status, headers, body, _ = get(base + "this-page-does-not-exist-check")
    if check(status == 404, f"a missing page answers 404 (got {status})"):
        h = Head(body.decode("utf-8", "replace"))
        check(noindex(headers, h) and not h.canonical, "the 404 page is noindex and has no canonical", "WARN")


def main():
    ap = argparse.ArgumentParser(description="Check that a published site can be found by search engines and assistants.")
    ap.add_argument("host")
    ap.add_argument("--max-pages", type=int, default=12, help="pages of the sitemap to open (default: 12)")
    ap.add_argument("--indexnow-key", default=INDEXNOW_KEY)
    args = ap.parse_args()
    host = urlsplit(args.host if "://" in args.host else "https://" + args.host).netloc.lower()
    if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", host):
        ap.error(f"invalid host: {args.host}")
    base = f"https://{host}/"

    robots = check_robots(base)
    urls, langs = read_sitemap(base)
    if robots:
        check_crawlable(robots, urls)
    check_rest(base, args.indexnow_key)
    images = set()
    homes = [u for u in (base, base + "en/", base + "en") if u in urls] or [base]
    # hreflang only applies where the language is in the URL.
    bilingual = len(homes) > 1
    if bilingual:
        lacking = [u for u in urls if not ({"en", "x-default"} <= langs.get(u, set()) and langs[u] & {"pt", "pt-pt"})]
        check(not lacking, "every sitemap URL has pt, en and x-default alternates" + (f" (not: {lacking[0]}, {len(lacking)} in all)" if lacking else ""), "WARN")
    pages = list(dict.fromkeys(homes + urls))
    for url in pages[:max(args.max_pages, 1)]:
        check_page(url, images, bilingual)
    if len(pages) > args.max_pages:
        print(f"      {len(pages) - args.max_pages} more pages not opened (--max-pages)")
    for image in sorted(images):
        status, headers, _, _ = get(image)
        kind = (headers.get("Content-Type") or "").split(";")[0]
        check(status == 200 and kind in ("image/png", "image/jpeg", "image/webp"), f"share image {image} ({status} {kind})")

    print(f"""
Submit, once nothing above fails (SKILL.md, step 3):
  Google  gog searchconsole sitemaps submit <property> {base}sitemap.xml
  Bing    nothing to do where IndexNow runs after each deploy
  Brave   https://search.brave.com/submit-url  by hand: {'  '.join(homes)}""")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
