// Cross-promotion widget ("vizinho") shared across the O Carro Eletrico group.
// Same file on every site; reads neighbour sites, colours, mascots and copy
// from the same-origin group.json served alongside it.
//
// Modes (data-mode on the <script> tag):
//   auto   (default) floating peeking mascot + collapsible speech bubble,
//          falling back to an inline mini-bubble before <footer> when
//          #install-bar is visible, data-defer is set, or the viewport is short
//   float  floating only (hides when #install-bar is visible)
//   inline inline mini-bubble before <footer> (or inside [data-vizinho-slot])
//   off    disabled on this page
//
// Optional attributes on the <script> tag:
//   data-site="<id>"         current site id (auto-detected from hostname if omitted)
//   data-side="right|left"   floating dock side (default right; auto-left if .to-top exists)
//   data-defer               use inline fallback instead of floating on active-task pages
//   data-delay="<ms>"        ms before floating reveal (default 4000 desktop, 2500 mobile)
//   data-autoclose="<ms>"    ms before desktop bubble collapses to peek (default 12000; 0 = off)
//   data-snooze-days="<n>"   days to stay dismissed after closing (default 7)
//   data-base="<url>"        same-origin base URL for group.json and grupo/*.svg
//
// Strict CSP safe: zero inline styles; DOM built with createElement/textContent only.
(function (root) {
  'use strict';

  var ID_RE = /^[a-z][a-z0-9]*$/;
  var MASCOT_RE = /^grupo\/[a-z][a-z0-9]*\.svg$/;
  var SKIP_SLUGS = Object.assign(Object.create(null), {
    grupo: true,
    group: true,
    privacidade: true,
    privacy: true,
    condicoes: true,
    terms: true,
    suporte: true,
    support: true,
    'aviso-legal': true,
    legal: true
  });
  var VISIT_KEY = 'oce.vizinho.visit';
  var QUEUE_KEY = 'oce.vizinho.queue';
  var LAST_KEY = 'oce.vizinho.last';
  var SNOOZE_KEY = 'oce.vizinho.snooze';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function normalizeHost(host) {
    return String(host || '').trim().toLowerCase().replace(/^www\./, '');
  }

  function extractHost(url) {
    if (!url) return '';
    try {
      return normalizeHost(new URL(url).hostname);
    } catch (e) {
      return '';
    }
  }

  function isSafeHttpsUrl(url) {
    if (typeof url !== 'string') return false;
    try {
      var parsed = new URL(url);
      return parsed.protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  function isSkippedPath(pathname) {
    var clean = String(pathname || '')
      .toLowerCase()
      .replace(/\/+$/, '')
      .replace(/\.html$/, '');
    if (!clean) return false;
    var parts = clean.split('/').filter(Boolean);
    if (!parts.length) return false;
    if (parts[0] === 'en' || parts[0] === 'pt') parts = parts.slice(1);
    if (parts.length !== 1) return false;
    return !!SKIP_SLUGS[parts[0]];
  }

  function resolveLang(langAttr) {
    return /^en\b/i.test(String(langAttr || '')) ? 'en' : 'pt';
  }

  function detectCurrentSite(sites, explicitId, hostname) {
    if (explicitId && ID_RE.test(explicitId)) return explicitId;
    var host = normalizeHost(hostname);
    if (!host || !Array.isArray(sites)) return '';
    for (var i = 0; i < sites.length; i++) {
      if (sites[i] && normalizeHost(sites[i].host) === host) {
        return sites[i].id || '';
      }
    }
    return '';
  }

  function eligibleSites(sites, currentId) {
    if (!Array.isArray(sites)) return [];
    var out = [];
    for (var i = 0; i < sites.length; i++) {
      var s = sites[i];
      if (!s || typeof s !== 'object') continue;
      if (s.private) continue;
      if (!ID_RE.test(String(s.id || ''))) continue;
      if (s.id === currentId) continue;
      if (!isSafeHttpsUrl(s.url)) continue;
      if (!s.name || !s.name.pt || !s.name.en) continue;
      if (!s.short || !s.short.pt || !s.short.en) continue;
      if (!s.mascot || !MASCOT_RE.test(String(s.mascot.file || ''))) continue;
      if (!s.mascot.alt || !s.mascot.alt.pt || !s.mascot.alt.en) continue;
      out.push(s);
    }
    return out;
  }

  function shuffle(list, rng) {
    var arr = list.slice();
    var rand = typeof rng === 'function' ? rng : Math.random;
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function safeGet(storage, key) {
    if (!storage) return null;
    try { return storage.getItem(key); } catch (e) { return null; }
  }

  function safeSet(storage, key, val) {
    if (!storage) return;
    try { storage.setItem(key, val); } catch (e) {}
  }

  function isSnoozed(storage, days, now) {
    var ms = (days > 0 ? days : 7) * 864e5;
    var raw = Number(safeGet(storage, SNOOZE_KEY) || 0);
    if (!raw || !isFinite(raw)) return false;
    var ts = typeof now === 'number' ? now : Date.now();
    return ts - raw < ms;
  }

  function setSnooze(storage, now) {
    var ts = typeof now === 'number' ? now : Date.now();
    safeSet(storage, SNOOZE_KEY, String(ts));
  }

  // Pick one neighbour site per visit using a fair shuffle queue in
  // localStorage and per-visit persistence in sessionStorage.
  function pickNeighbour(sites, opts) {
    opts = opts || {};
    var eligible = eligibleSites(sites, opts.currentId || '');
    if (!eligible.length) return null;

    var byId = Object.create(null);
    var ids = [];
    for (var i = 0; i < eligible.length; i++) {
      byId[eligible[i].id] = eligible[i];
      ids.push(eligible[i].id);
    }

    var session = opts.sessionStorage || null;
    var local = opts.localStorage || null;
    var refHost = extractHost(opts.referrer || '');
    var rng = opts.rng || Math.random;

    // Keep the same neighbour throughout one visit (across internal pages),
    // unless the visitor returned from that exact neighbour and another exists.
    var visitId = safeGet(session, VISIT_KEY);
    if (visitId && byId[visitId]) {
      var savedIsRef = refHost && normalizeHost(byId[visitId].host) === refHost;
      if (!savedIsRef || ids.length <= 1) {
        return byId[visitId];
      }
    }

    // Load remaining queue from localStorage, dropping stale or unknown ids.
    var queue = [];
    var rawQueue = safeGet(local, QUEUE_KEY);
    if (rawQueue) {
      try {
        var parsed = JSON.parse(rawQueue);
        if (Array.isArray(parsed)) {
          var seen = Object.create(null);
          for (var k = 0; k < parsed.length; k++) {
            var qid = parsed[k];
            if (typeof qid === 'string' && byId[qid] && !seen[qid]) {
              seen[qid] = true;
              queue.push(qid);
            }
          }
        }
      } catch (e) {
        queue = [];
      }
    }

    // Refill with a freshly shuffled deck, avoiding repeating the previous pick
    // right away when more than one neighbour exists.
    var lastId = safeGet(local, LAST_KEY);
    if (!queue.length) {
      queue = shuffle(ids, rng);
    }

    // Choose the first queued candidate that avoids both the referrer host and
    // repeating the immediately preceding pick when possible.
    function findCandidate(list) {
      for (var p = 0; p < list.length; p++) {
        var cand = list[p];
        var isRef = refHost && normalizeHost(byId[cand].host) === refHost;
        if (!isRef && (!lastId || cand !== lastId)) return p;
      }
      for (var q = 0; q < list.length; q++) {
        var cand2 = list[q];
        if (!refHost || normalizeHost(byId[cand2].host) !== refHost) return q;
      }
      return -1;
    }

    var pickIdx = findCandidate(queue);
    if (pickIdx < 0 && refHost && ids.length > 1) {
      // Every queued item matches the referrer (e.g. single remaining item):
      // keep it queued for a later visit from another referrer, and append a
      // persisted shuffled deck of the remaining alternatives so repeated
      // visits from the same referrer still rotate fairly.
      var inQueue = Object.create(null);
      for (var n = 0; n < queue.length; n++) inQueue[queue[n]] = true;
      var others = [];
      for (var o = 0; o < ids.length; o++) {
        if (!inQueue[ids[o]]) others.push(ids[o]);
      }
      queue = queue.concat(shuffle(others, rng));
      pickIdx = findCandidate(queue);
    }

    var chosenId = pickIdx >= 0 ? queue.splice(pickIdx, 1)[0] : queue.shift();
    safeSet(local, QUEUE_KEY, JSON.stringify(queue));
    safeSet(local, LAST_KEY, chosenId);
    safeSet(session, VISIT_KEY, chosenId);
    return byId[chosenId] || eligible[0];
  }

  function labelFor(data, key, lang, fallback) {
    var l = data && data.labels && data.labels[key];
    if (l && typeof l[lang] === 'string' && l[lang]) return l[lang];
    return fallback;
  }

  function parseNonNegInt(raw, fallback) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
    var n = Number(raw);
    return isFinite(n) && n >= 0 ? n : fallback;
  }

  function parsePosNum(raw, fallback) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
    var n = Number(raw);
    return isFinite(n) && n > 0 ? n : fallback;
  }

  function normalizeBaseUrl(explicit, scriptSrc, pageHref) {
    try {
      var page = new URL(pageHref);
      var u;
      if (explicit) {
        u = new URL(explicit, page);
        if (u.pathname && !u.pathname.endsWith('/')) {
          u.pathname += '/';
        }
        u.search = '';
        u.hash = '';
      } else {
        u = new URL('./', new URL(scriptSrc || page.href, page));
      }
      if (u.origin !== page.origin) return null;
      return u.href;
    } catch (e) {
      return null;
    }
  }

  var api = {
    normalizeHost: normalizeHost,
    extractHost: extractHost,
    isSafeHttpsUrl: isSafeHttpsUrl,
    isSkippedPath: isSkippedPath,
    resolveLang: resolveLang,
    detectCurrentSite: detectCurrentSite,
    eligibleSites: eligibleSites,
    pickNeighbour: pickNeighbour,
    isSnoozed: isSnoozed,
    setSnooze: setSnooze,
    parseNonNegInt: parseNonNegInt,
    parsePosNum: parsePosNum,
    normalizeBaseUrl: normalizeBaseUrl
  };

  if (typeof document === 'undefined') {
    root.vizinho = api;
    return;
  }

  // Capture the <script> element synchronously while parsing.
  var scriptEl = document.currentScript ||
    document.querySelector('script[data-vizinho], script[src*="vizinho.js"]');

  function readAttr(name) {
    if (scriptEl && scriptEl.hasAttribute(name)) return scriptEl.getAttribute(name);
    return null;
  }

  function hasFlag(name, htmlAttr) {
    if (scriptEl && scriptEl.hasAttribute(name)) return true;
    if (htmlAttr && document.documentElement && document.documentElement.hasAttribute(htmlAttr)) return true;
    if (htmlAttr && document.body && document.body.hasAttribute(htmlAttr)) return true;
    return false;
  }

  function resolveBaseUrl() {
    return normalizeBaseUrl(readAttr('data-base'), scriptEl && scriptEl.src, location.href);
  }

  function hasNoindexMeta() {
    var metas = document.querySelectorAll('meta[name="robots"]');
    for (var i = 0; i < metas.length; i++) {
      if (/\bnoindex\b/i.test(metas[i].getAttribute('content') || '')) return true;
    }
    return false;
  }

  function isInstallBarVisible() {
    var bar = document.getElementById('install-bar');
    return !!(bar && !bar.hidden);
  }

  function isMobileViewport() {
    if (typeof matchMedia !== 'function') return false;
    return matchMedia('(max-width: 719px), (hover: none), (pointer: coarse)').matches;
  }

  function isShortViewport() {
    if (typeof matchMedia !== 'function') return false;
    return matchMedia('(max-height: 460px)').matches;
  }

  function prefersReducedMotion() {
    if (typeof matchMedia !== 'function') return false;
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // Probe whether display: none actually transitions (Firefox 129+ parses
  // allow-discrete without transitioning display, bug 1882408). Uses CSS
  // classes from vizinho.css so zero inline styles are created under CSP.
  var supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!root.CSS || typeof root.CSS.supports !== 'function' ||
        !root.CSS.supports('transition-behavior', 'allow-discrete') ||
        !document.body) {
      supportsDisplayTransition = false;
      return false;
    }
    var probe = document.createElement('div');
    probe.className = 'viz-probe';
    probe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.classList.add('viz-probe-off');
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function showElement(el) {
    el._vizGen = (el._vizGen || 0) + 1;
    if (el._vizTimer) {
      clearTimeout(el._vizTimer);
      el._vizTimer = null;
    }
    el.inert = false;
    el.removeAttribute('data-closing');
    el.hidden = false;
  }

  function hideElement(el, done) {
    var gen = (el._vizGen || 0) + 1;
    el._vizGen = gen;
    if (el._vizTimer) {
      clearTimeout(el._vizTimer);
      el._vizTimer = null;
    }
    if (el.hidden) {
      el.inert = true;
      if (done) done();
      return;
    }
    el.inert = true;
    if (prefersReducedMotion()) {
      el.removeAttribute('data-closing');
      el.hidden = true;
      if (done) done();
      return;
    }
    var usesDiscrete = canTransitionDisplay();
    if (usesDiscrete) {
      el.hidden = true;
    } else {
      el.setAttribute('data-closing', '');
    }
    var finish = function () {
      if (el._vizGen !== gen) return;
      if (!usesDiscrete) {
        if (!el.hasAttribute('data-closing')) return;
        el.removeAttribute('data-closing');
        el.hidden = true;
      } else if (!el.hidden) {
        return;
      }
      if (done) done();
    };
    var anims = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
    if (!anims.length) {
      finish();
      return;
    }
    var settled = false;
    var once = function () {
      if (settled || el._vizGen !== gen) return;
      settled = true;
      if (el._vizTimer) {
        clearTimeout(el._vizTimer);
        el._vizTimer = null;
      }
      finish();
    };
    el._vizTimer = setTimeout(once, 600);
    Promise.allSettled(anims.map(function (a) { return a.finished; })).then(once);
  }

  function tryFocus(target, allowTempTabIndex) {
    if (!target || typeof target.focus !== 'function') return false;
    var addedTabIndex = false;
    if (allowTempTabIndex && !target.hasAttribute('tabindex') && target.tabIndex < 0) {
      target.setAttribute('tabindex', '-1');
      addedTabIndex = true;
    }
    try {
      target.focus({ preventScroll: true });
    } catch (e) {
      try { target.focus(); } catch (e2) {}
    }
    if (document.activeElement === target) {
      if (addedTabIndex) {
        target.addEventListener('blur', function () {
          target.removeAttribute('tabindex');
        }, { once: true });
      }
      return true;
    }
    if (addedTabIndex) target.removeAttribute('tabindex');
    return false;
  }

  function restoreFocusOutside(container) {
    var activeEl = document.activeElement;
    if (!activeEl || !container || !container.contains(activeEl)) return;
    var next = container.nextElementSibling;
    if (next && next.querySelectorAll) {
      var nodes = next.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
      for (var i = 0; i < nodes.length; i++) {
        if (!container.contains(nodes[i]) && tryFocus(nodes[i], false)) return;
      }
    }
    var landmarks = [
      document.querySelector('main'),
      document.querySelector('footer'),
      document.body
    ];
    for (var j = 0; j < landmarks.length; j++) {
      var lm = landmarks[j];
      if (lm && !container.contains(lm) && tryFocus(lm, true)) return;
    }
  }

  function makeSvgIcon(pathD) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathD);
    svg.appendChild(path);
    return svg;
  }

  function buildCopyNodes(site, data, lang, onDismiss) {
    var head = document.createElement('div');
    head.className = 'viz-head';

    var kicker = document.createElement('p');
    kicker.className = 'viz-kicker';
    head.appendChild(kicker);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'viz-close';
    closeBtn.appendChild(makeSvgIcon('M4 4l8 8M12 4l-8 8'));
    closeBtn.addEventListener('click', onDismiss);
    head.appendChild(closeBtn);

    var nameEl = document.createElement('p');
    nameEl.className = 'viz-name';

    var shortEl = document.createElement('p');
    shortEl.className = 'viz-short';

    var actions = document.createElement('div');
    actions.className = 'viz-actions';

    var link = document.createElement('a');
    link.className = 'viz-link';
    link.href = site.url;
    link.target = '_blank';
    link.rel = 'noopener';
    var linkText = document.createElement('span');
    link.appendChild(linkText);
    link.appendChild(makeSvgIcon('M6 3h7v7M13 3L6 10'));
    actions.appendChild(link);

    function applyLang(nextLang) {
      var neighbourLabel = labelFor(data, 'neighbour', nextLang, nextLang === 'en' ? 'From the group' : 'Vizinho do grupo');
      var dismissLabel = labelFor(data, 'dismiss', nextLang, nextLang === 'en' ? 'Dismiss suggestion' : 'Fechar sugest\u00e3o');
      var openLabel = labelFor(data, 'open', nextLang, nextLang === 'en' ? 'Open the site' : 'Abrir o site');
      kicker.textContent = neighbourLabel;
      closeBtn.setAttribute('aria-label', dismissLabel);
      closeBtn.title = dismissLabel;
      nameEl.textContent = site.name[nextLang] || site.name.pt;
      shortEl.textContent = site.short[nextLang] || site.short.pt;
      linkText.textContent = openLabel;
      return neighbourLabel;
    }

    applyLang(lang);
    return {
      head: head,
      nameEl: nameEl,
      shortEl: shortEl,
      actions: actions,
      closeBtn: closeBtn,
      link: link,
      applyLang: applyLang
    };
  }

  function buildMascotImg(site, baseUrl, lang, decorative) {
    var img = document.createElement('img');
    img.src = new URL(site.mascot.file, baseUrl).href;
    img.width = site.mascot.width || 64;
    img.height = site.mascot.height || 64;
    img.decoding = 'async';
    img.loading = 'lazy';
    if (decorative) {
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
    } else {
      img.alt = site.mascot.alt[lang] || site.mascot.alt.pt;
    }
    return img;
  }

  function findInlineAnchor() {
    var slot = document.querySelector('[data-vizinho-slot]');
    if (slot) return { type: 'slot', node: slot };
    var footers = document.querySelectorAll('footer');
    for (var i = footers.length - 1; i >= 0; i--) {
      if (footers[i].parentNode) return { type: 'before', node: footers[i] };
    }
    var main = document.querySelector('main');
    if (main) return { type: 'append', node: main };
    return document.body ? { type: 'append', node: document.body } : null;
  }

  function start() {
    var mode = (readAttr('data-mode') || 'auto').toLowerCase();
    if (mode === 'off' || hasFlag('data-off', 'data-vizinho-off')) return;
    if (hasNoindexMeta() || isSkippedPath(location.pathname)) return;

    var baseUrl = resolveBaseUrl();
    if (!baseUrl) return;

    var snoozeDays = parsePosNum(readAttr('data-snooze-days'), 7);

    var localStore = null;
    var sessionStore = null;
    try { localStore = root.localStorage; } catch (e) {}
    try { sessionStore = root.sessionStorage; } catch (e) {}

    if (isSnoozed(localStore, snoozeDays)) return;

    var groupUrl = new URL('group.json', baseUrl).href;
    if (typeof root.fetch !== 'function') return;

    root.fetch(groupUrl, { credentials: 'same-origin' })
      .then(function (res) { return res && res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.sites)) return;
        if (isSnoozed(localStore, snoozeDays)) return;
        mount(data, baseUrl, mode, snoozeDays, localStore, sessionStore);
      })
      .catch(function () {});
  }

  function mount(data, baseUrl, mode, snoozeDays, localStore, sessionStore) {
    var currentId = detectCurrentSite(data.sites, readAttr('data-site'), location.hostname);
    var site = pickNeighbour(data.sites, {
      currentId: currentId,
      referrer: document.referrer,
      localStorage: localStore,
      sessionStorage: sessionStore
    });
    if (!site) return;

    var lang = resolveLang(document.documentElement.lang);
    var deferred = hasFlag('data-defer', 'data-vizinho-defer');
    var side = readAttr('data-side');
    if (side !== 'left' && side !== 'right') {
      // Avoid bottom-right .to-top buttons (e.g. olh'o'posto) unless a left FAB exists.
      side = (document.querySelector('.to-top') && !document.querySelector('.a11ybtn')) ? 'left' : 'right';
    }

    var mobile = isMobileViewport();
    var delayMs = parseNonNegInt(readAttr('data-delay'), mobile ? 2500 : 4000);
    var autoCloseMs = parseNonNegInt(readAttr('data-autoclose'), 12000);

    var active = null;
    var dismissed = false;
    var langObserver = null;
    var installObserver = null;
    var installInsertObserver = null;
    var shortMql = null;
    var onShortChange = null;

    function stopInstallWatchers() {
      if (installObserver) { installObserver.disconnect(); installObserver = null; }
      if (installInsertObserver) { installInsertObserver.disconnect(); installInsertObserver = null; }
    }

    function stopShortWatcher() {
      if (shortMql && onShortChange) {
        if (typeof shortMql.removeEventListener === 'function') {
          shortMql.removeEventListener('change', onShortChange);
        } else if (typeof shortMql.removeListener === 'function') {
          shortMql.removeListener(onShortChange);
        }
      }
      shortMql = null;
      onShortChange = null;
    }

    function cleanupObservers() {
      if (langObserver) { langObserver.disconnect(); langObserver = null; }
      stopInstallWatchers();
      stopShortWatcher();
    }

    function renderInline() {
      if (dismissed || (active && active.kind === 'inline')) return;
      if (isSnoozed(localStore, snoozeDays)) {
        dismissed = true;
        cleanupObservers();
        if (active && active.destroy) active.destroy();
        active = null;
        return;
      }
      if (active && active.destroy) active.destroy();

      var anchor = findInlineAnchor();
      if (!anchor) return;

      var aside = document.createElement('aside');
      aside.className = 'viz-inline viz-m-' + site.id;

      var wrap = document.createElement('div');
      wrap.className = 'viz-inline-wrap';

      var pic = document.createElement('div');
      pic.className = 'viz-inline-pic';
      var img = buildMascotImg(site, baseUrl, lang, false);
      pic.appendChild(img);

      var bubble = document.createElement('div');
      bubble.className = 'viz-inline-bubble';

      var onDismiss = function () {
        dismissed = true;
        setSnooze(localStore);
        cleanupObservers();
        restoreFocusOutside(aside);
        aside.hidden = true;
        aside.remove();
        active = null;
      };

      var copy = buildCopyNodes(site, data, lang, onDismiss);
      bubbleBody.appendChild(copy.head);
      bubbleBody.appendChild(copy.nameEl);
      bubbleBody.appendChild(copy.shortEl);
      bubbleBody.appendChild(copy.actions);

      wrap.appendChild(pic);
      wrap.appendChild(bubble);
      aside.appendChild(wrap);

      function updateLang(nextLang) {
        lang = nextLang;
        var nLabel = copy.applyLang(nextLang);
        img.alt = site.mascot.alt[nextLang] || site.mascot.alt.pt;
        aside.setAttribute('aria-label', nLabel + ': ' + (site.name[nextLang] || site.name.pt));
      }

      updateLang(lang);

      if (anchor.type === 'slot') {
        anchor.node.appendChild(aside);
      } else if (anchor.type === 'before') {
        anchor.node.parentNode.insertBefore(aside, anchor.node);
      } else {
        anchor.node.appendChild(aside);
      }

      active = {
        kind: 'inline',
        updateLang: updateLang,
        destroy: function () {
          restoreFocusOutside(aside);
          aside.remove();
        }
      };
    }

    function renderFloat() {
      if (dismissed || (active && active.kind === 'float')) return;
      if (active && active.destroy) active.destroy();

      var aside = document.createElement('aside');
      aside.className = 'viz-float viz-m-' + site.id;
      aside.setAttribute('data-side', side);
      aside.setAttribute('data-state', 'peek');
      aside.hidden = true;

      var bubbleId = 'viz-bubble';
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'viz-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', bubbleId);
      var img = buildMascotImg(site, baseUrl, lang, true);
      toggle.appendChild(img);

      var bubble = document.createElement('div');
      bubble.className = 'viz-bubble';
      bubble.id = bubbleId;
      bubble.hidden = true;

      var bubbleBody = document.createElement('div');
      bubbleBody.className = 'viz-bubble-body';
      bubble.appendChild(bubbleBody);

      var autoTimer = null;
      var revealTimer = null;
      var revealed = false;
      var manuallyOpened = false;
      var isHovered = false;

      function isInteracting() {
        return isHovered || aside.contains(document.activeElement);
      }

      function clearAutoTimer() {
        if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
      }

      function scheduleAutoClose(ms) {
        clearAutoTimer();
        if (mobile || manuallyOpened || !ms || isInteracting()) return;
        autoTimer = setTimeout(function () {
          autoTimer = null;
          if (!isInteracting() && !manuallyOpened) {
            setExpanded(false);
          }
        }, ms);
      }

      function setExpanded(open) {
        clearAutoTimer();
        aside.setAttribute('data-state', open ? 'open' : 'peek');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          showElement(bubble);
          scheduleAutoClose(autoCloseMs);
        } else {
          if (bubble.contains(document.activeElement)) {
            toggle.focus();
          }
          hideElement(bubble);
        }
      }

      function onDismiss() {
        dismissed = true;
        clearAutoTimer();
        if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
        setSnooze(localStore);
        cleanupObservers();
        removeListeners();
        restoreFocusOutside(aside);
        hideElement(aside, function () { aside.remove(); });
        active = null;
      }

      var copy = buildCopyNodes(site, data, lang, onDismiss);
      bubbleBody.appendChild(copy.head);
      bubbleBody.appendChild(copy.nameEl);
      bubbleBody.appendChild(copy.shortEl);
      bubbleBody.appendChild(copy.actions);

      // Toggle comes first in DOM for natural keyboard tab order; CSS reverses
      // visual order on right-docked and stacked mobile layouts.
      aside.appendChild(toggle);
      aside.appendChild(bubble);

      function updateLang(nextLang) {
        lang = nextLang;
        var nLabel = copy.applyLang(nextLang);
        var siteName = site.name[nextLang] || site.name.pt;
        var fullLabel = nLabel + ': ' + siteName;
        aside.setAttribute('aria-label', fullLabel);
        toggle.setAttribute('aria-label', fullLabel);
        toggle.title = siteName;
      }

      updateLang(lang);

      toggle.addEventListener('click', function () {
        var isOpen = aside.getAttribute('data-state') === 'open';
        manuallyOpened = !isOpen;
        setExpanded(!isOpen);
      });

      aside.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && aside.getAttribute('data-state') === 'open') {
          ev.stopPropagation();
          manuallyOpened = false;
          toggle.focus();
          setExpanded(false);
        }
      });

      aside.addEventListener('pointerenter', function () {
        isHovered = true;
        clearAutoTimer();
      });
      aside.addEventListener('focusin', clearAutoTimer);
      aside.addEventListener('pointerleave', function () {
        isHovered = false;
        if (aside.getAttribute('data-state') === 'open' && !manuallyOpened && autoCloseMs && !isInteracting()) {
          scheduleAutoClose(autoCloseMs);
        }
      });
      aside.addEventListener('focusout', function (ev) {
        if (!aside.contains(ev.relatedTarget) &&
            aside.getAttribute('data-state') === 'open' &&
            !manuallyOpened && autoCloseMs && !isHovered) {
          scheduleAutoClose(autoCloseMs);
        }
      });

      function onOutsidePointer(ev) {
        if (aside.getAttribute('data-state') !== 'open') return;
        if (!aside.contains(ev.target)) {
          manuallyOpened = false;
          setExpanded(false);
        }
      }

      function onScrollReveal() {
        if (revealed || dismissed) return;
        var doc = document.documentElement;
        var scrollable = doc.scrollHeight - root.innerHeight;
        if (scrollable > 200 && (root.scrollY || doc.scrollTop || 0) / scrollable >= (mobile ? 0.2 : 0.25)) {
          reveal();
        }
      }

      function removeListeners() {
        document.removeEventListener('pointerdown', onOutsidePointer);
        root.removeEventListener('scroll', onScrollReveal);
      }

      function reveal() {
        if (revealed || dismissed) return;
        revealed = true;
        if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
        root.removeEventListener('scroll', onScrollReveal);

        if (isSnoozed(localStore, snoozeDays)) {
          dismissed = true;
          cleanupObservers();
          removeListeners();
          aside.remove();
          active = null;
          return;
        }

        if (isInstallBarVisible() || (mode === 'auto' && isShortViewport())) {
          removeListeners();
          stopShortWatcher();
          aside.remove();
          active = null;
          if (mode === 'auto') renderInline();
          return;
        }
        watchInstallBar();

        mobile = isMobileViewport();
        showElement(aside);
        // Desktop opens with the mini-bubble (auto-collapsing to peek);
        // mobile starts collapsed as the peeking mascot only.
        if (!mobile) {
          setExpanded(true);
        }
      }

      document.body.appendChild(aside);
      document.addEventListener('pointerdown', onOutsidePointer);
      root.addEventListener('scroll', onScrollReveal, { passive: true });
      revealTimer = setTimeout(reveal, delayMs);

      if (mode === 'auto' && typeof matchMedia === 'function') {
        shortMql = matchMedia('(max-height: 460px)');
        onShortChange = function (ev) {
          if (ev.matches && active && active.kind === 'float') {
            renderInline();
          }
        };
        if (typeof shortMql.addEventListener === 'function') {
          shortMql.addEventListener('change', onShortChange);
        } else if (typeof shortMql.addListener === 'function') {
          shortMql.addListener(onShortChange);
        }
      }

      active = {
        kind: 'float',
        updateLang: updateLang,
        destroy: function () {
          clearAutoTimer();
          if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
          stopInstallWatchers();
          stopShortWatcher();
          removeListeners();
          restoreFocusOutside(aside);
          aside.remove();
        }
      };
    }

    function handleInstallBarVisible() {
      if (!isInstallBarVisible() || !active || active.kind !== 'float') return;
      if (mode === 'auto') {
        renderInline();
      } else {
        active.destroy();
        active = null;
      }
    }

    function watchInstallBar() {
      if (installObserver || mode === 'inline' || typeof MutationObserver !== 'function') return;
      var bar = document.getElementById('install-bar');
      if (bar) {
        if (installInsertObserver) {
          installInsertObserver.disconnect();
          installInsertObserver = null;
        }
        handleInstallBarVisible();
        if (!active || active.kind !== 'float') return;
        installObserver = new MutationObserver(handleInstallBarVisible);
        installObserver.observe(bar, {
          attributes: true,
          attributeFilter: ['hidden']
        });
        return;
      }
      if (!installInsertObserver && document.body) {
        installInsertObserver = new MutationObserver(function () {
          if (document.getElementById('install-bar')) {
            watchInstallBar();
          }
        });
        installInsertObserver.observe(document.body, {
          childList: true,
          subtree: true
        });
      }
    }

    // Decide initial mode: explicit inline, or auto-fallback when deferred,
    // short viewport, or #install-bar is already visible.
    var useInline = mode === 'inline' ||
      (mode === 'auto' && (deferred || isInstallBarVisible() || isShortViewport()));

    if (useInline) {
      renderInline();
    } else if (mode === 'float' && isInstallBarVisible()) {
      return;
    } else {
      renderFloat();
    }

    // Watch <html lang> so sites with in-page PT/EN toggles update immediately.
    if (typeof MutationObserver === 'function') {
      langObserver = new MutationObserver(function () {
        var nextLang = resolveLang(document.documentElement.lang);
        if (nextLang !== lang && active && active.updateLang) {
          active.updateLang(nextLang);
        }
      });
      langObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang']
      });

      // If #install-bar appears dynamically later, switch away from floating.
      watchInstallBar();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
