import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal DOM mock: enough of the element API for js/blog.js (and shared.js)
// to run without a browser. The vendored markdown-it module is real.

class El {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.id = '';
        this.children = [];
        this.parentElement = null;
        this.attrs = new Map();
        this.style = {};
        this.dataset = {};
        this.animations = [];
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
    _insert(node, index) {
        const child = typeof node === 'string' ? { textContent: node, parentElement: null } : node;
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        child.parentElement = this;
        this.children.splice(index, 0, child);
    }
    append(...nodes) { for (const n of nodes) this._insert(n, this.children.length); }
    replaceChildren(...nodes) {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this.append(...nodes);
    }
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
    animate(frames, options) {
        const anim = { frames, options, onfinish: null, oncancel: null };
        this.animations.push(anim);
        return anim;
    }
    focus(options) { this.focusedWith = options ?? true; }
}

function matchCompound(el, compound) {
    let rest = compound.trim();
    for (const pseudo of rest.match(/:[a-z-]+/g) ?? []) {
        if (!el.states?.has?.(pseudo.slice(1))) return false;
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
const main = new El('main');
root.append(main);

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;

globalThis.document = {
    hidden: false,
    title: '',
    documentElement: new El('html'),
    body: root,
    addEventListener() {},
    createElement: tag => new El(tag),
    querySelector: sel => root.querySelector(sel),
};

// One hashchange listener per module instance, like a page that reloaded.
const globalListeners = new Map();
globalThis.addEventListener = (type, fn) => globalListeners.set(type, fn);
const fireHash = () => globalListeners.get('hashchange')?.({});

globalThis.location = { hostname: 'localhost', hash: '' };

let fetchBehavior = async () => { throw new Error('Unexpected fetch'); };
const fetchCalls = [];
globalThis.fetch = (...args) => { fetchCalls.push(args[0]); return fetchBehavior(...args); };

const scrollCalls = [];
globalThis.scrollTo = (...args) => scrollCalls.push(args[0]);

const flush = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const settle = async () => { // also lets the real dynamic import of markdown-it finish
    await flush();
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 5));
    await flush();
};

const indexCalls = () => fetchCalls.filter(url => url === 'posts/index.json').length;

// --- initial import on localhost with a working local index -------------------

fetchBehavior = async url => {
    if (url === 'posts/index.json') {
        return {
            ok: true,
            json: async () => [
                '2025-01-01-old.md',
                '2026-01-02-new-post.md',
                'notes.md',
                'README.md',
                { name: '2026-03-04-object.md' },
                { name: 'draft.md' },
            ],
        };
    }
    throw new Error('Unexpected fetch: ' + url);
};
await import('../js/blog.js');
await settle();

// --- tests -------------------------------------------------------------------

test('lists valid posts newest first with dates and slug links', () => {
    assert.equal(indexCalls(), 1);
    const [h1, list] = main.children;
    assert.equal(h1.tagName, 'H1');
    assert.equal(h1.textContent, 'blog');
    assert.ok(list.classList.contains('post-list'));
    const links = list.children;
    assert.deepEqual(links.map(l => l.href), ['#2026-03-04-object', '#2026-01-02-new-post', '#2025-01-01-old']);
    const [first] = links;
    assert.equal(first.children[0].textContent, 'object');
    const time = first.children[1];
    assert.equal(time.tagName, 'TIME');
    assert.equal(time.dateTime, '2026-03-04');
    assert.equal(time.textContent, '2026-03-04');
    assert.equal(document.title, 'blog · Maaren Aurich');
    assert.equal(main.animations.length, 1, 'entry animation on first render');
    assert.equal(main.animations[0].options.duration, 230);
});

test('navigates to a post and renders its markdown', async () => {
    fetchBehavior = async url => {
        if (url === 'posts/2026-01-02-new-post.md') {
            return { ok: true, text: async () => '# Hello\n\nSome **bold** text' };
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    location.hash = '#2026-01-02-new-post';
    fireHash();
    await settle();
    const [back, article, time] = main.children;
    assert.equal(back.tagName, 'A');
    assert.equal(back.href, '#');
    assert.equal(back.textContent, '← all posts');
    assert.equal(article.tagName, 'ARTICLE');
    assert.ok(article.innerHTML.includes('<h1>Hello</h1>'));
    assert.ok(article.innerHTML.includes('<strong>bold</strong>'));
    assert.equal(time.tagName, 'TIME');
    assert.equal(time.dateTime, '2026-01-02');
    assert.equal(main.tabIndex, -1);
    assert.deepEqual(main.focusedWith, { preventScroll: true });
    assert.deepEqual(scrollCalls.at(-1), { top: 0, behavior: 'instant' });
});

test('shows an inline error when the post file cannot be loaded', async () => {
    fetchBehavior = async url => {
        if (url === 'posts/2025-01-01-old.md') return { ok: false, status: 404, text: async () => '' };
        throw new Error('Unexpected fetch: ' + url);
    };
    location.hash = '#2025-01-01-old';
    fireHash();
    await settle();
    const [back, article, time] = main.children;
    assert.equal(back.href, '#');
    assert.equal(article.textContent, 'couldn’t load this post');
    assert.equal(time.dateTime, '2025-01-01');
});

test('invalid hashes fall back to the cached listing without refetching', async () => {
    const before = indexCalls();
    location.hash = '#../not-a-post';
    fireHash();
    await settle();
    location.hash = '#plain junk';
    fireHash();
    await settle();
    assert.equal(indexCalls(), before, 'listing request is cached');
    assert.ok(main.children[1].classList.contains('post-list'));
    assert.equal(main.children.length, 2);
});

test('production hostnames try the GitHub API first', async () => {
    location.hostname = 'maarenaurich.com';
    const calls = [];
    fetchBehavior = async url => {
        calls.push(url);
        if (url.startsWith('https://api.github.com/')) {
            return { ok: true, json: async () => [{ name: '2026-05-06-gh-post.md' }, { name: 'draft.md' }] };
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=prod');
    await settle();
    assert.deepEqual(calls, ['https://api.github.com/repos/SSoggyTacoMan/portfolio/contents/blog/posts']);
    const list = main.children[1];
    assert.equal(list.children.length, 1, 'only valid names are listed');
    assert.equal(list.children[0].href, '#2026-05-06-gh-post');
    location.hostname = 'localhost';
});

test('production falls back to the local index when GitHub is unavailable', async () => {
    location.hostname = 'www.maarenaurich.com';
    const calls = [];
    fetchBehavior = async url => {
        calls.push(url);
        if (url.startsWith('https://api.github.com/')) return { ok: false, status: 403 };
        if (url === 'posts/index.json') return { ok: true, json: async () => ['2026-01-01-local.md'] };
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=prod-fallback');
    await settle();
    assert.deepEqual(calls, [
        'https://api.github.com/repos/SSoggyTacoMan/portfolio/contents/blog/posts',
        'posts/index.json',
    ]);
    assert.equal(main.children[1].children[0].href, '#2026-01-01-local');
    location.hostname = 'localhost';
});

test('shows a page-level error when no post list can be loaded', async () => {
    fetchBehavior = async () => { throw new Error('offline'); };
    await import('../js/blog.js?case=no-listing');
    await settle();
    assert.equal(main.textContent, 'couldn’t load the blog');
});

test('a failed listing request is retried on the next navigation', async () => {
    let calls = 0;
    fetchBehavior = async url => {
        if (url === 'posts/index.json') {
            calls++;
            if (calls === 1) throw new Error('offline');
            return { ok: true, json: async () => ['2026-02-02-retried.md'] };
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=retry');
    await settle();
    assert.equal(main.textContent, 'couldn’t load the blog');
    location.hash = '#still-not-a-post';
    fireHash();
    await settle();
    assert.equal(calls, 2, 'failed listing was retried');
    const list = main.children[1];
    assert.ok(list.classList.contains('post-list'));
    assert.equal(list.children[0].href, '#2026-02-02-retried');
});

test('a stale listing rejection does not replace the newer post', async () => {
    location.hostname = 'localhost';
    location.hash = '';
    let rejectListing;
    fetchBehavior = async url => {
        if (url === 'posts/index.json') return new Promise((resolve, reject) => { rejectListing = reject; });
        if (url === 'posts/2026-01-02-newer.md') return { ok: true, text: async () => '# Newer post' };
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=stale-listing-error');
    await flush();
    location.hash = '#2026-01-02-newer';
    fireHash();
    await settle();
    const article = main.querySelector('article');
    assert.ok(article);
    assert.match(article.innerHTML, /Newer post/);
    rejectListing(new Error('offline'));
    await settle();
    assert.equal(main.querySelector('article'), article);
    assert.notEqual(main.textContent, 'couldn’t load the blog');
    location.hash = '';
});

test('stale navigations never overwrite a newer render', async () => {
    let resolvePost;
    fetchBehavior = async url => {
        if (url === 'posts/index.json') return { ok: true, json: async () => ['2026-01-02-aaa.md'] };
        if (url === 'posts/2026-01-02-aaa.md') {
            return new Promise(resolve => {
                resolvePost = () => resolve({ ok: true, text: async () => '# AAA' });
            });
        }
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=stale');
    await settle();
    assert.ok(main.children[1].classList.contains('post-list'));
    location.hash = '#2026-01-02-aaa';
    fireHash(); // turn 2: post request stays pending
    location.hash = '';
    fireHash(); // turn 3: listing resolves from cache
    await settle();
    assert.ok(main.children[1].classList.contains('post-list'), 'listing still shown');
    assert.equal(main.children.length, 2);
    resolvePost();
    await settle();
    assert.ok(main.children[1].classList.contains('post-list'), 'late post render discarded');
    assert.equal(main.children.length, 2);
    assert.equal(document.title, 'blog · Maaren Aurich');
});
