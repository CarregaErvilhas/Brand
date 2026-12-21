---
name: publish-site
description: Get a site of the O Carro Elétrico group found by search engines and AI assistants. Checks the published site (robots.txt, sitemap, llms.txt, page tags, share image, IndexNow), lists what to fix, submits the sitemap to Google Search Console, and gives the maintainer the one form left to fill in by hand (Brave). Use when a site or subdomain is launched or moved, or when asked about SEO, indexing, search engines or being found by Claude, ChatGPT and other assistants.
---

# Publish a site

The rules a site must meet are in `DESIGN.md` ("Encontrar e ler"). This skill checks them on the live site and covers what can't live in a repo: the submissions.

## 1. Check the live site

From the root of this repo:

```sh
python3 .claude/skills/publish-site/check_site.py          # every public site in group.json
python3 .claude/skills/publish-site/check_site.py <host>   # one site, or several
```

The list of sites comes from `group.json`, so a new site is covered once it has its entry there. `FAIL` blocks indexing or breaks a rule. `WARN` needs a look: some sites have a reason. It only reads public pages, and opens at most 12 of the sitemap's (`--max-pages N`).

## 2. Fix what is missing

Fix it in the site's own repo, by PR and under that repo's `AGENTS.md`. Never in this one.

- **IndexNow:** call the shared workflow from the site's `pages.yml` and serve the key file (`docs/shared-ci.md` in OCarroEletrico). A site that isn't on Pages submits from its own server, as ohmigo does in `src/indexnow.js`.
- **Links from the other sites:** a new site needs its entry and mascot in `group.json`, then a release here. Each site picks it up when its `brand/` pointer moves.

Submit only after the fixes are live. Run the check again first.

## 3. Submit

**Google, from the terminal.** With [`gog`](https://github.com/openclaw/gogcli) signed in to the account that owns the Search Console property, and the Search Console API enabled in its OAuth project:

```sh
gog --readonly searchconsole sites list
gog searchconsole sitemaps submit <property> https://<host>/sitemap.xml
gog --readonly searchconsole sitemaps list <property>
gog --readonly searchconsole inspect <property> https://<host>/
```

Take `<property>` from the first command. If the property belongs to another Google account, add `--account <email>` to each command. A domain property (`sc-domain:ocarroeletrico.com`) covers every subdomain. Submit only when the maintainer has asked for this site to be submitted. If `gog` says the API isn't enabled or asks for a login, give the maintainer its message: never enable APIs or sign in for them. There is no API for the "Request indexing" button on ordinary pages, and the sitemap is enough.

**Bing, by IndexNow.** The deploy job from step 2 tells Bing about every page, so there is nothing to submit. [Bing Webmaster Tools](https://www.bing.com/webmasters) is optional, for its reports.

**Brave, by hand.** It has no API for this. Give the maintainer [the form](https://search.brave.com/submit-url) and the home page URLs the script prints, to paste one at a time. No account needed. Third-party guides say Claude's web search uses Brave; Anthropic has no form of its own.

Nothing to submit for ChatGPT, Perplexity or Apple: their crawlers only need `robots.txt` to let them in, and the script checks that. Submitting a site doesn't guarantee that it is indexed or cited.

## 4. Report

Say what passed, what is still missing and in which repo, and which submissions are waiting for the maintainer. Don't say a site is indexed unless a search shows it.
