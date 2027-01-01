import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal DOM mock: enough of the element API for js/albums.js and its imports
// (shared.js, photos.js, viewer.js) to run without a browser.

class El {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.id = '';
        this.children = [];
        this.parentElement = null;
        this.attrs = new Map();
        this.style = {};
        this.dataset = {};
        this.states = new Set(); // :hover, :active, :focus-visible
        this.animations = [];
        this.listeners = new Map();
        this._text = '';
        this._classes = new Set();
        const classes = this._classes;
        this.classList = {
            add: (...names) => names.forEach(n => classes.add(n)),
            remove: (...names) => names.forEach(n => classes.delete(n)),
            contains: n => classes.has(n),
            toggle(n, force) {
                const want = force ?? !classes.has(n);
                if (want) classes.add(n); else classes.delete(n);
                return want;
            },
        };
    }
    get className() { return [...this._classes].join(' '); }
    set className(value) {
        this._classes.clear();
        for (const name of String(value).split(/\s+/)) if (name) this._classes.add(name);
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    set textContent(value) {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this._text = String(value);
    }
    get firstElementChild() { return this.children.find(c => c instanceof El) ?? null; }
    get lastElementChild() { return this.children.filter(c => c instanceof El).at(-1) ?? null; }
    get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n === root; }
    _insert(node, index) {
        const child = typeof node === 'string' ? { textContent: node, parentElement: null } : node;
        if (child.parentElement) {
            // DOM move semantics: appending a node detaches it from its old parent
            const old = child.parentElement;
            old.children = old.children.filter(c => c !== child);
        }
        child.parentElement = this;
        this.children.splice(index, 0, child);
    }
    append(...nodes) { for (const n of nodes) this._insert(n, this.children.length); }
    add(node) { this._insert(node, this.children.length); } // select.add(option)
    get options() { return this.children; }
    replaceChildren(...nodes) {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this.append(...nodes);
    }
    remove() {
        const parent = this.parentElement;
        if (parent) parent.children = parent.children.filter(c => c !== this);
        this.parentElement = null;
    }
    contains(node) { return node === this || this.children.some(c => c instanceof El && c.contains(node)); }
    matches(selector) { return matchesSelector(this, selector); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    querySelectorAll(selector) {
        const found = [];
        const walk = node => {
            for (const c of node.children) {
                if (c instanceof El) {
                    if (c.matches(selector)) found.push(c);
                    walk(c);
                }
            }
        };
        walk(this);
        return found;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) { this.attrs.delete(k); }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
    }
    fire(type, event = {}) {
        event.target ??= this;
        for (const fn of this.listeners.get(type) ?? []) fn(event);
        if (type === 'click') this.onclick?.(event);
    }
    click() { this.fire('click'); }
    animate(frames, options) {
        const anim = { frames, options, onfinish: null, oncancel: null, cancel() { this.cancelled = true; } };
        this.animations.push(anim);
        return anim;
    }
    focus(options) { this.focusedWith = options ?? true; }
}

function matchCompound(el, compound) {
    let rest = compound.trim();
    const not = rest.match(/:not\(([^)]*)\)/);
    if (not) {
        if (matchCompound(el, not[1])) return false;
        rest = rest.replace(not[0], '');
    }
    for (const pseudo of rest.match(/:[a-z-]+/g) ?? []) {
        if (!el.states.has(pseudo.slice(1))) return false;
    }
    rest = rest.replace(/:[a-z-]+/g, '');
    const id = rest.match(/#([\w-]+)/);
    if (id && el.id !== id[1]) return false;
    rest = rest.replace(/#[\w-]+/g, '');
    for (const cls of rest.match(/\.[\w-]+/g) ?? []) {
        if (!el._classes.has(cls.slice(1))) return false;
    }
    rest = rest.replace(/\.[\w-]+/g, '');
    if (rest && el.tagName !== rest.toUpperCase()) return false;
    return true;
}

function matchesSelector(el, selector) {
    return selector.split(',').some(part => {
        const compounds = part.trim().split(/\s+/);
        if (!matchCompound(el, compounds.at(-1))) return false;
        let ancestor = el.parentElement;
        for (let i = compounds.length - 2; i >= 0; i--) {
            while (ancestor && !(ancestor instanceof El && matchCompound(ancestor, compounds[i]))) {
                ancestor = ancestor.parentElement;
            }
            if (!ancestor) return false;
            ancestor = ancestor.parentElement;
        }
        return true;
    });
}

// --- browser globals, installed before importing the module under test --------

const root = new El('body');
let calm; // filled in after the module import, once shared.js has called matchMedia
const mediaQueries = new Map();
globalThis.matchMedia = query => {
    if (!mediaQueries.has(query)) {
        const media = {
            query,
            matches: false,
            listeners: new Map(),
            addEventListener(type, fn) { media.listeners.set(type, fn); },
            fire(type, event = {}) { for (const fn of media.listeners.values()) fn({ matches: media.matches, ...event }); },
        };
        mediaQueries.set(query, media);
    }
    return mediaQueries.get(query);
};

const documentListeners = new Map();
globalThis.document = {
    hidden: false,
    title: '',
    documentElement: new El('html'),
    body: root,
    addEventListener: (type, fn) => documentListeners.set(type, fn),
    createElement: tag => new El(tag),
    createElementNS: (ns, tag) => new El(tag),
    querySelector: sel => root.querySelector(sel),
    querySelectorAll: sel => root.querySelectorAll(sel),
    getElementById(id) {
        const walk = node => {
            for (const c of node.children) {
                if (c instanceof El) {
                    if (c.id === id) return c;
                    const hit = walk(c);
                    if (hit) return hit;
                }
            }
            return null;
        };
        return walk(root);
    },
};

const observers = [];
globalThis.IntersectionObserver = class {
    constructor(callback, options) {
        this.callback = callback;
        this.options = options;
        this.observed = new Set();
        this.unobserved = [];
        this.disconnects = 0;
        observers.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); this.unobserved.push(target); }
    disconnect() { this.disconnects++; this.observed.clear(); }
    trigger(entries) { this.callback(entries, this); }
};

globalThis.Image = class extends El {
    constructor() { super('img'); this.naturalWidth = 0; this.complete = false; }
    decode() { return Promise.resolve(); }
};

globalThis.Option = class {
    constructor(text, value) { this.textContent = text; this.value = value; }
};

globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;
globalThis.devicePixelRatio = 2;

// --- the photos page DOM: album with three seed links, filters, map, viewer ---

const album = new El('div');
album.classList.add('album');
const firstIds = ['1773432682280-21c63a0fa6c8', '1793645966334-78e2752a68ea', '1785178242514-ed4a2234c068'];
for (const id of firstIds) {
    const link = new El('a');
    const img = new El('img');
    img.src = `https://images.unsplash.com/photo-${id}?w=320&h=260&fit=crop&auto=format&q=72`;
    link.append(img);
    album.append(link);
}
const filters = new El('div');
filters.classList.add('filters');
const map = new El('div');
map.classList.add('places');
map.hidden = true;
const viewer = new El('dialog');
viewer.id = 'viewer';
viewer.open = false;
viewer.showModal = function () { this.open = true; };
viewer.close = function () { this.open = false; };
root.append(filters, map, album, viewer);

const photos = await import('../js/photos.js?v=4');
await import('../js/albums.js');
calm = mediaQueries.get('(prefers-reduced-motion: reduce)');
const reveal = observers[0];
const picker = filters.children[0];
const toggle = filters.children[1];
const tileById = id => album.children.find(t => t.firstElementChild.src.includes('photo-' + id));
const countryOf = entry => (entry[1] || '').split(', ').at(-1);
const allIds = [...new Set([...firstIds, ...Object.keys(photos.photoPages)])];

// --- tests -------------------------------------------------------------------

test('adds an album picker and a map toggle to the filters bar', () => {
    assert.equal(picker.tagName, 'SELECT');
    assert.ok(picker.classList.contains('album-picker'));
    assert.equal(picker.getAttribute('aria-label'), 'Photo album');
    assert.deepEqual(picker.options.map(o => [o.textContent, o.value]), [
        ['all photos', 'all'],
        ['Netherlands', 'Netherlands'],
        ['Austria', 'Austria'],
        ['Thailand', 'Thailand'],
    ]);
    assert.equal(picker.value, 'all');
    assert.ok(toggle.classList.contains('map-toggle'));
    assert.equal(toggle.textContent, 'map');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});

test('places map pins at their proportional coordinates', () => {
    const pins = map.children;
    assert.equal(pins.length, 3);
    const coordinates = { Netherlands: [119, 63], Austria: [180, 96], Thailand: [789, 323] };
    for (const pin of pins) {
        assert.equal(pin.tagName, 'BUTTON');
        const [x, y] = coordinates[pin.textContent];
        assert.equal(pin.style.left, x / 920 * 100 + '%');
        assert.equal(pin.style.top, y / 380 * 100 + '%');
        assert.equal(pin.getAttribute('aria-pressed'), 'false');
    }
});

test('shows every photo as a tile with responsive image attributes', () => {
    assert.equal(album.children.length, allIds.length);
    for (const tile of album.children) {
        assert.equal(tile.tagName, 'BUTTON');
        const img = tile.firstElementChild;
        assert.equal(img.tagName, 'IMG');
        assert.equal(img.loading, 'lazy');
        assert.equal(img.decoding, 'async');
        assert.equal(img.sizes, '(max-width: 640px) 45vw, (max-width: 960px) 32vw, 300px');
        const id = img.src.split('photo-')[1].split('?')[0];
        assert.equal(img.src, `https://images.unsplash.com/photo-${id}?w=320&h=260&fit=crop&auto=format&q=72`);
        assert.equal(img.srcset, [320, 480, 640]
            .map(w => `https://images.unsplash.com/photo-${id}?w=${w}&h=${w * 13 / 16}&fit=crop&auto=format&q=72 ${w}w`)
            .join(', '));
    }
});

test('tile alt text and captions come from the photo metadata', () => {
    const names = new Map([...photos.landscapes, ...photos.portraits]);
    const withLocation = tileById('1773432682280-21c63a0fa6c8');
    assert.equal(withLocation.children.length, 2);
    const caption = withLocation.lastElementChild;
    assert.ok(caption.classList.contains('tile-caption'));
    assert.equal(caption.getAttribute('aria-hidden'), 'true');
    assert.equal(caption.textContent, 'Ischgl, Austria');
    assert.equal(withLocation.firstElementChild.alt, names.get('photo-1773432682280-21c63a0fa6c8'));
    const extra = tileById('1793646065066-d3e874d33aed');
    assert.equal(extra.firstElementChild.alt, photos.extraPhotos['1793646065066-d3e874d33aed']);
    const noLocation = tileById('1793645966334-78e2752a68ea');
    assert.equal(noLocation.firstElementChild.alt, names.get('photo-1793645966334-78e2752a68ea'));
    assert.equal(noLocation.children.length, 1, 'no caption without a location');
    for (const tile of album.children) assert.ok(tile.firstElementChild.alt.length > 0);
});

test('country filters keep only matching tiles and sync picker and pins', () => {
    const pins = map.children;
    pins[1].onclick(); // Austria
    const austria = allIds.filter(id => countryOf(photos.photoPages[id]) === 'Austria');
    assert.ok(austria.length > 0 && austria.length < allIds.length);
    assert.equal(album.children.length, austria.length);
    for (const tile of album.children) {
        const id = tile.firstElementChild.src.split('photo-')[1].split('?')[0];
        assert.equal(countryOf(photos.photoPages[id]), 'Austria');
    }
    assert.equal(picker.value, 'Austria');
    assert.equal(pins[1].getAttribute('aria-pressed'), 'true');
    assert.equal(pins[0].getAttribute('aria-pressed'), 'false');
    assert.equal(pins[2].getAttribute('aria-pressed'), 'false');

    picker.value = 'Thailand';
    picker.onchange();
    const thailand = allIds.filter(id => countryOf(photos.photoPages[id]) === 'Thailand');
    assert.ok(thailand.length > 0);
    assert.equal(album.children.length, thailand.length);

    picker.value = 'all';
    picker.onchange();
    assert.equal(album.children.length, allIds.length);
    assert.equal(pins[0].getAttribute('aria-pressed'), 'false');
});

test('tiles are cached and reused across filters', () => {
    picker.value = 'Netherlands';
    picker.onchange();
    assert.ok(album.children.length > 0);
    const tile = album.children[0];
    picker.value = 'all';
    picker.onchange();
    assert.ok(album.children.includes(tile), 'same tile object is reused');
});

test('the map toggle shows and hides the map', () => {
    assert.equal(map.hidden, true);
    toggle.onclick();
    assert.equal(map.hidden, false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    toggle.onclick();
    assert.equal(map.hidden, true);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});

test('every filter change disconnects and re-observes the tiles', () => {
    const disconnects = reveal.disconnects;
    picker.value = 'Austria';
    picker.onchange();
    assert.equal(reveal.disconnects, disconnects + 1);
    assert.equal(reveal.observed.size, album.children.length);
    picker.value = 'all';
    picker.onchange();
});

test('the reveal observer animates intersecting tiles with a capped stagger', () => {
    const list = album.children.slice(0, 7);
    reveal.trigger(list.map(target => ({ target, isIntersecting: true })));
    assert.deepEqual(reveal.unobserved, list);
    assert.equal(reveal.observed.size, album.children.length - 7);
    list.forEach((tile, i) => {
        const anim = tile.animations.at(-1);
        assert.equal(anim.options.duration, 330);
        assert.equal(anim.options.fill, 'backwards');
        assert.equal(anim.options.easing, 'cubic-bezier(.22,.8,.2,1)');
        assert.equal(anim.options.delay, Math.min(i, 5) * 32);
        assert.deepEqual(anim.frames, [
            { opacity: .35, transform: 'translateY(12px) scale(.98)' },
            { opacity: 1, transform: 'none' },
        ]);
    });
    const offscreen = album.children[7];
    const count = offscreen.animations.length;
    reveal.trigger([{ target: offscreen, isIntersecting: false }]);
    assert.equal(offscreen.animations.length, count, 'offscreen tiles are ignored');
    assert.ok(!reveal.unobserved.includes(offscreen));
});

test('reduced motion reveals tiles without animating them', () => {
    calm.matches = true;
    const tile = album.children[8];
    const count = tile.animations.length;
    reveal.trigger([{ target: tile, isIntersecting: true }]);
    assert.ok(reveal.unobserved.includes(tile), 'still unobserved');
    assert.equal(tile.animations.length, count, 'no animation under reduced motion');
    calm.matches = false;
});

test('clicking a tile opens that image in the viewer', () => {
    const tile = album.children[0];
    const img = tile.firstElementChild;
    tile.onclick();
    assert.equal(viewer.open, true);
    const [big] = viewer.children;
    assert.equal(big.src, img.currentSrc || img.src);
    assert.equal(big.alt, img.alt);
    viewer.children[2].children[2].fire('click'); // close button
    assert.equal(viewer.open, false);
});
