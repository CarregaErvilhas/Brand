import test from 'node:test';
import assert from 'node:assert/strict';
import { readPoint } from '../volta-ui.js';
import { LEAD_CREDIT, LIMITS, decodeTrip, encodeTrip, goLinks, kmBetween, missions, plan, resume, routeLinks, sendLinks, tripAnswer } from '../volta.js';

const START = { lat: 41.157, lon: -8.579 };
// Around the start: dy and dx in thousandths of a degree (about 111 and 84 m).
const at = (dy, dx) => [START.lat + dy / 1000, START.lon + dx / 1000];
const site = (id, dy, dx, photo = 0, ...rest) => [id, ...at(dy, dx), 1, photo, id, ...rest];
const row = (oop, dy, dx, over = {}) => ({ id: oop, oop, lat: at(dy, dx)[0], lon: at(dy, dx)[1], raw: ['Aceita cartao?'], tasks: ['card'], el: 'node/1', ...over });
const places = (...sites) => missions({ sites }, { rows: [] });

test('missions: places without a photo, and questions on the place they are about', () => {
  const list = missions(
    { sites: [site('HUB-w1', 0, 0), site('EDP-PRT-00001', 10, 0, 1), site('OSM-n2', 20, 0, 0, 'unconfirmed')] },
    { rows: [
      row('EDP-PRT-00009', 0.03, 0), // another id, about 3 m from HUB-w1
      row('OSM-n2', 20, 0),
      row('EDP-PRT-00001', 10, 0), // has a photo, still has a question
      row('CNF-1', 30, 0, { lead: { found: 'empty' } }),
      row('CNF-2', 40, 0, { lead: { found: null, place: 'Hotel' }, el: undefined }),
      row(null, 50, 0),
      row('EDP-PRT-00003', 60, 0, { raw: [] }),
    ] },
  );
  assert.deepEqual(list.map((p) => [p.id, p.photo, p.maybe, p.asks.map((a) => a.id)]), [
    ['HUB-w1', true, false, ['EDP-PRT-00009']],
    ['EDP-PRT-00001', false, false, ['EDP-PRT-00001']],
    ['OSM-n2', true, true, ['OSM-n2']],
    ['CNF-2', false, true, ['CNF-2']],
  ]);
  assert.equal(list[3].name, 'Hotel');
  assert.equal(list[3].asks[0].lead, true);
  assert.deepEqual(missions(null, null), []);
});

test('missions: a question only moves to a nearby place when it is clearly the same one', () => {
  // 33 m away: another charger can be there, so it keeps its own stop.
  const far = missions({ sites: [site('HUB-w1', 0, 0)] }, { rows: [row('EDP-PRT-00009', 0.3, 0)] });
  assert.deepEqual(far.map((p) => [p.id, p.asks.map((a) => a.id)]), [['HUB-w1', []], ['EDP-PRT-00009', ['EDP-PRT-00009']]]);
  // Between two places 11 m apart, nearly the same distance to both: neither.
  const between = missions({ sites: [site('HUB-w1', 0, 0), site('HUB-w2', 0.1, 0)] }, { rows: [row('EDP-PRT-00009', 0.05, 0)] });
  assert.deepEqual(between.map((p) => [p.id, p.asks.map((a) => a.id)]), [
    ['HUB-w1', []], ['HUB-w2', []], ['EDP-PRT-00009', ['EDP-PRT-00009']],
  ]);
  // 2 m from one and 4 m from another: clearly the first.
  const near = missions({ sites: [site('HUB-w1', 0, 0), site('HUB-w2', 0.054, 0)] }, { rows: [row('EDP-PRT-00009', 0.018, 0)] });
  assert.deepEqual(near.map((p) => [p.id, p.asks.map((a) => a.id)]), [
    ['HUB-w1', ['EDP-PRT-00009']], ['HUB-w2', []],
  ]);
});

test('missions: a place found empty is not visited again, unless it is a station', () => {
  const rows = ['CNF-1', 'EDP-PRT-00001'].map((id, i) => row(id, 10 * i, 0, { lead: { found: 'empty' } }));
  const list = missions({ sites: [site('CNF-1', 0, 0, 0, 'unconfirmed'), site('EDP-PRT-00001', 10, 0)] }, { rows });
  assert.deepEqual(list.map((p) => [p.id, p.photo, p.asks.length]), [['EDP-PRT-00001', true, 0]]);
});

test('missions: a question stays on its stop when the photo arrives', () => {
  const ask = { rows: [row('EDP-PRT-00009', 0.03, 0)] };
  const trip = { ids: ['HUB-w1'], mode: 'foot' };
  for (const photo of [0, 1]) {
    const t = resume(missions({ sites: [site('HUB-w1', 0, 0, photo)] }, ask), trip);
    assert.deepEqual([t.gone, t.stops[0].photo, t.stops[0].asks[0].id], [0, !photo, 'EDP-PRT-00009']);
  }
  assert.equal(resume(missions({ sites: [site('HUB-w1', 0, 0, 1)] }, { rows: [] }), trip).gone, 1);
});

test('resume: an old shared link still finds a question now at its own stop', () => {
  // 33 m away: the question keeps its own stop, but links from the old 60 m
  // rule name HUB-w1 and must not lose it.
  const ask = { rows: [row('EDP-PRT-00009', 0.3, 0)] };
  const withPhoto = resume(missions({ sites: [site('HUB-w1', 0, 0, 0)] }, ask), { ids: ['HUB-w1'], mode: 'foot' });
  assert.deepEqual([withPhoto.gone, withPhoto.stops.map((s) => [s.id, s.photo, s.asks.map((a) => a.id)])], [
    0, [['HUB-w1', true, ['EDP-PRT-00009']]],
  ]);
  const onlyAsk = resume(missions({ sites: [site('HUB-w1', 0, 0, 1)] }, ask), { ids: ['HUB-w1'], mode: 'foot' });
  assert.deepEqual([onlyAsk.gone, onlyAsk.stops.map((s) => [s.id, s.photo, s.asks.map((a) => a.id)])], [
    0, [['HUB-w1', false, ['EDP-PRT-00009']]],
  ]);
  // A link that names both keeps them apart in either order, so a mark on the
  // station is not a mark on the question.
  for (const ids of [['HUB-w1', 'EDP-PRT-00009'], ['EDP-PRT-00009', 'HUB-w1']]) {
    const both = resume(missions({ sites: [site('HUB-w1', 0, 0, 0)] }, ask), { ids, mode: 'foot' });
    assert.deepEqual(both.stops.map((s) => [s.id, s.photo, s.asks.map((a) => a.id)]).sort(), [
      ['EDP-PRT-00009', false, ['EDP-PRT-00009']],
      ['HUB-w1', true, []],
    ]);
  }
});

test('resume: a full 24-stop link with a vanished station stays writable', () => {
  // 24 stations in a line, the first gone from the missions; two questions
  // 33 m on either side of it used to share that station id.
  const sites = Array.from({ length: 24 }, (_, i) => site(`HUB-${i}`, i, 0, i ? 0 : 1));
  const rows = [row('EDP-PRT-00009', -0.3, 0), row('EDP-PRT-00010', 0.3, 0)];
  const list = missions({ sites }, { rows });
  const ids = Array.from({ length: 24 }, (_, i) => `HUB-${i}`);
  const t = resume(list, { ids, mode: 'foot' });
  assert.equal(t.stops.length, LIMITS.stops);
  const first = t.stops.find((s) => s.id === 'HUB-0');
  assert.deepEqual(first.asks.map((a) => a.id), ['EDP-PRT-00009', 'EDP-PRT-00010']);
  assert.doesNotThrow(() => encodeTrip('foot', t.stops));
});

test('missions: a question on a station with a photo is not moved to a place next to it', () => {
  const list = missions({ sites: [site('CNF-1', 0.1, 0, 0, 'unconfirmed'), site('EDP-PRT-00001', 0, 0, 1)] }, { rows: [row('EDP-PRT-00001', 0, 0)] });
  assert.deepEqual(list.map((p) => [p.id, p.asks.map((a) => a.id)]), [['CNF-1', []], ['EDP-PRT-00001', ['EDP-PRT-00001']]]);
});

test('missions: bad rows are left out; a file with none that can be read is refused', () => {
  const bad = [null, 'x', {}, [null, 41, -8], ['EDP-PRT-00002', '41', null]];
  const list = missions({ sites: [...bad, site('EDP-PRT-00001', 0, 0)] }, { rows: [null, 'x', {}, row('CNF-1', 9, 0, { raw: 'x' }), row('CNF-2', 5, 0)] });
  assert.deepEqual(list.map((p) => p.id), ['EDP-PRT-00001', 'CNF-2']);
  assert.throws(() => missions({ sites: bad }, null), TypeError);
  for (const rows of [[null], ['x'], [row('CNF-1', 9, 0, { raw: 'x' })]]) assert.throws(() => missions({ sites: [site('EDP-PRT-00001', 0, 0)] }, { rows }), TypeError);
});

test('plan: stays inside the time and the distance, both ways counted', () => {
  const all = places(...Array.from({ length: 80 }, (_, i) => site(`EDP-PRT-${i}`, (i % 9) * 3 - 12, Math.floor(i / 9) * 4 - 16)));
  for (const mode of ['foot', 'micro', 'car']) {
    for (const limit of [{ minutes: 30 }, { minutes: 90 }, { km: 3 }, { minutes: 120, km: 2 }]) {
      const t = plan(all, { start: START, mode, ...limit });
      assert.ok(t.stops.length > 0, JSON.stringify({ mode, limit }));
      assert.ok(t.stops.length <= LIMITS.stops);
      assert.ok(t.minutes <= (limit.minutes ?? Infinity) && t.km <= (limit.km ?? Infinity));
      const km = t.stops.reduce((n, s) => n + s.legKm, t.backKm);
      const min = t.stops.reduce((n, s) => n + s.legMinutes + s.stopMinutes, t.backMinutes);
      assert.ok(Math.abs(km - t.km) < 1e-6 && Math.abs(min - t.minutes) < 1e-6);
      assert.equal(new Set(t.stops.map((s) => s.id)).size, t.stops.length);
    }
  }
});

test('plan: the same input gives the same trip, whatever the order of the places', () => {
  const all = places(...Array.from({ length: 40 }, (_, i) => site(`EDP-PRT-${i}`, (i * 7) % 23 - 11, (i * 5) % 19 - 9)));
  const ids = (list) => plan(list, { start: START, mode: 'foot', minutes: 90 }).stops.map((s) => s.id);
  assert.deepEqual(ids(all), ids([...all].reverse()));
});

test('plan: a question on the way is taken before a plain photo as far', () => {
  const list = missions({ sites: [site('EDP-PRT-00001', 5, 0), site('EDP-PRT-00002', -5, 0)] }, { rows: [row('EDP-PRT-00002', -5, 0)] });
  assert.equal(plan(list, { start: START, mode: 'foot', minutes: 60, stops: 1 }).stops[0].id, 'EDP-PRT-00002');
});

test('plan: skipped places stay out; nothing near gives an empty trip', () => {
  const list = places(site('EDP-PRT-00001', 2, 0), site('EDP-PRT-00002', 900, 0));
  assert.deepEqual(plan(list, { start: START, mode: 'foot', minutes: 60 }).stops.map((s) => s.id), ['EDP-PRT-00001']);
  const none = plan(list, { start: START, mode: 'foot', minutes: 60, skip: ['EDP-PRT-00001'] });
  assert.deepEqual([none.stops, none.km, none.minutes, none.backKm], [[], 0, 0, 0]);
});

test('plan: refuses what it cannot plan', () => {
  for (const bad of [
    { start: START, mode: 'boat', minutes: 60 }, { start: START, mode: 'constructor', minutes: 60 },
    { start: { lat: NaN, lon: 0 }, mode: 'car', minutes: 60 },
    { start: START, mode: 'car' }, { start: START, mode: 'car', minutes: 5 }, { start: START, mode: 'car', km: 9999 },
    { start: START, mode: 'car', minutes: NaN },
  ]) assert.throws(() => plan([], bad), RangeError);
});

test('routeLinks: splits at the limit, each part leaving from where the last ended', () => {
  const stops = Array.from({ length: 12 }, (_, i) => ({ lat: 41 + i / 100, lon: -8 }));
  const parts = (n) => routeLinks(START, stops, 'car', n).map((u) => new URL(u).searchParams);
  const nine = parts(9);
  assert.equal(nine.length, 2);
  assert.equal(nine[0].get('origin'), null);
  assert.equal(nine[0].get('waypoints').split('|').length, 9);
  assert.equal(nine[1].get('origin'), nine[0].get('destination'));
  assert.equal(nine[1].get('destination'), '41.157,-8.579');
  assert.ok(parts(3).every((q) => (q.get('waypoints') || '').split('|').length <= 3));
  assert.equal(routeLinks(START, stops.slice(0, 1), 'foot')[0].includes('travelmode=walking'), true);
});

test('links: a location and a station go to their own pages, answers to the question', () => {
  const hub = sendLinks({ id: 'HUB-w1', asks: [{ id: 'EDP-PRT-00009' }] }, 'pt');
  assert.equal(hub.photo, 'https://olhaoposto.ocarroeletrico.com/enviar?local=HUB-w1');
  assert.equal(hub.page, 'https://olhaoposto.ocarroeletrico.com/locais/HUB-w1');
  assert.deepEqual(hub.answers, ['https://olhaoposto.ocarroeletrico.com/postos/EDP-PRT-00009#comentarios']);
  const station = sendLinks({ id: 'EDP-PRT-00009', asks: [] }, 'en');
  assert.equal(station.photo, 'https://olhaoposto.ocarroeletrico.com/en/upload?posto=EDP-PRT-00009');
  assert.ok(goLinks(START, 'foot').google.endsWith('destination=41.157%2C-8.579&travelmode=walking'));
  assert.ok(goLinks(START, 'micro').google.endsWith('destination=41.157%2C-8.579&travelmode=bicycling'));
  assert.ok(goLinks(START, 'car').google.endsWith('destination=41.157%2C-8.579&travelmode=driving'));
  assert.ok(goLinks(START, 'foot').apple.endsWith('dirflg=w'));
  assert.ok(goLinks(START, 'micro').apple.endsWith('dirflg=b'));
  assert.ok(goLinks(START, 'car').apple.endsWith('dirflg=d'));
});

test('the share link carries the stops and not the start', () => {
  const hash = encodeTrip('foot', [{ id: 'HUB-w1' }, { id: 'OSM-n2' }]);
  assert.equal(hash, 'v1=foot;HUB-w1,OSM-n2');
  assert.deepEqual(decodeTrip('#' + hash), { mode: 'foot', ids: ['HUB-w1', 'OSM-n2'] });
  assert.deepEqual(decodeTrip('#v1=micro;HUB-w1'), { mode: 'micro', ids: ['HUB-w1'] });
  for (const bad of ['', null, '#v1=boat;HUB-w1', '#v1=car;', '#v1=car;<script>', '#x']) assert.equal(decodeTrip(bad), null);
  for (const [mode, stops] of [
    ['boat', [{ id: 'HUB-w1' }]], ['car', []], ['car', [{ id: 'x' }]], ['car', [{ id: '<b>' }]],
    ['car', Array.from({ length: LIMITS.stops + 1 }, (_, i) => ({ id: `EDP-PRT-${i}` }))],
  ]) assert.throws(() => encodeTrip(mode, stops), RangeError);
});

test('kmBetween: Porto to Lisbon', () => {
  assert.ok(Math.abs(kmBetween({ lat: 41.1496, lon: -8.611 }, { lat: 38.7223, lon: -9.1393 }) - 274) < 2);
});

test('resume: the stops still open, in order, without a start', () => {
  const list = places(site('EDP-PRT-00001', 2, 0), site('EDP-PRT-00002', 5, 0));
  const t = resume(list, { ids: ['EDP-PRT-00002', 'EDP-PRT-00777', 'EDP-PRT-00001'], mode: 'foot' });
  assert.deepEqual(t.stops.map((s) => s.id), ['EDP-PRT-00002', 'EDP-PRT-00001']);
  assert.equal(t.gone, 1);
  assert.equal(t.stops[0].legKm, null);
  assert.ok(t.stops[1].legKm > 0.3);
  assert.deepEqual([t.km, t.minutes, t.backKm, t.backMinutes], [null, null, null, null]);
  assert.equal(new URL(routeLinks(null, t.stops, 'foot')[0]).searchParams.get('destination'), `${list[0].lat},${list[0].lon}`);
  for (const mode of ['boat', 'constructor', null]) assert.throws(() => resume(list, { ids: ['EDP-PRT-00001'], mode }), RangeError);
});

test('readPoint: decimals, decimal commas and Google Maps links, never a name', () => {
  const p = { lat: 41.157, lon: -8.579 };
  for (const s of ['41.157, -8.579', '41.157 -8.579', '41,157 -8,579', '41,157; -8,579',
    'https://www.google.com/maps/@41.157,-8.579,17z', 'https://www.google.com/maps?q=41.157,-8.579',
    'https://www.google.com/maps/dir/?api=1&destination=41.157%2C-8.579',
    'https://www.google.com/maps/place/X/@40.1,-8.1,17z/data=!3d41.157!4d-8.579']) assert.deepEqual(readPoint(s), p, s);
  for (const s of ['https://www.google.com/maps/?q=40,-8', 'https://www.google.com/maps/@40,-8,12z', '40, -8', goLinks({ lat: 40, lon: -8 }, 'foot').google]) assert.deepEqual(readPoint(s), { lat: 40, lon: -8 }, s);
  assert.deepEqual(readPoint(goLinks({ lat: 40, lon: -8.5 }, 'car').google), { lat: 40, lon: -8.5 });
  for (const s of ['https://example.com/?size=40,8', 'https://example.com/?size=40,8.5', '', 'Porto', '41.157', '91.5, 8.1', 'https://maps.app.goo.gl/abc', 'https://x/%']) assert.equal(readPoint(s), null, s);
});

test('tripAnswer: what each stop needs, where to send it, and the credit of a lead', () => {
  const list = missions({ sites: [site('EDP-PRT-00001', 2, 0)] }, { rows: [row('CNF-1', 4, 0, { lead: { place: 'Hotel' } })] });
  const opts = { start: START, mode: 'foot' };
  const a = tripAnswer(plan(list, { ...opts, minutes: 60 }), { ...opts, lang: 'en', page: 'https://x/trip' });
  const [photo, lead] = [a.stops.find((s) => s.id === 'EDP-PRT-00001'), a.stops.find((s) => s.id === 'CNF-1')];
  assert.deepEqual(photo.needs, ['photo']);
  assert.ok(photo.send_photo.endsWith('/en/upload?posto=EDP-PRT-00001') && !photo.questions);
  assert.deepEqual(lead.needs, ['answer']);
  assert.equal(lead.may_have_no_charger, true);
  assert.equal(lead.questions[0].credit.name, LEAD_CREDIT.name);
  assert.deepEqual(decodeTrip(new URL(a.trip_page).hash).ids, a.stops.map((s) => s.id));
  const none = tripAnswer(plan([], { ...opts, minutes: 60 }), { ...opts, page: 'https://x/trip' });
  assert.deepEqual([none.stops, none.trip_page, none.google_maps], [[], undefined, undefined]);
});
