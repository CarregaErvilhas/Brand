// A tiny DOM for the volta-ui tests: only what the page touches (elements,
// attributes, listeners, querySelector, localStorage, location, history).
// Node's test runner has no DOM and Brand has no dependencies.

class El {
  constructor(tag, ns = null) {
    this.tagName = String(tag).toUpperCase();
    this.namespaceURI = ns;
    this.attrs = new Map();
    this.children = [];
    this.parent = null;
    this.listeners = new Map();
    this._value = '';
    this.checked = false;
    this.disabled = false;
    this.selected = false;
    this.hidden = false;
    this.connected = false;
    this.classList = {
      add: (...names) => {
        const set = new Set((this.attrs.get('class') || '').split(/\s+/).filter(Boolean));
        for (const n of names) set.add(n);
        this.attrs.set('class', [...set].join(' '));
      },
      contains: (name) => (this.attrs.get('class') || '').split(/\s+/).includes(name),
    };
  }

  get value() {
    if (this.tagName === 'SELECT') {
      const o = this.querySelectorAll('option').find((x) => x.selected) || this.querySelectorAll('option')[0];
      return o ? o.value : this._value;
    }
    return this._value;
  }

  set value(v) {
    this._value = String(v);
    if (this.tagName === 'SELECT') {
      for (const o of this.querySelectorAll('option')) o.selected = o.value === this._value;
    }
  }

  get isConnected() {
    for (let n = this; n; n = n.parent) if (n.connected) return true;
    return false;
  }

  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }

  set textContent(v) {
    this.children = v === '' || v === null || v === undefined ? [] : [String(v)];
  }

  setAttribute(k, v) {
    const key = String(k);
    this.attrs.set(key, String(v));
    if (key === 'value') this.value = v;
    if (key === 'checked') this.checked = true;
    if (key === 'selected') this.selected = true;
  }

  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }

  removeAttribute(k) {
    this.attrs.delete(k);
  }

  append(...items) {
    for (const item of items) {
      if (item === null || item === undefined) continue;
      if (typeof item === 'string') { this.children.push(item); continue; }
      if (item.parent) item.remove();
      item.parent = this;
      this.children.push(item);
    }
  }

  replaceChildren(...items) {
    for (const c of this.children) if (typeof c !== 'string') c.parent = null;
    this.children = [];
    this.append(...items);
  }

  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  async dispatch(type, event = {}) {
    const e = { type, target: this, preventDefault() {}, ...event };
    const out = [];
    for (const fn of this.listeners.get(type) || []) out.push(await fn(e));
    return out;
  }

  focus() {
    document.activeElement = this;
  }

  matches(part) {
    let s = part.trim();
    if (!s) return false;
    const tag = /^[a-zA-Z][\w-]*/.exec(s);
    if (tag && this.tagName !== tag[0].toUpperCase()) return false;
    if (tag) s = s.slice(tag[0].length);
    for (const m of s.matchAll(/\.([\w-]+)/g)) if (!this.classList.contains(m[1])) return false;
    for (const m of s.matchAll(/#([\w-]+)/g)) if (this.attrs.get('id') !== m[1]) return false;
    for (const m of s.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      if (m[2] === undefined) { if (!this.attrs.has(m[1])) return false; } else if (this.attrs.get(m[1]) !== m[2]) return false;
    }
    return true;
  }

  querySelectorAll(selector) {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (typeof c === 'string') continue;
        if (parts.some((p) => c.matches(p))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

export function makeDom() {
  const location = { origin: 'https://postos.example', pathname: '/volta.html', search: '', hash: '' };
  const history = {
    state: null,
    replaceState(state, _title, url) {
      this.state = state;
      if (typeof url !== 'string') return;
      if (url.startsWith('#')) { location.hash = url.slice(1) ? url : ''; return; }
      const m = /^(?:(https?:\/\/[^/]+))?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(url);
      if (!m) return;
      location.pathname = m[2] || location.pathname;
      location.search = m[3] || '';
      location.hash = m[4] ? m[4].slice(1) : '';
    },
  };
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const windowListeners = new Map();
  const geolocation = {
    calls: [],
    next: 'error',
    getCurrentPosition(ok, fail, opts) {
      this.calls.push(opts);
      if (this.next === 'ok') ok({ coords: { latitude: 41.157, longitude: -8.579 } });
      else fail(new Error('denied'));
    },
  };
  const navigator = { geolocation, clipboard: { text: '', writeText: async (t) => { navigator.clipboard.text = t; } } };
  const document = {
    activeElement: null,
    createElement: (tag) => new El(tag),
    createElementNS: (ns, tag) => new El(tag, ns),
  };
  const root = new El('div');
  root.connected = true;
  const globals = { document, location, history, localStorage, navigator };
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  globalThis.addEventListener = (type, fn) => {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  };
  return {
    root, document, location, history, localStorage, navigator, geolocation,
    async fireWindow(type) {
      for (const fn of windowListeners.get(type) || []) await fn({ type });
    },
    q: (selector, at = root) => at.querySelector(selector),
    qa: (selector, at = root) => at.querySelectorAll(selector),
    text: (el) => (el ? el.textContent : null),
  };
}
