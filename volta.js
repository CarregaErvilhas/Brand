// @ts-nocheck: plain JS; the sites that type check import it as is.
// "Volta": plans a round trip over places that need a photo or an answer.
// The engine only: no DOM, no network, no storage, so the sites and the MCP
// servers run the same code. The page is volta-ui.js.
//
// Input, both public files with open CORS:
//   sites    olh'o'posto GET /api/v1/sites: where a photo is missing
//   confirm  Postos PT data/confirmar.json: the open questions
//
// Distances are straight lines times a margin and speeds are averages, so
// every figure is an estimate: show it as one. The start never leaves here.

export const SITES_URL = 'https://olhaoposto.ocarroeletrico.com/api/v1/sites';
export const CONFIRM_URL = 'https://postos.ocarroeletrico.com/data/confirmar.json';
const OOP = 'https://olhaoposto.ocarroeletrico.com';
// The leads are his, used with permission: show this next to their text.
export const LEAD_CREDIT = {
  name: 'Alexandre Moleiro',
  url: 'https://umap.openstreetmap.fr/pt-pt/map/caca-aos-postos-de-carregamento_1386222',
};

// A question this close to a place without a photo is asked there: the same
// charger often has one id in each file. Only when no other place is nearly
// as close: in a hub several stations can sit metres apart.
const SAME_PLACE_KM = 0.02;
const SAME_PLACE_NEAR_KM = 0.06;
// A question that used to be attached to a nearby station under the old
// 60 m rule, but now keeps its own stop. Shared v1 links name the station:
// remember the old one so resume() still finds the question.
const oldStation = new WeakMap();
// stop: minutes to park or walk up, look and take a photo; ask: to answer.
const MODES = {
  foot: { detour: 1.3, stop: 3, ask: 2, kmh: () => 4.5 },
  // A bicycle or a scooter: faster than walking, slower than traffic.
  micro: { detour: 1.35, stop: 4, ask: 2, kmh: () => 14 },
  // Short hops are town streets, long ones are mostly main roads.
  car: { detour: 1.4, stop: 6, ask: 2, kmh: (km) => (km < 3 ? 22 : km < 10 ? 35 : 60) },
};
export const LIMITS = { minutes: [15, 480], km: [1, 300], stops: 24 };
// What a stop is worth against the time it costs.
const WORTH = { photo: 3, ask: 2 };
const MAX_CANDIDATES = 400;

const rad = (d) => (d * Math.PI) / 180;
export function kmBetween(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const isPoint = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// Every place worth a visit: { id, lat, lon, name, photo, maybe, asks }.
// `maybe`: there may be no charger there. An ask: { id, text, tasks, lead, osm }.
// A row that can't be read is left out. When a file has rows and none can be, it
// is not what it was, and this throws: the caller may still have a good one.
export function missions(sites, confirm) {
  const all = [];
  const byId = new Map();
  const grid = new Map();
  const cell = (lat, lon) => [Math.floor(lat * 1000), Math.floor(lon * 1000)];
  const put = (p) => {
    all.push(p);
    byId.set(p.id, p);
    const k = cell(p.lat, p.lon).join();
    grid.set(k, [...(grid.get(k) || []), p]);
    return p;
  };
  const nearest = (at) => {
    const [y, x] = cell(at.lat, at.lon);
    const near = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const p of grid.get([y + i, x + j].join()) || []) {
          const km = kmBetween(at, p);
          if (km <= SAME_PLACE_NEAR_KM) near.push([km, p]);
        }
      }
    }
    near.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1));
    if (!near.length || near[0][0] > SAME_PLACE_KM) return null;
    if (near.length > 1 && near[1][0] < near[0][0] * 2) return null;
    return near[0][1];
  };
  const asked = (confirm && confirm.rows) || [];
  const rows = asked.filter((r) => isPoint(r) && Array.isArray(r.raw));
  if (asked.length && !rows.length) throw new TypeError('rows');
  // Someone has been there and found nothing: no question, and no photo to take
  // unless it turned out to be a station.
  const isEmpty = (r) => !!r.lead && r.lead.found === 'empty';
  const empty = new Set(rows.filter(isEmpty).map((r) => r.oop));
  const list = (sites && sites.sites) || [];
  let read = 0;
  const sitePlaces = [];
  // The ones with a photo too: a question belongs to the same place before and
  // after its photo, or a shared trip would lose it.
  for (const s of list) {
    if (!Array.isArray(s)) continue;
    const [id, lat, lon, , photo, name, state] = s;
    if (typeof id !== 'string' || !isPoint({ lat, lon })) continue;
    read++;
    const maybe = state === 'unconfirmed';
    if (!(maybe && empty.has(id))) sitePlaces.push(put({ id, lat, lon, name: name || null, photo: !photo, maybe, asks: [] }));
  }
  if (list.length && !read) throw new TypeError('sites');
  const oldNearest = (at) => {
    let best = null;
    let d = SAME_PLACE_NEAR_KM;
    for (const p of sitePlaces) {
      const km = kmBetween(at, p);
      if (km <= d) { best = p; d = km; }
    }
    return best;
  };
  for (const r of rows) {
    const text = r.raw.filter(Boolean);
    if (!r.oop || !text.length || isEmpty(r)) continue;
    let place = byId.get(r.oop) || nearest(r);
    if (!place) {
      place = put({ id: r.oop, lat: r.lat, lon: r.lon, name: null, photo: false, maybe: !!r.lead, asks: [] });
      const old = oldNearest(r);
      if (old) oldStation.set(place, { id: old.id, lat: old.lat, lon: old.lon, name: old.name, maybe: old.maybe });
    }
    place.name = place.name || r.name || (r.lead && r.lead.place) || r.city || null;
    place.asks.push({ id: r.oop, text, tasks: r.tasks || [], lead: !!r.lead, osm: r.el || null });
  }
  return all.filter((p) => p.photo || p.asks.length);
}

const worth = (p) => (p.photo ? WORTH.photo : 0) + (p.asks.length ? WORTH.ask : 0);

// { start: {lat, lon}, mode: 'foot'|'micro'|'car', minutes?, km?, stops?, skip? } over
// the places of missions(). At least one of minutes and km. The trip ends where
// it starts. Returns { stops: [{...place, legKm, legMinutes, stopMinutes}],
// km, minutes, travelMinutes, backKm, backMinutes }; no stops when nothing fits.
/** @param {any[]} places
 * @param {{ start: { lat: number, lon: number }, mode: string, minutes?: number, km?: number, stops?: number, skip?: string[] }} o */
export function plan(places, { start, mode, minutes, km, stops = LIMITS.stops, skip = [] }) {
  const m = Object.hasOwn(MODES, mode) ? MODES[mode] : null;
  if (!m) throw new RangeError('mode');
  if (!isPoint(start)) throw new RangeError('start');
  const limit = (v, name) => {
    if (v === undefined || v === null) return Infinity;
    if (!(v >= LIMITS[name][0] && v <= LIMITS[name][1])) throw new RangeError(name);
    return v;
  };
  const maxMin = limit(minutes, 'minutes');
  const maxKm = limit(km, 'km');
  if (maxMin === Infinity && maxKm === Infinity) throw new RangeError('minutes or km');
  const maxStops = Math.max(1, Math.min(LIMITS.stops, Math.floor(stops) || 1));

  const road = (a, b) => kmBetween(a, b) * m.detour;
  const time = (d) => (d / m.kmh(d)) * 60;
  const dwell = (p) => m.stop + (p.asks.length ? m.ask : 0);
  const measure = (route) => {
    let d = 0;
    let t = 0;
    let at = start;
    for (const p of [...route, start]) {
      const leg = road(at, p);
      d += leg;
      t += time(leg) + (p === start ? 0 : dwell(p));
      at = p;
    }
    return { km: d, minutes: t };
  };
  const fits = (x) => x.km <= maxKm && x.minutes <= maxMin;

  const skipped = new Set(skip);
  const pool = places
    .filter((p) => !skipped.has(p.id) && worth(p) > 0 && fits(measure([p])))
    .map((p) => ({ p, d: kmBetween(start, p) }))
    .sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : 1))
    .slice(0, MAX_CANDIDATES)
    .map((x) => x.p);

  // Adds, one at a time, the place that gives most for the time it adds, where
  // it adds least; then takes out crossings, which may make room for more.
  let route = [];
  let now = measure(route);
  const left = new Set(pool);
  for (;;) {
    let best = null;
    if (route.length < maxStops) {
      for (const p of left) {
        for (let i = 0; i <= route.length; i++) {
          const prev = route[i - 1] || start;
          const next = route[i] || start;
          const [a, b, c] = [road(prev, p), road(p, next), road(prev, next)];
          const addKm = a + b - c;
          const addMin = time(a) + time(b) - time(c) + dwell(p);
          if (now.km + addKm > maxKm || now.minutes + addMin > maxMin) continue;
          const score = worth(p) / Math.max(addMin, 0.1);
          if (!best || score > best.score) best = { p, i, score };
        }
      }
    }
    if (!best) break;
    route.splice(best.i, 0, best.p);
    left.delete(best.p);
    route = uncross(route, measure);
    now = measure(route);
  }

  let at = start;
  let travel = 0;
  const out = route.map((p) => {
    const legKm = road(at, p);
    const legMinutes = time(legKm);
    travel += legMinutes;
    at = p;
    return { ...p, legKm, legMinutes, stopMinutes: dwell(p) };
  });
  const backKm = out.length ? road(at, start) : 0;
  const backMinutes = out.length ? time(backKm) : 0;
  return { stops: out, km: now.km, minutes: now.minutes, travelMinutes: travel + backMinutes, backKm, backMinutes };
}

// A trip from its ids (a shared link, a reload): no start, so the first leg has
// no length and there is no way back. `gone`: how many need nothing any more,
// or are unknown.
export function resume(places, { ids, mode }) {
  if (!Object.hasOwn(MODES, mode)) throw new RangeError('mode');
  const m = MODES[mode];
  const byId = new Map(places.map((p) => [p.id, p]));
  const legacy = new Map();
  for (const p of places) {
    const station = oldStation.get(p);
    if (!station) continue;
    const entry = legacy.get(station.id) || { station, places: [] };
    entry.places.push(p);
    legacy.set(station.id, entry);
  }
  const wanted = new Set(ids);
  const found = [];
  const seen = new Set();
  let gone = 0;
  for (const id of ids) {
    if (seen.has(id)) continue;
    const p = byId.get(id);
    const old = legacy.get(id);
    if (p) {
      seen.add(p.id);
      const asks = [...p.asks];
      // Questions named explicitly in the link are their own stops; only
      // recover the ones an older link lost when it named the station alone.
      for (const q of old ? old.places : []) {
        if (wanted.has(q.id) || seen.has(q.id)) continue;
        seen.add(q.id);
        for (const a of q.asks) if (!asks.some((x) => x.id === a.id)) asks.push(a);
      }
      found.push(asks.length === p.asks.length ? p : { ...p, asks });
    } else if (old && old.places.some((q) => !wanted.has(q.id))) {
      // The station is gone: one stop with the station's id keeps the old
      // link writable (24 stops at most) and still resolves after a reload.
      seen.add(id);
      const asks = [];
      for (const q of old.places) {
        if (wanted.has(q.id) || seen.has(q.id)) continue;
        seen.add(q.id);
        for (const a of q.asks) if (!asks.some((x) => x.id === a.id)) asks.push(a);
      }
      const s = old.station;
      found.push({ id, lat: s.lat, lon: s.lon, name: s.name, photo: false, maybe: !!s.maybe, asks });
    } else {
      gone++;
    }
  }
  const stops = found.map((p, i) => {
    const legKm = i ? kmBetween(found[i - 1], p) * m.detour : null;
    return { ...p, legKm, legMinutes: i ? (legKm / m.kmh(legKm)) * 60 : null, stopMinutes: m.stop + (p.asks.length ? m.ask : 0) };
  });
  return {
    stops, gone,
    km: null, minutes: null, travelMinutes: null, backKm: null, backMinutes: null,
  };
}

// 2-opt by time, never longer in km.
function uncross(route, measure) {
  let best = route;
  let cost = measure(best);
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const r = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const c = measure(r);
        if (c.minutes < cost.minutes - 1e-6 && c.km <= cost.km + 1e-6) { best = r; cost = c; again = true; }
      }
    }
  }
  return best;
}

const ll = (p) => `${p.lat},${p.lon}`;
const isLocation = (id) => /^(HUB|EST)-/.test(id);
const travel = (mode) => (mode === 'foot' ? 'walking' : mode === 'micro' ? 'bicycling' : 'driving');

// Links to go to one stop. Only Google Maps takes the way of travelling.
export function goLinks(p, mode) {
  const at = encodeURIComponent(ll(p));
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${at}&travelmode=${travel(mode)}`,
    apple: `https://maps.apple.com/?daddr=${at}&dirflg=${mode === 'foot' ? 'w' : mode === 'micro' ? 'b' : 'd'}`,
    waze: `https://waze.com/ul?ll=${at}&navigate=yes`,
    osm: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`,
  };
}

// The whole trip in Google Maps, in as many links as its limit asks for: nine
// waypoints in the app, three in a phone's browser. The first one leaves from
// where the person is, so the start is in none but the last (the way back).
// Without a start it ends at the last stop.
export function routeLinks(start, stops, mode, waypoints = 9) {
  const points = start ? [...stops, start] : [...stops];
  const out = [];
  for (let i = 0; i < points.length; i += waypoints + 1) {
    const part = points.slice(i, i + waypoints + 1);
    const q = new URLSearchParams({ api: '1', destination: ll(part.at(-1)), travelmode: travel(mode) });
    if (i) q.set('origin', ll(points[i - 1]));
    if (part.length > 1) q.set('waypoints', part.slice(0, -1).map(ll).join('|'));
    out.push(`https://www.google.com/maps/dir/?${q}`);
  }
  return out;
}

// Where to send the photo or the answer, on olh'o'posto. Comments hang from
// the id of the question, not of the stop: it may be another page.
export function sendLinks(p, lang) {
  const en = lang === 'en';
  const base = OOP + (en ? '/en' : '');
  const id = encodeURIComponent(p.id);
  const page = (x) => `${base}/${isLocation(x) ? (en ? 'locations' : 'locais') : (en ? 'stations' : 'postos')}/${encodeURIComponent(x)}`;
  return {
    page: page(p.id),
    photo: `${base}/${en ? 'upload' : 'enviar'}?${isLocation(p.id) ? 'local' : 'posto'}=${id}`,
    answers: p.asks.map((a) => `${page(a.id)}#comentarios`),
  };
}

// The trip in a link: the stops and the way of travelling, never the start.
const ID = /^[A-Za-z0-9_-]{3,64}$/;
export function encodeTrip(mode, stops) {
  if (!Object.hasOwn(MODES, mode)) throw new RangeError('mode');
  const ids = stops.map((s) => s?.id);
  if (!ids.length || ids.length > LIMITS.stops || !ids.every((id) => typeof id === 'string' && ID.test(id))) {
    throw new RangeError('stops');
  }
  return `v1=${mode};${ids.join(',')}`;
}
export function decodeTrip(hash) {
  const [, mode, ids] = /^#?v1=(foot|micro|car);([\w,-]+)$/.exec(hash || '') || [];
  const list = [...new Set((ids || '').split(','))].filter((id) => ID.test(id)).slice(0, LIMITS.stops);
  return list.length ? { mode, ids: list } : null;
}

// The trip as an MCP tool answers it, the same on both servers: the assistant
// reads out one stop at a time. Stateless: to go on from elsewhere, plan again
// from there with the stops already done in `skip`. `page`: where the trip
// opens on a phone. The texts of the questions are third-party, in Portuguese.
export function tripAnswer(trip, { start, mode, lang = 'pt', page }) {
  const round = (x) => Math.round(x * 10) / 10;
  return {
    mode,
    total_km: round(trip.km),
    total_minutes: Math.round(trip.minutes),
    approximate: true,
    stops: trip.stops.map((p, i) => {
      const links = sendLinks(p, lang);
      return {
        n: i + 1,
        id: p.id,
        name: p.name,
        lat: p.lat,
        lon: p.lon,
        km_from_previous: round(p.legKm),
        minutes_from_previous: Math.round(p.legMinutes),
        needs: [...(p.photo ? ['photo'] : []), ...(p.asks.length ? ['answer'] : [])],
        ...(p.maybe ? { may_have_no_charger: true } : {}),
        directions: goLinks(p, mode).google,
        ...(p.photo ? { send_photo: links.photo } : {}),
        ...(p.asks.length ? {
          questions: p.asks.map((a, k) => ({ text: a.text, answer_at: links.answers[k], ...(a.lead ? { credit: LEAD_CREDIT } : {}) })),
        } : {}),
      };
    }),
    back_km: round(trip.backKm),
    back_minutes: Math.round(trip.backMinutes),
    ...(trip.stops.length ? {
      trip_page: `${page}#${encodeTrip(mode, trip.stops)}`,
      google_maps: routeLinks(start, trip.stops, mode),
    } : {}),
  };
}
