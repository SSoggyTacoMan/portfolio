// Minimal DOM stand-ins for node:test. Not a real browser: just enough surface
// for the site's modules to run and for tests to inspect what they built.

export class El {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.dataset = {};
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = new Map();
        this.listeners = new Map();
        this.animations = [];
        this.isConnected = false;
        this.hidden = false;
        this._text = '';
        this.style = {
            _props: new Map(),
            setProperty: (k, v) => this.style._props.set(k, String(v)),
            getPropertyValue: k => this.style._props.get(k) ?? '',
        };
        const classes = new Set();
        this.classList = {
            add: (...ns) => ns.forEach(n => classes.add(n)),
            remove: (...ns) => ns.forEach(n => classes.delete(n)),
            contains: n => classes.has(n),
            toggle: (n, force) => {
                const add = force === undefined ? !classes.has(n) : !!force;
                add ? classes.add(n) : classes.delete(n);
                return add;
            },
        };
    }
    get textContent() {
        if (this.children.length) return this.children.map(c => typeof c === 'string' ? c : c.textContent).join('');
        return this._text;
    }
    set textContent(v) {
        this.children = [];
        this._text = String(v);
    }
    set innerHTML(v) { this.children = []; this._text = String(v); }
    get innerHTML() { return this._text; }
    get isConnected() {
        let node = this;
        while (node.parentElement) node = node.parentElement;
        return node._connected === true;
    }
    set isConnected(v) { this._connected = v; }
    _adopt(node) {
        if (node && typeof node === 'object') {
            const old = node.parentNode;
            if (old) {
                const i = old.children.indexOf(node);
                if (i !== -1) old.children.splice(i, 1);
            }
            node.parentNode = this;
            node.parentElement = this;
        }
    }
    append(...nodes) {
        for (const node of nodes) {
            this._adopt(node);
            this.children.push(node);
        }
    }
    prepend(node) {
        this._adopt(node);
        this.children.unshift(node);
    }
    appendChild(node) { this.append(node); return node; }
    replaceChildren(...nodes) {
        for (const c of this.children) if (c && typeof c === 'object') { c.parentNode = null; c.parentElement = null; }
        this.children = [];
        this._text = '';
        this.append(...nodes);
    }
    replaceWith(node) {
        const parent = this.parentNode;
        if (!parent) return;
        const i = parent.children.indexOf(this);
        if (i === -1) return;
        parent.children.splice(i, 1, node);
        if (node && typeof node === 'object') { node.parentNode = parent; node.parentElement = parent; }
        this.parentNode = null;
        this.parentElement = null;
    }
    remove() {
        const parent = this.parentNode;
        if (parent) {
            const i = parent.children.indexOf(this);
            if (i !== -1) parent.children.splice(i, 1);
        }
        this.parentNode = null;
        this.parentElement = null;
    }
    after(node) {
        const parent = this.parentNode;
        if (!parent) return;
        parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
        if (node && typeof node === 'object') { node.parentNode = parent; node.parentElement = parent; }
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        const i = list.indexOf(fn);
        if (i !== -1) list.splice(i, 1);
    }
    dispatch(type, event = {}) {
        event.type = type;
        event.target ??= this;
        for (const fn of this.listeners.get(type) || []) fn(event);
    }
    animate(frames, options) {
        const animation = { frames, options, onfinish: null, oncancel: null, cancel() { this.oncancel?.(); } };
        this.animations.push(animation);
        return animation;
    }
    focus() {}
    matches(selector) {
        return selector.split(',').some(part => {
            part = part.trim();
            const not = part.match(/^:not\((.+)\)$/);
            if (not) return !this.matches(not[1]);
            if (part.startsWith('.')) return this.classList.contains(part.slice(1)) || this.className.split(/\s+/).includes(part.slice(1));
            if (part.startsWith(':')) return false; // pseudo-classes never match in tests
            return this.tagName === part.toUpperCase();
        });
    }
    _walk(fn) {
        for (const child of this.children) {
            if (child && typeof child === 'object') {
                if (fn(child)) return child;
                const found = child._walk?.(fn);
                if (found) return found;
            }
        }
        return null;
    }
    querySelector(selector) {
        const part = selector.split(',').map(s => s.trim());
        const wanted = part[0].replace(/^:scope\s*>\s*/, '');
        if (selector.startsWith(':scope >')) {
            for (const child of this.children) {
                if (child && typeof child === 'object' && child.matches(wanted)) return child;
            }
            return null;
        }
        return this._walk(node => part.some(p => node.matches(p)));
    }
    querySelectorAll(selector) {
        const parts = selector.split(',').map(s => s.trim());
        const out = [];
        const walk = node => {
            for (const child of node.children) {
                if (child && typeof child === 'object') {
                    if (parts.some(p => child.matches(p))) out.push(child);
                    walk(child);
                }
            }
        };
        walk(this);
        return out;
    }
    getElementsByTagName(tag) {
        return this.querySelectorAll(tag);
    }
    closest(selector) {
        let node = this;
        while (node) {
            if (node.matches?.(selector)) return node;
            node = node.parentElement;
        }
        return null;
    }
    contains(node) {
        while (node) {
            if (node === this) return true;
            node = node.parentElement;
        }
        return false;
    }
    get firstElementChild() { return this.children.find(c => typeof c === 'object') ?? null; }
    get lastElementChild() { return this.children.findLast(c => typeof c === 'object') ?? null; }
    add(option) { this.children.push(option); } // <select>
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatch('close'); }
}

export class Option extends El {
    constructor(text, value) {
        super('option');
        this.textContent = text;
        this.value = value;
    }
}

export class FakeImage extends El {
    constructor() {
        super('img');
        this._src = '';
    }
    get src() { return this._src; }
    set src(v) {
        this._src = v;
        this.attributes.set('src', v);
        queueMicrotask(() => this.onload?.());
    }
    decode() { return Promise.resolve(); }
}

export class FakeObserver {
    static instances = [];
    constructor(callback, options) {
        this.callback = callback;
        this.options = options;
        this.observed = new Set();
        FakeObserver.instances.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.observed.clear(); }
    fire(entries) { this.callback(entries, this); }
    intersect(target, isIntersecting = true) { this.fire([{ target, isIntersecting }]); }
}

export function installDom({ ids = {}, selectors = {}, location } = {}) {
    const documentListeners = new Map();
    const windowListeners = new Map();
    const elements = new Map();
    const documentElement = new El('html');
    const head = new El('head');
    documentElement._connected = true;
    head._connected = true;
    const doc = {
        documentElement,
        head,
        hidden: false,
        title: '',
        createElement: tag => new El(tag),
        createElementNS: (ns, tag) => new El(tag),
        createDocumentFragment: () => new El('fragment'),
        getElementById: id => {
            if (!elements.has(id)) elements.set(id, ids[id] ?? new El('div'));
            return elements.get(id);
        },
        querySelector: sel => selectors[sel] ?? null,
        querySelectorAll: sel => selectors[sel] ? [].concat(selectors[sel]) : [],
        addEventListener: (type, fn) => documentListeners.set(type, fn),
        startViewTransition: undefined,
    };
    const previous = {
        matchMedia: globalThis.matchMedia,
        document: globalThis.document,
        IntersectionObserver: globalThis.IntersectionObserver,
        Image: globalThis.Image,
        Option: globalThis.Option,
        addEventListener: globalThis.addEventListener,
        location: globalThis.location,
        scrollTo: globalThis.scrollTo,
        innerWidth: globalThis.innerWidth,
        innerHeight: globalThis.innerHeight,
        devicePixelRatio: globalThis.devicePixelRatio,
    };
    const media = [];
    globalThis.matchMedia = query => {
        const m = {
            matches: false,
            media: query,
            listeners: new Map(),
            addEventListener(t, fn) { this.listeners.set(t, fn); },
        };
        media.push(m);
        return m;
    };
    globalThis.document = doc;
    globalThis.IntersectionObserver = FakeObserver;
    globalThis.Image = FakeImage;
    globalThis.Option = Option;
    globalThis.location = location ?? { hostname: 'localhost', hash: '' };
    globalThis.scrollTo = () => {};
    globalThis.innerWidth = 1200;
    globalThis.innerHeight = 800;
    globalThis.devicePixelRatio = 2;
    globalThis.addEventListener = (type, fn) => windowListeners.set(type, fn);
    return { doc, media, elements, documentListeners, windowListeners, FakeObserver };
}
