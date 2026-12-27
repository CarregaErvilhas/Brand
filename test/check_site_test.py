"""Tests for the publish-site checker's parsing (no network): python3 test/check_site_test.py"""
import importlib.util
import time
import unittest
from email.message import Message
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / ".claude/skills/publish-site/check_site.py"
spec = importlib.util.spec_from_file_location("check_site", PATH)
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)


def headers(*values):
    m = Message()
    for v in values:
        m["X-Robots-Tag"] = v
    return m


class RobotsTxt(unittest.TestCase):
    def allowed(self, text, path="/", bot="Googlebot"):
        return cs.Robots(text).allowed(bot, cs.normalise(path))

    def test_wildcards_and_precedence(self):
        self.assertFalse(self.allowed("User-agent: *\nDisallow: /*"))
        text = "User-agent: *\nDisallow: /en/\nAllow: /en/ok$"
        self.assertTrue(self.allowed(text, "/en/ok"))
        self.assertFalse(self.allowed(text, "/en/ok2"))
        self.assertTrue(self.allowed("User-agent: *\nDisallow: /a\nAllow: /a", "/a"))
        self.assertFalse(self.allowed("User-agent: *\nDisallow: /*.pdf$", "/x/y.pdf"))
        self.assertTrue(self.allowed("User-agent: *\nDisallow: /*.pdf$", "/x/y.pdf?z"))

    def test_groups(self):
        text = "User-agent: *\nDisallow: /\n\nUser-agent: Googlebot"
        self.assertTrue(self.allowed(text))
        self.assertFalse(self.allowed(text, bot="Bingbot"))
        shared = "User-agent: Bingbot\nUser-agent: OAI-SearchBot\nDisallow: /"
        self.assertFalse(self.allowed(shared, bot="OAI-SearchBot"))
        self.assertTrue(self.allowed(shared))
        self.assertTrue(self.allowed("User-agent: *\nDisallow:"))

    def test_encoding(self):
        for rule in ("/caf%C3%A9", "/caf%c3%a9", "/café"):
            self.assertFalse(self.allowed(f"User-agent: *\nDisallow: {rule}", "/caf%C3%A9"))
        self.assertTrue(self.allowed("User-agent: *\nDisallow: /a/b", "/a%2Fb"))

    def test_many_wildcards_stay_fast(self):
        start = time.monotonic()
        self.assertTrue(self.allowed("User-agent: *\nDisallow: /" + "*a" * 40 + "b", "/" + "a" * 500 + "c"))
        self.assertLess(time.monotonic() - start, 1)


class NoIndex(unittest.TestCase):
    def test_meta(self):
        for tag, expected in (('name="robots" content="noindex, follow"', True), ('name="googlebot" content="none"', True),
                              ('name="robots" content="index, follow"', False),
                              ('name="robots" content="max-image-preview:none"', False)):
            self.assertEqual(cs.noindex(headers(), cs.Head(f"<meta {tag}>")), expected, tag)
        both = cs.Head('<meta name="robots" content="index"><meta name="robots" content="noindex">')
        self.assertTrue(cs.noindex(headers(), both))

    def test_header_scope(self):
        for value, expected in (("noindex", True), ("googlebot: nofollow, noindex", True), ("otherbot: noindex, nofollow", False),
                                ("max-image-preview: none", False), ("googlebot: max-image-preview: none", False),
                                ("unavailable_after: Wed, 25 Jun 2031 15:00:00 GMT, noindex", True),
                                ("unavailable_after: Wed, 25 Jun 2031 15:00:00 GMT", False),
                                ("otherbot: unavailable_after: Wed, 25 Jun 2031 15:00:00 GMT, noindex", False),
                                ("unavailable_after: 25 Jun 2030 15:00:00 PST", False)):
            self.assertEqual(cs.noindex(headers(value), cs.Head("")), expected, value)


class GroupHosts(unittest.TestCase):
    def test_public_sites_only(self):
        hosts = cs.group_hosts()
        self.assertIn("ocarroeletrico.com", hosts)
        self.assertIn("cabosolto.ocarroeletrico.com", hosts)
        self.assertIn("renovaveis.net", hosts)
        self.assertNotIn("panoramax.ocarroeletrico.com", hosts)
        self.assertNotIn("ohm-age.ocarroeletrico.com", hosts)


class HtmlHead(unittest.TestCase):
    def test_alternates_need_a_target(self):
        h = cs.Head('<link rel="alternate" hreflang="en"><link rel="alternate" hreflang="pt-PT" href="/">')
        self.assertEqual(h.hreflang, {"pt-pt"})

    def test_first_base_counts(self):
        self.assertEqual(cs.Head('<base href="/"><base href="/x/">').base, "/")
        self.assertEqual(cs.Head('<base href=""><base href="/">').base, "")
        self.assertEqual(cs.Head('<base target="_blank"><base href="/">').base, "/")


if __name__ == "__main__":
    unittest.main()
