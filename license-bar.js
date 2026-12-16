// Non-persistent commercial-licensing notice bar for ceme and nap.
// Same file on every site that opts in; reads copy and URLs from the
// same-origin group.json served alongside it.
//
// Optional attributes on the <script> tag:
//   data-base="<url>"        same-origin base URL for group.json
//   data-ttl-days="<n>"      days to stay acknowledged in localStorage (default 90)
//   data-max-views="<n>"     views before auto-acknowledging (default 1)
//
// Mounts inside [data-license-slot] if present, otherwise right after
// <header>, or at the top of <body>.
//
// Strict CSP safe: zero inline styles; DOM built with createElement/textContent only.
(function (root) {
  'use strict';

  var ACK_KEY = 'oce.license.ack';
  var DEFAULT_TTL_DAYS = 90;
  var DEFAULT_MAX_VIEWS = 1;
  var DAY_MS = 86400000;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SKIP_SLUGS = Object.assign(Object.create(null), {
    privacidade: true,
    privacy: true,
    condicoes: true,
    terms: true,
    licenciamento: true,
    licensing: true,
    'aviso-legal': true,
    legal: true
  });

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

  function detectLang(docLang) {
    var raw = String(docLang || '').trim().toLowerCase();
    return raw.indexOf('en') === 0 ? 'en' : 'pt';
  }

  function parsePositiveInt(val, fallback) {
    if (val === null || val === undefined || val === '') return fallback;
    var n = parseInt(String(val), 10);
    return Number.isFinite(n) && n >= 1 ? n : fallback;
  }

  function readAck(storage, now) {
    if (!storage) return null;
    try {
      var raw = storage.getItem(ACK_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      var until = Number(parsed.until);
      if (!Number.isFinite(until) || until <= now) return null;
      var views = Number(parsed.views);
      return {
        until: until,
        views: Number.isFinite(views) && views >= 0 ? Math.floor(views) : 0,
        dismissed: !!parsed.dismissed
      };
    } catch (e) {
      return null;
    }
  }

  function writeAck(storage, record) {
    if (!storage) return false;
    try {
      storage.setItem(ACK_KEY, JSON.stringify(record));
      return true;
    } catch (e) {
      return false;
    }
  }

  function shouldShow(storage, now, maxViews) {
    var cap = parsePositiveInt(maxViews, DEFAULT_MAX_VIEWS);
    var rec = readAck(storage, now);
    if (!rec) return true;
    if (rec.dismissed) return false;
    return rec.views < cap;
  }

  function recordView(storage, now, ttlDays) {
    var days = parsePositiveInt(ttlDays, DEFAULT_TTL_DAYS);
    var prev = readAck(storage, now);
    if (prev && prev.dismissed) return prev;
    var next = {
      until: now + days * DAY_MS,
      views: (prev ? prev.views : 0) + 1,
      dismissed: false
    };
    writeAck(storage, next);
    return next;
  }

  function recordDismiss(storage, now, ttlDays) {
    var days = parsePositiveInt(ttlDays, DEFAULT_TTL_DAYS);
    var prev = readAck(storage, now);
    var next = {
      until: now + days * DAY_MS,
      views: prev ? prev.views : 1,
      dismissed: true
    };
    writeAck(storage, next);
    return next;
  }

  function pickCopy(groupData, lang) {
    if (!groupData || typeof groupData !== 'object') return null;
    var lic = groupData.license;
    if (!lic || typeof lic !== 'object') return null;
    var code = lang === 'en' ? 'en' : 'pt';
    var url = lic.url && lic.url[code];
    var notice = lic.notice && lic.notice[code];
    var cta = lic.cta && lic.cta[code];
    var dismiss = lic.dismiss && lic.dismiss[code];
    var label = lic.label && lic.label[code];
    if (!isSafeHttpsUrl(url)) return null;
    if (typeof notice !== 'string' || !notice.trim()) return null;
    if (typeof cta !== 'string' || !cta.trim()) return null;
    if (typeof dismiss !== 'string' || !dismiss.trim()) return null;
    if (typeof label !== 'string' || !label.trim()) return null;
    return {
      url: url,
      notice: notice,
      cta: cta,
      dismiss: dismiss,
      label: label
    };
  }

  function resolveBase(scriptEl, pageUrl) {
    var attr = scriptEl && scriptEl.getAttribute ? scriptEl.getAttribute('data-base') : '';
    var base = attr ? new URL(attr, pageUrl) : (
      scriptEl && scriptEl.src ? new URL('./', new URL(scriptEl.src, pageUrl)) : new URL('./', pageUrl)
    );
    var pageOrigin = new URL(pageUrl).origin;
    if (base.origin !== pageOrigin) return null;
    var out = base.href;
    return out.charAt(out.length - 1) === '/' ? out : out + '/';
  }

  var api = {
    ACK_KEY: ACK_KEY,
    DEFAULT_TTL_DAYS: DEFAULT_TTL_DAYS,
    DEFAULT_MAX_VIEWS: DEFAULT_MAX_VIEWS,
    isSafeHttpsUrl: isSafeHttpsUrl,
    isSkippedPath: isSkippedPath,
    detectLang: detectLang,
    parsePositiveInt: parsePositiveInt,
    readAck: readAck,
    shouldShow: shouldShow,
    recordView: recordView,
    recordDismiss: recordDismiss,
    pickCopy: pickCopy,
    resolveBase: resolveBase
  };

  if (typeof document === 'undefined') {
    root.licenseBar = api;
    return;
  }

  var scriptEl = document.currentScript || document.querySelector('script[src*="license-bar.js"]');

  function buildCloseIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    return svg;
  }

  function mountBar(copy, storage, ttlDays) {
    if (document.querySelector('.lbar')) return;

    var aside = document.createElement('aside');
    aside.className = 'lbar';
    aside.setAttribute('role', 'region');
    aside.setAttribute('aria-label', copy.label);

    var p = document.createElement('p');
    p.className = 'lbar-text';
    p.appendChild(document.createTextNode(copy.notice + ' '));

    var a = document.createElement('a');
    a.className = 'lbar-link';
    a.href = copy.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = copy.cta;
    p.appendChild(a);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lbar-close';
    btn.setAttribute('aria-label', copy.dismiss);
    btn.appendChild(buildCloseIcon());
    btn.addEventListener('click', function () {
      recordDismiss(storage, Date.now(), ttlDays);
      if (aside.parentNode) aside.parentNode.removeChild(aside);
    });

    aside.appendChild(p);
    aside.appendChild(btn);

    var slot = document.querySelector('[data-license-slot]');
    if (slot) {
      slot.appendChild(aside);
      return;
    }
    var header = document.querySelector('header');
    if (header && header.parentNode) {
      header.parentNode.insertBefore(aside, header.nextSibling);
      return;
    }
    if (document.body) {
      document.body.insertBefore(aside, document.body.firstChild);
    }
  }

  function init() {
    if (!document.body) return;
    if (isSkippedPath(window.location && window.location.pathname)) return;

    var storage = null;
    try {
      storage = window.localStorage;
    } catch (e) {
      storage = null;
    }

    var ttlDays = parsePositiveInt(
      scriptEl && scriptEl.getAttribute('data-ttl-days'),
      DEFAULT_TTL_DAYS
    );
    var maxViews = parsePositiveInt(
      scriptEl && scriptEl.getAttribute('data-max-views'),
      DEFAULT_MAX_VIEWS
    );

    var now = Date.now();
    if (!shouldShow(storage, now, maxViews)) return;

    var base = null;
    try {
      base = resolveBase(scriptEl, window.location.href);
    } catch (e) {
      return;
    }
    if (!base) return;

    var lang = detectLang(document.documentElement && document.documentElement.lang);

    fetch(base + 'group.json', { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var copy = pickCopy(data, lang);
        if (!copy) return;
        var seenAt = Date.now();
        if (!shouldShow(storage, seenAt, maxViews)) return;
        recordView(storage, seenAt, ttlDays);
        mountBar(copy, storage, ttlDays);
      })
      .catch(function () {
        // Silent failure: never break the host page if group.json is unavailable.
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
