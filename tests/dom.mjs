// AI CODE START
// Minimal DOM for page tests. Each test file runs in its own Node process.
export class El {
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
    get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n === globalThis.document?.body; }
    _insert(node, index) {
        const child = typeof node === 'string' ? { textContent: node, parentElement: null } : node;
        if (child.parentElement) {
            // DOM move semantics: appending a node detaches it from its old parent
            const old = child.parentElement;
            old.children = old.children.filter(c => c !== child);
            if (old === this && index > old.children.length) index = old.children.length;
        }
        child.parentElement = this;
        this.children.splice(index, 0, child);
    }
    append(...nodes) { for (const n of nodes) this._insert(n, this.children.length); }
    prepend(...nodes) { for (const n of [...nodes].reverse()) this._insert(n, 0); }
    add(option) { this.append(option); }
    get options() { return this.children; }
    replaceChildren(...nodes) {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this._text = '';
        this.append(...nodes);
    }
    replaceWith(node) {
        const parent = this.parentElement;
        if (!parent) return;
        const i = parent.children.indexOf(this);
        if (i === -1) return;
        parent.children[i] = node;
        node.parentElement = parent;
        this.parentElement = null;
    }
    remove() {
        const parent = this.parentElement;
        if (parent) parent.children = parent.children.filter(c => c !== this);
        this.parentElement = null;
    }
    after(node) {
        const parent = this.parentElement;
        if (parent) parent._insert(node, parent.children.indexOf(this) + 1);
    }
    contains(node) { return node === this || this.children.some(c => c instanceof El && c.contains(node)); }
    matches(selector) { return matchesSelector(this, selector); }
    closest(selector) {
        let n = this;
        while (n) {
            if (n instanceof El && n.matches(selector)) return n;
            n = n.parentElement;
        }
        return null;
    }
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
    getElementsByTagName(tag) {
        const wanted = tag.toUpperCase();
        const found = [];
        const walk = node => {
            for (const c of node.children) {
                if (c instanceof El) {
                    if (c.tagName === wanted) found.push(c);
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
    getBoundingClientRect() {
        return this._classes.has('big')
            ? { left: 0, top: 0, width: 400, height: 400 }
            : { left: 100, top: 100, width: 200, height: 150 };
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

export function installPhotoDom() {
    const root = new El('body');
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
        decode() { return Image.failDecode ? Promise.reject(new Error('decode failed')) : Promise.resolve(); }
    };
    return { root, mediaQueries, observers };
}
// AI CODE END
