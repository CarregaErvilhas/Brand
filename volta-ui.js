// "Volta", the page: a form, then the trip stop by stop. Shared by Postos PT
// and olh'o'posto; the engine is volta.js. Each site brings its own frame:
//
//   import { mount } from './volta-ui.js';
//   const volta = mount(document.getElementById('volta'), { lang: 'pt' });
//   volta.setLang('en');
//
// Options: lang ('pt' or 'en'); geocode, an async (text, lang) => {lat, lon,
// name} or null for sites that can look a place up; sitesUrl and
// confirmUrl, for the site that has that file itself; load, to bring both from
// elsewhere (tests).
//
// The start stays in memory: it is never stored, sent or put in the link. The
// stops are in the address (#v1=...), what is done in localStorage. Strict
// CSP: no inline styles, no HTML strings. ASCII, like the rest of the kit.
import {
  CONFIRM_URL, LEAD_CREDIT, SITES_URL, decodeTrip, encodeTrip, goLinks, missions, plan, resume, routeLinks, sendLinks,
} from './volta.js';

const T = {
  pt: {
    start: 'De onde sais?', here: 'Usar a minha localiza\u00e7\u00e3o', locating: '\u00c0 procura da tua localiza\u00e7\u00e3o\u2026', hereOk: 'Sais de onde est\u00e1s.',
    or: 'Ou escreve coordenadas, ou cola uma liga\u00e7\u00e3o do Google Maps', orPlace: 'Ou escreve uma terra, uma morada ou coordenadas',
    private: 'O ponto de partida fica no teu telem\u00f3vel: n\u00e3o o guardamos nem vai na liga\u00e7\u00e3o que partilhares.',
    privateGeo: 'A tua localiza\u00e7\u00e3o fica no teu telem\u00f3vel. Se escreveres uma terra ou morada, \u00e9 o OpenStreetMap que a procura.',
    how: 'Como vais?', foot: 'A p\u00e9', car: 'De carro', time: 'Quanto tempo tens?', km: 'M\u00e1ximo de quil\u00f3metros (opcional)',
    go: 'Planear a volta', planning: 'A planear\u2026',
    eStart: 'Diz de onde sais: usa a tua localiza\u00e7\u00e3o ou escreve um s\u00edtio.', eFound: 'N\u00e3o encontr\u00e1mos esse s\u00edtio. Tenta outro nome, ou coordenadas.',
    eGeo: 'N\u00e3o conseguimos saber onde est\u00e1s. Escreve o s\u00edtio em vez disso.', eKm: 'Escreve um n\u00famero entre 1 e 300.',
    eLoad: 'N\u00e3o conseguimos carregar os postos. Tenta outra vez daqui a pouco.',
    none: 'N\u00e3o h\u00e1 nada por fotografar ou confirmar que caiba nesse tempo. Tenta mais tempo, ou outro ponto de partida.',
    title: 'A tua volta', stops1: '1 paragem', stopsN: '{n} paragens', sum: '{s}, cerca de {km} km e {t}, com a volta ao ponto de partida.',
    approx: 'Dist\u00e2ncias e tempos aproximados.', safe: 'De carro, estaciona antes de pegares no telem\u00f3vel.',
    progress: '{n} de {m} feitas', allDone: 'Volta completa. Obrigado!', gone1: 'Uma das paragens j\u00e1 n\u00e3o precisa de nada.', goneN: '{n} das paragens j\u00e1 n\u00e3o precisam de nada.',
    whole: 'Abrir tudo no Google Maps', wholeN: 'Google Maps, parte {i} de {n}', wholeNote: 'Se abrir no browser em vez da app, o Google Maps s\u00f3 mostra tr\u00eas paragens.',
    share: 'Partilhar', copied: 'Liga\u00e7\u00e3o copiada.', copyFail: 'Copia a liga\u00e7\u00e3o da barra de endere\u00e7o.', again: 'Planear outra',
    map: 'Esquema da volta: a lista abaixo tem as mesmas paragens.', startMark: 'Partida', openWith: 'Abrir o caminho com',
    next: 'A pr\u00f3xima', done: 'Feita', skipped: 'Saltada', photo: 'Falta uma foto', ask: 'Falta uma resposta', maybe: 'Pode n\u00e3o haver aqui nenhum posto.',
    leg: '{km} km, {t}', noName: 'Posto {id}', says: 'O que falta saber', by: 'Nota de', on: 'no mapa Ca\u00e7a aos Postos', osmNote: 'Nota no OpenStreetMap',
    nav: 'Ir', send: 'Enviar foto', answer: 'Responder', page: 'Ver a p\u00e1gina', mark: 'Feita', skip: 'Saltar', undo: 'Repor', more: 'Ver op\u00e7\u00f5es', of: '{a}: {b}',
    min: '{n} min', h: '{h} h', hm: '{h} h {m}',
  },
  en: {
    start: 'Where do you start?', here: 'Use my location', locating: 'Looking for your location\u2026', hereOk: 'You start from where you are.',
    or: 'Or type coordinates, or paste a Google Maps link', orPlace: 'Or type a town, an address or coordinates',
    private: 'Your starting point stays on your phone: we do not store it and it is not in the link you share.',
    privateGeo: 'Your location stays on your phone. If you type a town or address, OpenStreetMap looks it up.',
    how: 'How are you going?', foot: 'On foot', car: 'By car', time: 'How long have you got?', km: 'Maximum kilometres (optional)',
    go: 'Plan the trip', planning: 'Planning\u2026',
    eStart: 'Say where you start: use your location or type a place.', eFound: 'We could not find that place. Try another name, or coordinates.',
    eGeo: 'We could not tell where you are. Type the place instead.', eKm: 'Type a number between 1 and 300.',
    eLoad: 'We could not load the stations. Try again in a little while.',
    none: 'There is nothing to photograph or check that fits in that time. Try longer, or another starting point.',
    title: 'Your trip', stops1: '1 stop', stopsN: '{n} stops', sum: '{s}, about {km} km and {t}, back to where you started.',
    approx: 'Distances and times are approximate.', safe: 'If you drive, park before you pick up your phone.',
    progress: '{n} of {m} done', allDone: 'Trip complete. Thank you!', gone1: 'One of the stops no longer needs anything.', goneN: '{n} of the stops no longer need anything.',
    whole: 'Open it all in Google Maps', wholeN: 'Google Maps, part {i} of {n}', wholeNote: 'If it opens in the browser rather than the app, Google Maps only shows three stops.',
    share: 'Share', copied: 'Link copied.', copyFail: 'Copy the link from the address bar.', again: 'Plan another',
    map: 'Sketch of the trip: the list below has the same stops.', startMark: 'Start', openWith: 'Open directions with',
    next: 'Next', done: 'Done', skipped: 'Skipped', photo: 'Needs a photo', ask: 'Needs an answer', maybe: 'There may be no charger here.',
    leg: '{km} km, {t}', noName: 'Station {id}', says: 'What we need to know', by: 'Note by', on: 'on the Ca\u00e7a aos Postos map', osmNote: 'Note on OpenStreetMap',
    nav: 'Go', send: 'Send a photo', answer: 'Answer', page: 'See the page', mark: 'Done', skip: 'Skip', undo: 'Undo', more: 'See options', of: '{a}: {b}',
    min: '{n} min', h: '{h} h', hm: '{h} h {m}',
  },
};
const APPS = { google: 'Google Maps', apple: 'Apple Maps', waze: 'Waze', osm: 'OpenStreetMap' };
const TIMES = [30, 60, 120, 240];
const STORE = 'oce.volta';
const SVG = 'http://www.w3.org/2000/svg';

const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);

// "41.157, -8.579", "41,157 -8,579", or a Google Maps link that has them.
export function readPoint(text) {
  const s = String(text).trim();
  const n = '([+-]?\\d{1,3}[.]\\d+)';
  const link = /^https?:\/\//i.test(s);
  let decoded = s;
  if (link) { try { decoded = decodeURIComponent(s); } catch { return null; } }
  const m = link
    ? new RegExp(`!3d${n}!4d${n}`).exec(decoded) || new RegExp(`[@=/]${n},\\s*\\+?${n}`).exec(decoded)
    : /^([+-]?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*([+-]?\d{1,3}(?:\.\d+)?)$/.exec(s) || /^([+-]?\d{1,3},\d+)\s*[; ]\s*([+-]?\d{1,3},\d+)$/.exec(s);
  if (!m) return null;
  const [lat, lon] = [m[1], m[2]].map((x) => Number(x.replace(',', '.')));
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

async function download(sitesUrl, confirmUrl) {
  const get = async (url) => {
    const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  };
  // Without the questions there is still a trip for photos.
  const [sites, confirm] = await Promise.all([get(sitesUrl), get(confirmUrl).catch(() => null)]);
  return { sites, confirm };
}

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
function writeStore(value) {
  try { localStorage.setItem(STORE, JSON.stringify(value)); } catch { /* private mode: kept until the page closes */ }
}

export function mount(root, {
  lang = 'pt', geocode = null, sitesUrl = SITES_URL, confirmUrl = CONFIRM_URL, load = () => download(sitesUrl, confirmUrl),
} = {}) {
  let t = T[lang] || T.pt;
  let code = T[lang] ? lang : 'pt';
  const saved = readStore();
  let app = Object.hasOwn(APPS, saved.app) ? saved.app : 'google';
  let start = null;       // { lat, lon }, memory only
  let here = false;       // start came from the phone's location
  let trip = null;        // { mode, stops, gone, km, minutes }
  let marks = {};         // stop id -> 'done' | 'skipped'
  let data = null;
  let run = 0;            // the newest search or location request wins
  const form = { mode: 'foot', minutes: 60, km: '', text: '' };

  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  };
  const svg = (tag, attrs, ...kids) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  const num = (x) => x.toLocaleString(code === 'en' ? 'en-GB' : 'pt-PT', { maximumFractionDigits: x < 10 ? 1 : 0 });
  const span = (m) => {
    const n = Math.max(1, Math.round(m));
    if (n < 60) return fill(t.min, { n });
    const [h, r] = [Math.floor(n / 60), n % 60];
    return r ? fill(t.hm, { h, m: String(r).padStart(2, '0') }) : fill(t.h, { h });
  };
  const out = (href, text, cls, label) => el('a', { class: `volta-btn${cls || ''}`, href, target: '_blank', rel: 'noopener', 'aria-label': label }, text);
  const places = async () => {
    if (!data) { const d = await load(); data = missions(d.sites, d.confirm); }
    return data;
  };

  const status = el('p', { class: 'volta-status', role: 'status' });
  const body = el('div', { class: 'volta-body' });
  root.classList.add('volta');
  root.replaceChildren(body, status);
  const say = (text) => { status.textContent = text; };

  // ---- the form
  function drawForm() {
    const error = el('p', { class: 'volta-error', id: 'volta-e', role: 'alert' });
    const kmError = el('p', { class: 'volta-error', id: 'volta-ek', role: 'alert' });
    const ok = el('p', { class: 'volta-ok' }, here && start ? t.hereOk : '');
    const place = el('input', {
      type: 'text', id: 'volta-from', name: 'from', value: form.text, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off',
      spellcheck: 'false', maxlength: 300, 'aria-describedby': 'volta-e volta-p',
      oninput: () => { form.text = place.value; here = false; start = null; run++; ok.textContent = ''; wrong(place, error, ''); },
    });
    const km = el('input', {
      type: 'text', inputmode: 'decimal', id: 'volta-km', name: 'km', value: form.km, autocomplete: 'off', 'aria-describedby': 'volta-ek',
      oninput: () => { form.km = km.value; wrong(km, kmError, ''); },
    });
    const radios = (name, legend, options, current, set) => el('fieldset', {}, el('legend', {}, legend),
      el('div', { class: 'volta-choices' }, options.map(([value, text]) => el('span', { class: 'volta-choice' },
        el('input', { type: 'radio', name, id: `volta-${name}-${value}`, value, checked: value === current, onchange: () => set(value) }),
        el('label', { for: `volta-${name}-${value}` }, text)))));
    const submit = el('button', { class: 'volta-btn volta-primary', type: 'submit' }, t.go);
    const locate = el('button', {
      class: 'volta-btn', type: 'button', onclick: () => {
        const mine = ++run;
        wrong(place, error, '');
        const fail = () => { if (mine === run) { ok.textContent = ''; wrong(place, error, t.eGeo); place.focus(); } };
        if (!navigator.geolocation) { fail(); return; }
        ok.textContent = t.locating;
        navigator.geolocation.getCurrentPosition((p) => {
          if (mine !== run) return;
          start = { lat: p.coords.latitude, lon: p.coords.longitude };
          here = true; form.text = ''; place.value = ''; ok.textContent = t.hereOk;
        }, fail, { timeout: 15000, maximumAge: 60000 });
      },
    }, t.here);
    const f = el('form', {
      class: 'volta-form', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (submit.disabled) return;
        const max = form.km.trim() ? Number(form.km.trim().replace(',', '.')) : null;
        if (max !== null && !(max >= 1 && max <= 300)) { wrong(km, kmError, t.eKm); km.focus(); return; }
        submit.disabled = true; submit.textContent = t.planning;
        const mine = ++run;
        const stop = (text, field) => {
          if (field) { wrong(field, error, text); field.focus(); } else say(text);
        };
        say('');
        try {
          if (!here) start = readPoint(form.text);
          if (!start && geocode && /\p{L}/u.test(form.text) && !/^https?:/i.test(form.text.trim())) {
            start = await geocode(form.text.trim(), code).catch(() => null);
            if (mine !== run) return;
          }
          if (!start) { stop(form.text.trim() ? t.eFound : t.eStart, place); return; }
          const all = await places();
          if (mine !== run) return;
          const p = plan(all, { start, mode: form.mode, minutes: form.minutes, km: max });
          if (!p.stops.length) { stop(t.none); return; }
          trip = { mode: form.mode, gone: 0, ...p };
          marks = {};
          keep();
          history.replaceState(null, '', `#${encodeTrip(trip.mode, trip.stops)}`);
          drawTrip(true);
        } catch {
          if (mine === run) stop(t.eLoad);
        } finally {
          submit.disabled = false; submit.textContent = t.go;
        }
      },
    },
    el('fieldset', {}, el('legend', {}, t.start), locate, ok,
      el('label', { for: 'volta-from' }, geocode ? t.orPlace : t.or), place, error,
      el('p', { class: 'volta-small', id: 'volta-p' }, geocode ? t.privateGeo : t.private)),
    radios('mode', t.how, [['foot', t.foot], ['car', t.car]], form.mode, (v) => { form.mode = v; }),
    radios('minutes', t.time, TIMES.map((m) => [m, span(m)]), form.minutes, (v) => { form.minutes = v; }),
    el('div', { class: 'volta-field' }, el('label', { for: 'volta-km' }, t.km), km, kmError),
    submit);
    body.replaceChildren(f);
  }
  function wrong(field, at, text) {
    at.textContent = text;
    if (text) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid');
  }

  // ---- the trip
  const keep = () => writeStore({ app, hash: trip ? encodeTrip(trip.mode, trip.stops) : undefined, marks });
  const nextId = () => (trip.stops.find((s) => !marks[s.id]) || {}).id;

  function drawTrip(focus) {
    const n = trip.stops.length;
    const count = n === 1 ? t.stops1 : fill(t.stopsN, { n });
    const title = el('h2', { tabindex: -1 }, t.title);
    const progress = el('p', { class: 'volta-progress' });
    const list = el('ol', { class: 'volta-stops' });
    const left = trip.stops.filter((s) => !marks[s.id]);
    const links = routeLinks(start, left.length ? left : trip.stops, trip.mode);
    const pick = el('select', { id: 'volta-app', onchange: () => { app = pick.value; keep(); drawStops(); } },
      Object.entries(APPS).map(([id, name]) => el('option', { value: id, selected: id === app }, name)));
    const parts = [
      title,
      el('p', {}, trip.km ? fill(t.sum, { s: count, km: num(trip.km), t: span(trip.minutes) }) : `${count}.`, ' ', t.approx,
        trip.mode === 'car' ? ` ${t.safe}` : ''),
      trip.gone ? el('p', { class: 'volta-small' }, trip.gone === 1 ? t.gone1 : fill(t.goneN, { n: trip.gone })) : null,
      sketch(),
      el('div', { class: 'volta-row' },
        links.map((href, i) => out(href, links.length === 1 ? t.whole : fill(t.wholeN, { i: i + 1, n: links.length }))),
        el('button', { class: 'volta-btn', type: 'button', onclick: share }, t.share),
        el('button', { class: 'volta-btn', type: 'button', onclick: leave }, t.again)),
      n > 3 ? el('p', { class: 'volta-small' }, t.wholeNote) : null,
      el('div', { class: 'volta-field volta-inline' }, el('label', { for: 'volta-app' }, t.openWith), pick),
      progress, list,
    ];
    body.replaceChildren(...parts.filter(Boolean));

    function drawStops() {
      const done = trip.stops.filter((s) => marks[s.id] === 'done').length;
      progress.textContent = nextId() ? fill(t.progress, { n: done, m: n }) : `${fill(t.progress, { n: done, m: n })}. ${t.allDone}`;
      list.replaceChildren(...trip.stops.map((s, i) => card(s, i)));
    }
    const mark = (s, i, value) => {
      if (value) marks[s.id] = value; else delete marks[s.id];
      keep(); drawStops();
      // The button pressed is gone: go to the stop that is next now.
      const to = value ? trip.stops.findIndex((x) => x.id === nextId()) : i;
      const h = to < 0 ? title : list.children[to].querySelector('h3');
      h.focus();
      say(progress.textContent);
    };
    function card(s, i) {
      const state = marks[s.id];
      const isNext = s.id === nextId();
      const name = s.name || fill(t.noName, s);
      const go = sendLinks(s, code);
      const about = (a) => fill(t.of, { a, b: name });
      const tags = [
        isNext ? el('span', { class: 'volta-tag volta-tag-next' }, t.next) : null,
        state ? el('span', { class: 'volta-tag' }, t[state]) : null,
        s.photo ? el('span', { class: 'volta-tag volta-tag-photo' }, t.photo) : null,
        s.asks.length ? el('span', { class: 'volta-tag volta-tag-ask' }, t.ask) : null,
      ];
      const buttons = el('div', { class: 'volta-row' },
        out(goLinks(s, trip.mode)[app], t.nav, isNext ? ' volta-primary' : '', about(t.nav)),
        s.photo ? out(go.photo, t.send, '', about(t.send)) : null,
        go.answers.map((href, k) => out(href, go.answers.length > 1 ? `${t.answer} ${k + 1}` : t.answer, '', about(go.answers.length > 1 ? `${t.answer} ${k + 1}` : t.answer))),
        out(go.page, t.page, '', about(t.page)),
        state ? el('button', { class: 'volta-btn', type: 'button', 'aria-label': about(t.undo), onclick: () => mark(s, i, null) }, t.undo) : [
          el('button', { class: 'volta-btn', type: 'button', 'aria-label': about(t.mark), onclick: () => mark(s, i, 'done') }, t.mark),
          el('button', { class: 'volta-btn', type: 'button', 'aria-label': about(t.skip), onclick: () => mark(s, i, 'skipped') }, t.skip),
        ]);
      return el('li', { class: `volta-stop${isNext ? ' volta-next' : ''}${state ? ' volta-past' : ''}` },
        el('h3', { tabindex: -1 }, `${i + 1}. ${name}`),
        el('p', { class: 'volta-tags' }, tags),
        s.legKm === null ? null : el('p', { class: 'volta-small' }, fill(t.leg, { km: num(Math.max(0.1, s.legKm)), t: span(s.legMinutes) })),
        s.maybe ? el('p', { class: 'volta-small' }, t.maybe) : null,
        state ? null : s.asks.map((a, k) => [
          el('p', { class: 'volta-says' }, s.asks.length > 1 ? `${t.says} (${k + 1})` : t.says),
          a.text.map((x) => el('blockquote', { lang: 'pt' }, x)),
          el('p', { class: 'volta-small' }, a.lead
            ? [`${t.by} `, el('a', { href: LEAD_CREDIT.url, target: '_blank', rel: 'noopener' }, LEAD_CREDIT.name), ` ${t.on}`]
            : a.osm ? el('a', { href: `https://www.openstreetmap.org/${a.osm}`, target: '_blank', rel: 'noopener' }, t.osmNote) : t.osmNote),
        ]),
        isNext ? buttons : el('details', {}, el('summary', { 'aria-label': about(t.more) }, t.more), buttons));
    }
    drawStops();
    if (focus) title.focus();
  }

  function leave() {
    trip = null; marks = {}; run++;
    keep();
    history.replaceState(null, '', location.pathname + location.search);
    say('');
    drawForm();
    body.querySelector('button, input').focus();
  }
  async function share() {
    const url = location.origin + location.pathname + `#${encodeTrip(trip.mode, trip.stops)}`;
    if (navigator.share) {
      try { await navigator.share({ title: t.title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); say(t.copied); } catch { say(t.copyFail); }
  }

  // Straight lines between the stops: no map tiles, so nobody else learns where.
  function sketch() {
    const [W, H, pad] = [640, 400, 34];
    const pts = [...trip.stops, ...(start ? [start] : [])];
    if (pts.length < 2) return null;
    const lats = pts.map((p) => p.lat);
    const lons = pts.map((p) => p.lon);
    const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
    const [y0, x0] = [mid(lats), mid(lons)];
    const kx = Math.cos((y0 * Math.PI) / 180);
    const size = (a) => Math.max(...a) - Math.min(...a);
    const k = Math.min((W - 2 * pad) / Math.max(size(lons) * kx, 1e-4), (H - 2 * pad) / Math.max(size(lats), 1e-4));
    const at = (p) => [W / 2 + (p.lon - x0) * kx * k, H / 2 - (p.lat - y0) * k].map((v) => Math.round(v * 10) / 10);
    const path = [...(start ? [start] : []), ...trip.stops, ...(start ? [start] : [])].map(at);
    const dots = trip.stops.map((s, i) => {
      const [cx, cy] = at(s);
      return svg('g', { class: s.asks.length ? 'volta-dot volta-dot-ask' : 'volta-dot' },
        svg('circle', { cx, cy, r: 13 }), svg('text', { x: cx, y: cy + 5, 'text-anchor': 'middle' }, String(i + 1)));
    });
    const marker = [];
    if (start) {
      const [x, y] = at(start);
      marker.push(svg('path', { class: 'volta-start', d: `M${x - 9} ${y + 8}L${x} ${y - 10}L${x + 9} ${y + 8}Z` }, svg('title', {}, t.startMark)));
    }
    return svg('svg', { class: 'volta-map', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': t.map },
      svg('polyline', { points: path.map((p) => p.join()).join(' ') }), ...dots.reverse(), ...marker);
  }

  async function open() {
    const asked = decodeTrip(location.hash);
    if (!asked) { drawForm(); return; }
    const mine = ++run;
    say(t.planning);
    try {
      const r = resume(await places(), asked);
      if (mine !== run) return;
      say('');
      if (!r.stops.length) { drawForm(); say(t.allDone); return; }
      trip = { mode: asked.mode, ...r };
      const old = readStore();
      // Done on this phone, for this very trip.
      const ids = new Set(asked.ids);
      const same = decodeTrip(`#${old.hash}`);
      marks = same && same.ids.some((id) => ids.has(id))
        ? Object.fromEntries(Object.entries(old.marks || {}).filter(([id, v]) => ids.has(id) && (v === 'done' || v === 'skipped'))) : {};
      drawTrip(false);
    } catch {
      if (mine === run) { drawForm(); say(t.eLoad); }
    }
  }
  addEventListener('hashchange', () => { start = null; here = false; open(); });
  open();

  return {
    setLang(next) {
      if (!T[next] || next === code) return;
      code = next; t = T[next];
      say('');
      if (trip) drawTrip(false); else drawForm();
    },
  };
}
