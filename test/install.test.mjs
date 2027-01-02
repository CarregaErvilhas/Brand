import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'install.js'), 'utf8');

function loadPure() {
  const sandbox = {};
  vm.runInNewContext(SOURCE, sandbox, { filename: 'install.js' });
  return sandbox;
}

function makeFakeDom({ ua, hasAndroidApp = true, deferred = null }) {
  const listeners = { doc: {}, win: {} };
  const androidBlock = { hidden: true, attrs: { 'data-install-android-app': '' } };
  const androidHint = { hidden: true, attrs: { 'data-install-hint': 'android' }, getAttribute(k) { return this.attrs[k]; } };
  const iosHint = { hidden: true, attrs: { 'data-install-hint': 'ios-safari' }, getAttribute(k) { return this.attrs[k]; } };
  const statusEl = { textContent: 'old' };
  const dialog = {
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
    querySelector(sel) {
      if (sel === '[data-install-android-app]') return hasAndroidApp ? androidBlock : null;
      return null;
    },
    addEventListener() {},
  };
  const docElAttrs = {};
  const document = {
    readyState: 'complete',
    documentElement: {
      setAttribute(k, v) { docElAttrs[k] = v; },
    },
    getElementById(id) {
      if (id === 'install-dialog') return dialog;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '#install-dialog [data-install-android-app]') return hasAndroidApp ? [androidBlock] : [];
      if (sel === '#install-dialog [data-install-hint]') return [androidHint, iosHint];
      if (sel === '#install-dialog [data-install-url]') return [];
      if (sel === '#install-dialog [data-install-status]') return [statusEl];
      return [];
    },
    addEventListener(type, fn) { listeners.doc[type] = fn; },
  };
  const sandbox = {
    document,
    location: { href: 'https://postos.ocarroeletrico.com/' },
    navigator: { userAgent: ua, maxTouchPoints: 5 },
    matchMedia() { return { matches: false }; },
    addEventListener(type, fn) { listeners.win[type] = fn; },
    localStorage: { getItem() { return null; }, setItem() {} },
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(SOURCE, sandbox, { filename: 'install.js' });
  if (deferred && listeners.win.beforeinstallprompt) {
    listeners.win.beforeinstallprompt(deferred);
  }
  function click(attr) {
    const btn = {
      hasAttribute(k) { return k === attr; },
      closest() { return btn; },
    };
    listeners.doc.click({ target: btn });
  }
  return { dialog, androidBlock, androidHint, iosHint, docElAttrs, click };
}

test('installHint and isAndroidHint classify browsers accurately', () => {
  const { installHint, isAndroidHint } = loadPure();
  assert.equal(installHint('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130.0 Mobile'), 'android');
  assert.equal(installHint('Mozilla/5.0 (Linux; Android 14) SamsungBrowser/25.0'), 'samsung');
  assert.equal(installHint('Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0'), 'android-firefox');
  assert.equal(installHint('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36'), 'in-app');
  assert.equal(installHint('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'), 'ios-safari');
  assert.equal(installHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', 0), 'desktop');
  assert.equal(installHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', 5), 'ios-safari');

  assert.equal(isAndroidHint('android'), true);
  assert.equal(isAndroidHint('samsung'), true);
  assert.equal(isAndroidHint('android-firefox'), true);
  assert.equal(isAndroidHint('in-app'), false);
  assert.equal(isAndroidHint('ios-safari'), false);
  assert.equal(isAndroidHint('desktop'), false);
});

test('on Android with [data-install-android-app], open shows native app block before PWA prompt', () => {
  let prompted = false;
  const deferred = {
    preventDefault() {},
    prompt() { prompted = true; },
    userChoice: Promise.resolve({ outcome: 'dismissed' }),
  };
  const dom = makeFakeDom({
    ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130.0 Mobile',
    hasAndroidApp: true,
    deferred,
  });

  dom.click('data-install-open');
  assert.equal(dom.dialog.open, true);
  assert.equal(dom.androidBlock.hidden, false);
  assert.equal(dom.androidHint.hidden, true);
  assert.equal(prompted, false, 'must not trigger browser PWA prompt before user picks PWA');

  dom.click('data-install-pwa');
  assert.equal(prompted, true, 'secondary PWA button must trigger deferred browser prompt');
  assert.equal(dom.dialog.open, false);
});

test('on Android without deferred prompt, [data-install-pwa] switches dialog to browser steps', () => {
  const dom = makeFakeDom({
    ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130.0 Mobile',
    hasAndroidApp: true,
  });

  dom.click('data-install-open');
  assert.equal(dom.androidBlock.hidden, false);
  assert.equal(dom.androidHint.hidden, true);

  dom.click('data-install-pwa');
  assert.equal(dom.dialog.open, true);
  assert.equal(dom.androidBlock.hidden, true);
  assert.equal(dom.androidHint.hidden, false);
});

test('on Android without [data-install-android-app], open keeps existing direct PWA prompt', () => {
  let prompted = false;
  const deferred = {
    preventDefault() {},
    prompt() { prompted = true; },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  };
  const dom = makeFakeDom({
    ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130.0 Mobile',
    hasAndroidApp: false,
    deferred,
  });

  dom.click('data-install-open');
  assert.equal(prompted, true);
});

test('on iOS, open shows ios-safari steps and keeps [data-install-android-app] hidden', () => {
  const dom = makeFakeDom({
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    hasAndroidApp: true,
  });

  dom.click('data-install-open');
  assert.equal(dom.dialog.open, true);
  assert.equal(dom.androidBlock.hidden, true);
  assert.equal(dom.iosHint.hidden, false);
});
