import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUP = JSON.parse(fs.readFileSync(path.join(ROOT, 'group.json'), 'utf8'));
const SOURCE = fs.readFileSync(path.join(ROOT, 'license-bar.js'), 'utf8');

function loadLicenseBar() {
  const sandbox = { URL };
  vm.runInNewContext(SOURCE, sandbox, { filename: 'license-bar.js' });
  assert.ok(sandbox.licenseBar, 'licenseBar API should attach when document is undefined');
  return sandbox.licenseBar;
}

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    dump() { return Object.fromEntries(map); }
  };
}

function makeBrokenStorage() {
  return {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  };
}

test('pickCopy returns pt and en copy from group.json and rejects invalid data', () => {
  const lb = loadLicenseBar();
  const pt = lb.pickCopy(GROUP, 'pt');
  assert.equal(pt.url, 'https://ocarroeletrico.com/licenciamento/');
  assert.ok(pt.notice.length > 10);
  assert.ok(pt.cta.length > 3);
  assert.ok(pt.dismiss.length > 3);
  assert.ok(pt.label.length > 3);

  const en = lb.pickCopy(GROUP, 'en');
  assert.equal(en.url, 'https://ocarroeletrico.com/en/licensing/');
  assert.ok(en.notice.includes('licence'));

  assert.equal(lb.pickCopy({}, 'pt'), null);
  assert.equal(
    lb.pickCopy({ license: { ...GROUP.license, url: { pt: 'javascript:alert(1)', en: 'http://example.com/' } } }, 'pt'),
    null
  );
  assert.equal(
    lb.pickCopy({ license: { ...GROUP.license, url: { pt: 'http://ocarroeletrico.com/', en: 'http://ocarroeletrico.com/' } } }, 'en'),
    null
  );
});

test('default maxViews=1 shows once and stays acknowledged for 90 days', () => {
  const lb = loadLicenseBar();
  const storage = makeStorage();
  const t0 = 1700000000000;
  const day = 86400000;

  assert.equal(lb.shouldShow(storage, t0), true);
  lb.recordView(storage, t0);

  const raw = storage.getItem(lb.ACK_KEY);
  assert.ok(raw, 'should write oce.license.ack');
  const parsed = JSON.parse(raw);
  assert.equal(parsed.views, 1);
  assert.equal(parsed.dismissed, false);
  assert.equal(parsed.until, t0 + 90 * day);

  assert.equal(lb.shouldShow(storage, t0 + 1000), false);
  assert.equal(lb.shouldShow(storage, t0 + 89 * day), false);
  assert.equal(lb.shouldShow(storage, t0 + 90 * day), true);
});

test('maxViews=3 shows three times, or stops immediately on dismiss', () => {
  const lb = loadLicenseBar();
  const storage = makeStorage();
  const t0 = 1700000000000;

  assert.equal(lb.shouldShow(storage, t0, 3), true);
  lb.recordView(storage, t0, 90);
  assert.equal(lb.shouldShow(storage, t0 + 1000, 3), true);
  lb.recordView(storage, t0 + 1000, 90);
  assert.equal(lb.shouldShow(storage, t0 + 2000, 3), true);
  lb.recordView(storage, t0 + 2000, 90);
  assert.equal(lb.shouldShow(storage, t0 + 3000, 3), false);

  const s2 = makeStorage();
  assert.equal(lb.shouldShow(s2, t0, 3), true);
  lb.recordView(s2, t0, 90);
  lb.recordDismiss(s2, t0 + 500, 90);
  assert.equal(lb.shouldShow(s2, t0 + 1000, 3), false);

  // A delayed recordView from another tab must not clear an unexpired dismissal.
  const kept = lb.recordView(s2, t0 + 1500, 90);
  assert.equal(kept.dismissed, true);
  assert.equal(lb.shouldShow(s2, t0 + 2000, 3), false);
});

test('handles broken or corrupted localStorage without throwing', () => {
  const lb = loadLicenseBar();
  const broken = makeBrokenStorage();
  assert.equal(lb.shouldShow(broken, 1000), true);
  assert.doesNotThrow(() => lb.recordView(broken, 1000));
  assert.doesNotThrow(() => lb.recordDismiss(broken, 1000));

  const corrupt = makeStorage({ [lb.ACK_KEY]: '{not-json' });
  assert.equal(lb.readAck(corrupt, 1000), null);
  assert.equal(lb.shouldShow(corrupt, 1000), true);
});

test('isSkippedPath skips legal and licensing pages only', () => {
  const lb = loadLicenseBar();
  for (const p of ['/privacidade/', '/en/privacy/', '/condicoes', '/en/terms.html', '/licenciamento/', '/en/licensing/', '/aviso-legal/', '/legal']) {
    assert.equal(lb.isSkippedPath(p), true, `expected skip for ${p}`);
  }
  for (const p of ['/', '/comparar/', '/en/', '/en/stations', '/a/b/licenciamento/']) {
    assert.equal(lb.isSkippedPath(p), false, `expected show for ${p}`);
  }
});

test('resolveBase enforces same-origin and normalizes trailing slash', () => {
  const lb = loadLicenseBar();
  const page = 'https://ceme.ocarroeletrico.com/comparar/';
  assert.equal(
    lb.resolveBase({ src: 'https://ceme.ocarroeletrico.com/license-bar.js', getAttribute: () => null }, page),
    'https://ceme.ocarroeletrico.com/'
  );
  assert.equal(
    lb.resolveBase({ src: '', getAttribute: () => '/assets' }, page),
    'https://ceme.ocarroeletrico.com/assets/'
  );
  assert.equal(
    lb.resolveBase({ src: '', getAttribute: () => 'https://evil.example/' }, page),
    null
  );
});

test('detectLang defaults to pt and recognizes en prefixes', () => {
  const lb = loadLicenseBar();
  assert.equal(lb.detectLang('pt-PT'), 'pt');
  assert.equal(lb.detectLang(''), 'pt');
  assert.equal(lb.detectLang('en'), 'en');
  assert.equal(lb.detectLang('en-GB'), 'en');
});
