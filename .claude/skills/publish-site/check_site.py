#!/usr/bin/env python3
"""Check that published sites can be found by search engines and AI assistants.

    check_site.py [HOST ...] [--max-pages N] [--indexnow-key KEY]

Without a host it checks every public site in group.json, all at once.

Reads public pages only and submits nothing. Exits 1 if any check fails.
Stdlib only.
"""
import argparse
import http.client
import json
import re
import string
import subprocess
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

AGENT = "Mozilla/5.0 (compatible; site-check)"
# Search crawlers and the fetchers assistants use to read a page. Training
# crawlers (GPTBot, ClaudeBot) are a separate choice and don't affect search.
BOTS = ("Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User",
        "PerplexityBot", "Applebot")
# The group's shared key, public by design (the README of CarregaErvilhas/.github).
INDEXNOW_KEY = "5162276ff8f52857dee877725610e84e"
SM = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
XL = "{http://www.w3.org/1999/xhtml}link"
MAX_BYTES = 20_000_000
GROUP = Path(__file__).resolve().parents[3] / "group.json"
NOT_OURS = ("pano",)  # Panoramax: that project's own web app, its pages aren't ours to change
UNRESERVED = string.ascii_letters + string.digits + "-._~"
# Robots directives with a value after a colon; any other "name:" is a crawler's.
VALUED = ("max-snippet", "max-image-preview", "max-video-preview", "unavailable_after")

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
        except (OSError, http.client.HTTPException):
            return e.code, e.headers, b"", e.url
    except (OSError, http.client.HTTPException) as e:
        print(f"      {url}: {e}", file=sys.stderr)
        return 0, {}, b"", url


class Head(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.lang, self.title, self.canonical, self.base = "", "", "", None
        self.meta, self.hreflang, self.jsonld, self.robots = {}, set(), [], []
        self._in = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "html":
            self.lang = a.get("lang", "")
        elif tag == "title" and not self.title:
            self._in = "title"
        elif tag == "base" and self.base is None and "href" in a:
            self.base = a["href"]
        elif tag == "meta":
            key = (a.get("name") or a.get("property") or "").lower()
            self.meta.setdefault(key, a.get("content", ""))
            if key in ("robots", "googlebot", "bingbot"):
                self.robots.append(a.get("content", "").lower())
        elif tag == "link":
            rel = a.get("rel", "").lower().split()
            if "canonical" in rel:
                self.canonical = a.get("href", "")
            if "alternate" in rel and a.get("hreflang") and a.get("href"):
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
    """True if a robots meta tag or X-Robots-Tag header keeps the page out of search.

    A header may name the crawler it is for ("googlebot: noindex"), and some
    directives take a value ("max-image-preview: none") that isn't about indexing.
    """
    sent = headers.get_all("X-Robots-Tag") if hasattr(headers, "get_all") else None
    crawlers = {b.lower() for b in BOTS}
    for rule in head.robots + (sent or []):
        agent = ""
        for item in rule.lower().split(","):
            name, colon, value = (x.strip() for x in item.partition(":"))
            # The rest of a date ("wed, 25 jun 2031 15:00:00 gmt") has a colon too, but is no crawler.
            if colon and name not in VALUED and re.fullmatch(r"[a-z][a-z0-9_-]*", name):
                agent = name
                name, colon, value = (x.strip() for x in value.partition(":"))
            if not colon and name in ("noindex", "none") and (not agent or agent in crawlers):
                return True
    return False


def normalise(path):
    """A path or rule with its percent-encoding in one form, so both sides compare equal (RFC 9309, 2.2.2)."""
    def fix(m):
        c = chr(int(m[1], 16))
        return c if c in UNRESERVED else m[0].upper()
    return re.sub(r"%([0-9A-Fa-f]{2})", fix, quote(path, safe=string.punctuation))


def matches(pattern, path):
    """robots.txt path match with * and a final $, in linear steps: a regex could backtrack for ever."""
    end = pattern.endswith("$")
    first, *rest = (pattern[:-1] if end else pattern).split("*")
    if not path.startswith(first):
        return False
    pos = len(first)
    if not rest:
        return not end or pos == len(path)
    for part in rest[:-1]:
        pos = path.find(part, pos)
        if pos < 0:
            return False
        pos += len(part)
    if end:
        return path.endswith(rest[-1]) and len(path) - len(rest[-1]) >= pos
    return path.find(rest[-1], pos) >= 0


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
                self.groups.setdefault(value.lower(), [])
            elif field in ("allow", "disallow") and agents:
                if rules is None:
                    rules = []
                    for a in agents:
                        self.groups[a].append(rules)
                if value:
                    rules.append((field == "allow", normalise(value)))

    def allowed(self, bot, path):
        bot = bot.lower()
        names = [a for a in self.groups if a != "*" and a in bot]
        key = max(names, key=len) if names else "*"
        best = (-1, True)
        for rules in self.groups.get(key, []):
            for allow, pattern in rules:
                if matches(pattern, path):
                    best = max(best, (len(pattern), allow))
        return best[1]


def check_robots(base):
    """The parsed robots.txt, or None when it isn't served."""
    status, _, body, _ = get(base + "robots.txt")
    if not check(status == 200, "robots.txt is served"):
        return None
    text = body.decode("utf-8-sig", "replace")
    robots = Robots(text)
    blocked = [b for b in BOTS if not robots.allowed(b, "/")]
    check(not blocked, "robots.txt lets search and assistant crawlers in" + (f" (blocked: {', '.join(blocked)})" if blocked else ""))
    maps = re.findall(r"^\s*sitemap:\s*(\S+)", text, re.I | re.M)
    check(base + "sitemap.xml" in maps, "robots.txt points to the sitemap")
    return robots


def check_crawlable(robots, urls):
    """Every sitemap URL must be open to every crawler in BOTS."""
    blocked = []
    for u in urls:
        parts = urlsplit(u)
        path = normalise((parts.path or "/") + (f"?{parts.query}" if parts.query else ""))
        blocked += [(u, b) for b in BOTS if not robots.allowed(b, path)]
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
                langs[loc] = {(x.get("hreflang") or "").lower() for x in u.findall(XL) if x.get("href")}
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
    if not h.canonical or urljoin(urljoin(url, h.base or ""), h.canonical) != url:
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
    # A publisher is written in place or points to another entity by @id.
    group = {e.get("@id") for e in entities if e.get("name") == "O Carro Elétrico"} - {None}
    publishers = [e["publisher"] for e in entities if isinstance(e.get("publisher"), dict)]
    publisher = any(p.get("name") == "O Carro Elétrico" or p.get("@id") in group for p in publishers)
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


def group_hosts():
    """The hosts of the group's public sites, in page order."""
    sites = json.loads(GROUP.read_text(encoding="utf-8"))["sites"]
    return [s["host"] for s in sites if s.get("url") and not s["private"] and s["id"] not in NOT_OURS]


def check_many(hosts, args):
    """One process per host, so the sites run together and each report stays in one piece."""
    options = ["--max-pages", str(args.max_pages), "--indexnow-key", args.indexnow_key]
    runs = [(h, subprocess.Popen([sys.executable, __file__, *options, "--", h], text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT)) for h in hosts]
    codes = []
    for host, run in runs:
        out, _ = run.communicate()
        codes.append(run.returncode)
        print(f"== {host}\n{out}")
    return 1 if any(codes) else 0


def main():
    ap = argparse.ArgumentParser(description="Check that published sites can be found by search engines and assistants.")
    ap.add_argument("host", nargs="*", help="default: every public site in group.json")
    ap.add_argument("--max-pages", type=int, default=12, help="pages of the sitemap to open (default: 12)")
    ap.add_argument("--indexnow-key", default=INDEXNOW_KEY)
    args = ap.parse_args()
    hosts = []
    for given in args.host or group_hosts():
        host = urlsplit(given if "://" in given else "https://" + given).netloc.lower()
        if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", host):
            ap.error(f"invalid host: {given}")
        hosts.append(host)
    if len(hosts) > 1:
        return check_many(hosts, args)
    host = hosts[0]
    base = f"https://{host}/"

    robots = check_robots(base)
    urls, langs = read_sitemap(base)
    if robots:
        check_crawlable(robots, urls)
    check_rest(base, args.indexnow_key)
    images = set()
    homes = [u for u in (base, base + "pt/", base + "en/", base + "en") if u in urls] or [base]
    # hreflang only applies where the language is in the URL.
    bilingual = any(u == base + "en" or u.startswith(base + "en/") for u in urls)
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
