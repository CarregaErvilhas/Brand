// volta-ui.js in a small fake DOM: the form, the trip, the app selector, marks,
// local state, geocoding and the language switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './dom.mjs';
import { mount } from '../volta-ui.js';

const START = { lat: 41.157, lon: -8.579 };
const at = (dy, dx) => [START.lat + dy / 1000, START.lon + dx / 1000];
const site = (id, dy, dx, photo = 0, state) => [id, ...at(dy, dx), 1, photo, id, ...(state ? [state] : [])];
const rows = (id, dy, dx, over = {}) => ({ oop: id, lat: at(dy, dx)[0], lon: at(dy, dx)[1], raw: ['Aceita cartao?'], tasks: ['card'], ...over });
const wait = () => new Promise((r) => setTimeout(r, 0));

function start({ load, geocode = null, hash = '' } = {}) {
  const dom = makeDom();
  dom.location.hash = hash;
  const volta = mount(dom.root, {
    load: load || (async () => ({
      sites: { sites: [site('EDP-PRT-00001', 2, 0)] },
      confirm: { rows: [] },
    })),
    geocode,
  });
  const find = (text, at = dom.root) => dom.qa('button, a', at).find((e) => e.textContent.trim() === text);
  const submit = async () => {
    await dom.q('form').dispatch('submit', { preventDefault() {} });
    await wait();
  };
  const input = (value) => {
    const el = dom.q('#volta-from');
    el.value = value;
    return el.dispatch('input');
  };
  const pick = async (value) => {
    const s = dom.q('#volta-app');
    s.value = value;
    await s.dispatch('change');
  };
  return { ...dom, volta, find, submit, input, pick };
}

test('ui: the form plans a trip, updates the link and keeps the app and marks', async () => {
  const d = start();
  assert.ok(d.q('form'), 'the form is drawn first');
  assert.match(d.q('#volta-p').textContent, /app de mapas que escolheres/);
  await d.input('41.157, -8.579');
  await d.submit();
  assert.equal(d.location.hash, '#v1=foot;EDP-PRT-00001');
  assert.equal(d.q('.volta-stops').querySelector('.volta-stop').querySelector('h3').textContent, '1. EDP-PRT-00001');
  assert.match(d.q('.volta-progress').textContent, /^0 de 1 feitas$/);
  assert.equal(d.q('.volta-status').textContent, '');
  assert.deepEqual(JSON.parse(d.localStorage.getItem('oce.volta')).hash, 'v1=foot;EDP-PRT-00001');
  // Marks: done, undo, skipped.
  await d.find('Feita').dispatch('click');
  assert.match(d.q('.volta-progress').textContent, /^1 de 1 feitas\. Volta completa\. Obrigado!$/);
  assert.equal(d.q('.volta-status').textContent, d.q('.volta-progress').textContent);
  assert.match(d.localStorage.getItem('oce.volta'), /"EDP-PRT-00001":"done"/);
  await d.find('Repor').dispatch('click');
  assert.match(d.q('.volta-progress').textContent, /^0 de 1 feitas$/);
  await d.find('Saltar').dispatch('click');
  assert.match(d.q('.volta-progress').textContent, /^0 de 1 feitas$/);
  assert.match(d.localStorage.getItem('oce.volta'), /"EDP-PRT-00001":"skipped"/);
});

test('ui: the app selector changes the next-stop links and the whole-trip button', async () => {
  const d = start();
  await d.input('41.157, -8.579');
  await d.submit();
  const nav = () => d.q('.volta-stop').querySelector('.volta-row').querySelector('a');
  const whole = () => d.q('.volta-foot').querySelector('.volta-row');
  const first = () => whole().querySelector('a');
  assert.match(nav().getAttribute('href'), /^https:\/\/www\.google\.com\/maps\/dir\//);
  assert.match(first().getAttribute('href'), /^https:\/\/www\.google\.com\/maps\/dir\/\?/);
  assert.equal(first().textContent, 'Abrir tudo no Google Maps');

  await d.pick('apple');
  assert.match(nav().getAttribute('href'), /^https:\/\/maps\.apple\.com\/\?daddr=/);
  assert.match(first().getAttribute('href'), /^https:\/\/maps\.apple\.com\/\?daddr=/);
  assert.equal(first().textContent, 'Pr\u00f3xima paragem no Apple Maps');
  assert.match(whole().textContent, /S\u00f3 o Google Maps abre a volta toda/);
  assert.equal(JSON.parse(d.localStorage.getItem('oce.volta')).app, 'apple');
  assert.equal(whole().querySelectorAll('a').length, 1);

  await d.pick('waze');
  assert.match(nav().getAttribute('href'), /^https:\/\/waze\.com\/ul\?/);
  assert.match(first().getAttribute('href'), /^https:\/\/waze\.com\/ul\?/);
  assert.equal(first().textContent, 'Pr\u00f3xima paragem no Waze');

  await d.pick('osm');
  assert.match(nav().getAttribute('href'), /^https:\/\/www\.openstreetmap\.org\//);
  assert.match(first().getAttribute('href'), /^https:\/\/www\.openstreetmap\.org\//);

  await d.pick('google');
  assert.match(nav().getAttribute('href'), /^https:\/\/www\.google\.com\/maps\/dir\//);
  assert.equal(first().textContent, 'Abrir tudo no Google Maps');
});

test('ui: without the questions the trip says so, and a shared trip does not lose stops', async () => {
  const noQuestions = async () => ({ sites: { sites: [site('EDP-PRT-00001', 2, 0)] }, confirm: null });
  const d = start({ load: noQuestions });
  await d.input('41.157, -8.579');
  await d.submit();
  assert.ok(d.q('.volta-stop'));
  assert.match(d.q('.volta-head').textContent, /As perguntas n\u00e3o chegaram a carregar/);
  await d.find('Feita').dispatch('click');
  assert.match(d.localStorage.getItem('oce.volta'), /"EDP-PRT-00001":"blind"/);

  // A shared link with a stop that only exists through the questions.
  const shared = start({ load: noQuestions, hash: '#v1=foot;EDP-PRT-00001,CNF-1' });
  await wait();
  assert.equal(shared.q('form') !== null, true);
  assert.equal(shared.q('.volta-status').textContent, 'N\u00e3o conseguimos carregar as perguntas. Tenta outra vez daqui a pouco.');
  assert.equal(shared.q('.volta-stop'), null);

  // Partial without a missing stop: the trip opens with a note.
  const open = start({ load: noQuestions, hash: '#v1=foot;EDP-PRT-00001' });
  await wait();
  assert.ok(open.q('.volta-stop'));
  assert.match(open.q('.volta-head').textContent, /As perguntas n\u00e3o chegaram a carregar/);
});

test('ui: a shared trip restores marks whatever the order, prunes stale ids and switches language', async () => {
  const d = start({
    hash: '#v1=foot;EDP-PRT-00001,EDP-PRT-00002',
    load: async () => ({
      sites: { sites: [site('EDP-PRT-00001', 2, 0), site('EDP-PRT-00002', 5, 0)] },
      confirm: { rows: [] },
    }),
  });
  d.localStorage.setItem('oce.volta', JSON.stringify({
    app: 'google', hash: 'v1=foot;EDP-PRT-00002,EDP-PRT-00001', marks: { 'EDP-PRT-00002': 'done', 'GHOST-1': 'done' },
  }));
  await wait();
  assert.match(d.q('.volta-progress').textContent, /^1 de 2 feitas$/);
  assert.equal(d.q('.volta-stops').textContent.includes('NaN'), false);
  // Resumed from a shared link: no start, no way back, no diamond.
  assert.equal(d.q('.volta-end'), null);
  // The same trip, reordered: marks belong to the stops, not the order.
  assert.equal(d.qa('.volta-stop')[1].classList.contains('volta-past'), true);
  // Language switch redraws the trip in English.
  d.volta.setLang('en');
  assert.equal(d.q('.volta-head').querySelector('h2').textContent, 'Your trip');
  assert.match(d.q('.volta-progress').textContent, /^1 of 2 done$/);
  assert.equal(d.q('.volta-stops').textContent.includes('NaN'), false);
  // An anchor of the page is not a trip: the trip hash stays.
  d.location.hash = 'conteudo';
  await d.fireWindow('hashchange');
  assert.equal(d.location.hash, '#v1=foot;EDP-PRT-00001,EDP-PRT-00002');
  // Another trip replaces it.
  d.location.hash = 'v1=foot;EDP-PRT-00001';
  await d.fireWindow('hashchange');
  await wait();
  assert.equal(d.qa('.volta-stop').length, 1);
  assert.match(d.q('.volta-progress').textContent, /^0 of 1 done$/);
});

test('ui: geocoding a place, the location button and their errors', async () => {
  const calls = [];
  const d = start({
    geocode: async (text, lang) => { calls.push([text, lang]); return text === 'Porto' ? at(0, 0) && { lat: START.lat, lon: START.lon, name: 'Porto' } : null; },
  });
  // Coordinates do not ask Nominatim.
  await d.input('41.157, -8.579');
  await d.submit();
  assert.deepEqual(calls, []);
  await d.find('Novo jogo').dispatch('click');
  // A place name does, in the page's language.
  await d.input('Porto');
  await d.submit();
  assert.deepEqual(calls, [['Porto', 'pt']]);
  assert.ok(d.q('.volta-stop'));
  await d.find('Novo jogo').dispatch('click');
  await d.input('Nowhere');
  await d.submit();
  assert.equal(d.q('#volta-e').textContent, 'N\u00e3o encontr\u00e1mos esse s\u00edtio. Tenta outro nome, ou coordenadas.');
  assert.equal(d.q('#volta-from').getAttribute('aria-invalid'), 'true');

  // Location: error clears the start and says so; success sets it.
  d.geolocation.next = 'error';
  await d.find('Usar a minha localiza\u00e7\u00e3o').dispatch('click');
  assert.equal(d.q('#volta-e').textContent, 'N\u00e3o conseguimos saber onde est\u00e1s. Escreve o s\u00edtio em vez disso.');
  d.geolocation.next = 'ok';
  await d.find('Usar a minha localiza\u00e7\u00e3o').dispatch('click');
  assert.equal(d.q('.volta-ok').textContent, 'Sais de onde est\u00e1s.');
  await d.submit();
  assert.ok(d.q('.volta-stop'));
});
