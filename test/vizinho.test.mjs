import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUP = JSON.parse(fs.readFileSync(path.join(ROOT, 'group.json'), 'utf8'));
const SOURCE = fs.readFileSync(path.join(ROOT, 'vizinho.js'), 'utf8');

function loadVizinho() {
  const sandbox = { URL };
  vm.runInNewContext(SOURCE, sandbox, { filename: 'vizinho.js' });
  assert.ok(sandbox.vizinho, 'vizinho API should attach when document is undefined');
  return sandbox.vizinho;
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

function makeSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('eligibleSites includes all 9 public sites including renovaveis, cabosolto & pano and excludes ampere & current', () => {
  const v = loadVizinho();
  const all = v.eligibleSites(GROUP.sites, '');
  const ids = Array.from(all, (s) => s.id);
  assert.deepEqual(ids, ['carro', 'renovaveis', 'ohmigo', 'voltaria', 'ceme', 'nap', 'oop', 'cabosolto', 'pano']);

  const fromCarro = v.eligibleSites(GROUP.sites, 'carro').map((s) => s.id);
  assert.equal(fromCarro.length, 8);
  assert.ok(!fromCarro.includes('carro'));
  assert.ok(fromCarro.includes('renovaveis'));
  assert.ok(fromCarro.includes('cabosolto'));
  assert.ok(fromCarro.includes('pano'));
  assert.ok(!fromCarro.includes('ampere'));
});

test('eligibleSites rejects unsafe URLs, malformed ids, and bad mascot paths', () => {
  const v = loadVizinho();
  const base = GROUP.sites[0];
  const bad = [
    { ...base, id: 'bad1', url: 'javascript:alert(1)' },
    { ...base, id: 'bad2', url: 'http://ocarroeletrico.com/' },
    { ...base, id: '../evil', url: 'https://ocarroeletrico.com/' },
    { ...base, id: 'bad3', mascot: { ...base.mascot, file: '../secrets.svg' } },
    { ...base, id: 'bad4', mascot: { ...base.mascot, file: 'https://evil.test/x.svg' } },
    { ...base, id: 'bad5', short: null },
    { ...base, id: 'bad6', private: true }
  ];
  assert.deepEqual(Array.from(v.eligibleSites(bad, '')), []);
});

test('detectCurrentSite uses explicit id or falls back to hostname', () => {
  const v = loadVizinho();
  assert.equal(v.detectCurrentSite(GROUP.sites, 'nap', 'ocarroeletrico.com'), 'nap');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'www.OCarroEletrico.com'), 'carro');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'postos.ocarroeletrico.com'), 'nap');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'cabosolto.ocarroeletrico.com'), 'cabosolto');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'renovaveis.net'), 'renovaveis');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'panoramax.ocarroeletrico.com'), 'pano');
  assert.equal(v.detectCurrentSite(GROUP.sites, '', 'localhost'), '');
});

test('isSkippedPath skips group and legal pages in PT and EN only', () => {
  const v = loadVizinho();
  for (const p of [
    '/grupo', '/grupo/', '/en/grupo/', '/en/group', '/grupo.html',
    '/privacidade/', '/en/privacy/', '/condicoes', '/en/terms',
    '/suporte/', '/en/support', '/aviso-legal', '/legal/'
  ]) {
    assert.equal(v.isSkippedPath(p), true, `expected skip for ${p}`);
  }
  for (const p of ['/', '/en/', '/carregar-em-casa/', '/simulador', '/explorar.html', '/grupo/extra']) {
    assert.equal(v.isSkippedPath(p), false, `expected keep for ${p}`);
  }
});

test('resolveLang maps English tags to en and everything else to pt', () => {
  const v = loadVizinho();
  assert.equal(v.resolveLang('en'), 'en');
  assert.equal(v.resolveLang('en-GB'), 'en');
  assert.equal(v.resolveLang('EN-US'), 'en');
  assert.equal(v.resolveLang('pt-PT'), 'pt');
  assert.equal(v.resolveLang('pt'), 'pt');
  assert.equal(v.resolveLang(''), 'pt');
  assert.equal(v.resolveLang(undefined), 'pt');
});

test('pickNeighbour keeps the same neighbour during one visit', () => {
  const v = loadVizinho();
  const local = makeStorage();
  const session = makeStorage();
  const rng = makeSeededRng(7);

  const first = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    localStorage: local,
    sessionStorage: session,
    rng
  });
  const second = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    localStorage: local,
    sessionStorage: session,
    rng
  });
  assert.ok(first);
  assert.equal(second.id, first.id);
});

test('pickNeighbour cycles through all 8 neighbours without repeats before reshuffling', () => {
  const v = loadVizinho();
  const local = makeStorage();
  const rng = makeSeededRng(123);

  const firstCycle = [];
  for (let i = 0; i < 8; i++) {
    const pick = v.pickNeighbour(GROUP.sites, {
      currentId: 'carro',
      localStorage: local,
      sessionStorage: makeStorage(),
      rng
    });
    firstCycle.push(pick.id);
  }
  assert.equal(new Set(firstCycle).size, 8);
  assert.ok(firstCycle.includes('cabosolto'));
  assert.ok(firstCycle.includes('pano'));
  assert.ok(!firstCycle.includes('carro'));
  assert.ok(!firstCycle.includes('ampere'));

  // Visit #9 starts a new deck and must not immediately repeat visit #8.
  const ninth = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    localStorage: local,
    sessionStorage: makeStorage(),
    rng
  });
  assert.notEqual(ninth.id, firstCycle[7]);
});

test('pickNeighbour avoids advertising the referrer site even when it is last in queue', () => {
  const v = loadVizinho();
  const local = makeStorage({
    'oce.vizinho.queue': JSON.stringify(['ohmigo']),
    'oce.vizinho.last': 'nap'
  });

  const pick = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    referrer: 'https://ohmigo.ocarroeletrico.com/en',
    localStorage: local,
    sessionStorage: makeStorage(),
    rng: makeSeededRng(9)
  });
  assert.notEqual(pick.id, 'ohmigo');
  assert.notEqual(pick.id, 'nap');
  // ohmigo stays pending at the head of the queue alongside the remaining
  // shuffled alternatives for repeated visits from the same referrer.
  const rest = JSON.parse(local.getItem('oce.vizinho.queue'));
  assert.equal(rest[0], 'ohmigo');
  assert.equal(rest.length, 7);
  assert.ok(!rest.includes(pick.id));
});

test('pickNeighbour rotates all alternatives across repeated visits from the same referrer', () => {
  const v = loadVizinho();
  const local = makeStorage({
    'oce.vizinho.queue': JSON.stringify(['ohmigo']),
    'oce.vizinho.last': 'nap'
  });
  const rng = makeSeededRng(17);

  const seen = [];
  for (let i = 0; i < 7; i++) {
    const pick = v.pickNeighbour(GROUP.sites, {
      currentId: 'carro',
      referrer: 'https://ohmigo.ocarroeletrico.com/',
      localStorage: local,
      sessionStorage: makeStorage(),
      rng
    });
    assert.notEqual(pick.id, 'ohmigo');
    seen.push(pick.id);
  }
  assert.equal(new Set(seen).size, 7);

  // Next visit from a different referrer picks the pending ohmigo.
  const next = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    referrer: '',
    localStorage: local,
    sessionStorage: makeStorage(),
    rng
  });
  assert.equal(next.id, 'ohmigo');
});

test('pickNeighbour replaces saved session neighbour when returning from that same site', () => {
  const v = loadVizinho();
  const local = makeStorage();
  const session = makeStorage({ 'oce.vizinho.visit': 'ohmigo' });

  // Internal navigation keeps ohmigo.
  const internal = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    referrer: 'https://ocarroeletrico.com/carregar-em-casa/',
    localStorage: local,
    sessionStorage: session,
    rng: makeSeededRng(19)
  });
  assert.equal(internal.id, 'ohmigo');

  // Returning from ohmigo in the same tab picks and saves another neighbour.
  const returned = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    referrer: 'https://ohmigo.ocarroeletrico.com/',
    localStorage: local,
    sessionStorage: session,
    rng: makeSeededRng(19)
  });
  assert.notEqual(returned.id, 'ohmigo');
  assert.equal(session.getItem('oce.vizinho.visit'), returned.id);
});

test('pickNeighbour avoids both referrer and previous pick on queue refill', () => {
  const v = loadVizinho();
  // Run across many seeds with an empty queue, previous pick voltaria, and
  // referrer ohmigo: every refill must avoid both voltaria and ohmigo.
  for (let seed = 1; seed <= 40; seed++) {
    const local = makeStorage({
      'oce.vizinho.queue': JSON.stringify([]),
      'oce.vizinho.last': 'voltaria'
    });
    const pick = v.pickNeighbour(GROUP.sites, {
      currentId: 'carro',
      referrer: 'https://ohmigo.ocarroeletrico.com/',
      localStorage: local,
      sessionStorage: makeStorage(),
      rng: makeSeededRng(seed)
    });
    assert.notEqual(pick.id, 'ohmigo', `seed ${seed} picked referrer`);
    assert.notEqual(pick.id, 'voltaria', `seed ${seed} repeated last pick`);
    // Remaining queue retains all 6 unpicked neighbours (including ohmigo and voltaria).
    const rest = JSON.parse(local.getItem('oce.vizinho.queue'));
    assert.equal(rest.length, 7);
    assert.ok(rest.includes('ohmigo'));
    assert.ok(rest.includes('voltaria'));
  }
});

test('pickNeighbour recovers from corrupt queue and throwing storage', () => {
  const v = loadVizinho();
  const corrupt = makeStorage({ 'oce.vizinho.queue': '{not json' });
  const pick1 = v.pickNeighbour(GROUP.sites, {
    currentId: 'nap',
    localStorage: corrupt,
    sessionStorage: makeStorage(),
    rng: makeSeededRng(3)
  });
  assert.ok(pick1 && pick1.id !== 'nap');

  const pick2 = v.pickNeighbour(GROUP.sites, {
    currentId: 'nap',
    localStorage: makeBrokenStorage(),
    sessionStorage: makeBrokenStorage(),
    rng: makeSeededRng(5)
  });
  assert.ok(pick2 && pick2.id !== 'nap');
});

test('pickNeighbour ignores inherited Object.prototype names in storage', () => {
  const v = loadVizinho();
  const local = makeStorage({
    'oce.vizinho.queue': JSON.stringify(['constructor', '__proto__', 'toString'])
  });
  const session = makeStorage({
    'oce.vizinho.visit': 'constructor'
  });
  const pick = v.pickNeighbour(GROUP.sites, {
    currentId: 'carro',
    localStorage: local,
    sessionStorage: session,
    rng: makeSeededRng(11)
  });
  assert.ok(pick && typeof pick === 'object');
  assert.ok(['renovaveis', 'ohmigo', 'voltaria', 'ceme', 'nap', 'oop', 'cabosolto', 'pano'].includes(pick.id));
});

test('parseNonNegInt and parsePosNum handle absent, empty, zero and invalid values', () => {
  const v = loadVizinho();
  assert.equal(v.parseNonNegInt(null, 4000), 4000);
  assert.equal(v.parseNonNegInt(undefined, 4000), 4000);
  assert.equal(v.parseNonNegInt('', 4000), 4000);
  assert.equal(v.parseNonNegInt('   ', 4000), 4000);
  assert.equal(v.parseNonNegInt('0', 4000), 0);
  assert.equal(v.parseNonNegInt('2500', 4000), 2500);
  assert.equal(v.parseNonNegInt('-1', 4000), 4000);
  assert.equal(v.parseNonNegInt('abc', 4000), 4000);

  assert.equal(v.parsePosNum(null, 7), 7);
  assert.equal(v.parsePosNum('', 7), 7);
  assert.equal(v.parsePosNum('0', 7), 7);
  assert.equal(v.parsePosNum('14', 7), 14);
});

test('normalizeBaseUrl preserves explicit directory and enforces same-origin', () => {
  const v = loadVizinho();
  assert.equal(
    v.normalizeBaseUrl('/brand', 'https://ocarroeletrico.com/vizinho.js', 'https://ocarroeletrico.com/en/'),
    'https://ocarroeletrico.com/brand/'
  );
  assert.equal(
    v.normalizeBaseUrl('/brand/', 'https://ocarroeletrico.com/vizinho.js', 'https://ocarroeletrico.com/en/'),
    'https://ocarroeletrico.com/brand/'
  );
  assert.equal(
    v.normalizeBaseUrl(null, 'https://voltaria.ocarroeletrico.com/vizinho.js', 'https://voltaria.ocarroeletrico.com/en/glossary/'),
    'https://voltaria.ocarroeletrico.com/'
  );
  assert.equal(
    v.normalizeBaseUrl('https://evil.example/brand', null, 'https://ocarroeletrico.com/'),
    null
  );
});

test('snooze respects expiry window and ignores throwing storage', () => {
  const v = loadVizinho();
  const local = makeStorage();
  const t0 = 1_700_000_000_000;
  assert.equal(v.isSnoozed(local, 7, t0), false);
  v.setSnooze(local, t0);
  assert.equal(v.isSnoozed(local, 7, t0 + 6 * 864e5), true);
  assert.equal(v.isSnoozed(local, 7, t0 + 7 * 864e5), false);
  assert.equal(v.isSnoozed(makeBrokenStorage(), 7, t0), false);
});
