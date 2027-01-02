// AI CODE START
import { setImmediate as nextTurn } from 'node:timers/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { El } from './dom.mjs';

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

async function settle() {
    const deadline = Date.now() + 3000;
    do {
        await nextTurn();
        if (main.children[1]?.textContent !== 'loading…') return;
    } while (Date.now() < deadline);
    assert.fail('Blog post did not finish rendering');
}

const indexCalls = () => fetchCalls.filter(url => url === '/blog/posts/index.json').length;

// --- initial import on localhost with a working local index -------------------

fetchBehavior = async url => {
    if (url === '/blog/posts/index.json') {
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
        if (url === '/blog/posts/2026-01-02-new-post.md') {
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
        if (url === '/blog/posts/2025-01-01-old.md') return { ok: false, status: 404, text: async () => '' };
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

for (const host of ['maarenaurich.com', 'www.maarenaurich.com']) {
    test(host + ' lists only posts from this deployment', async t => {
        location.hostname = host;
        t.after(() => { location.hostname = 'localhost'; });
        const calls = [];
        fetchBehavior = async url => {
            calls.push(url);
            return { ok: true, json: async () => ['2026-01-01-local.md'] };
        };
        await import('../js/blog.js?host=' + host);
        await settle();
        assert.deepEqual(calls, ['/blog/posts/index.json']);
        assert.equal(main.children[1].children[0].href, '#2026-01-01-local');
    });
}

test('shows a page-level error when no post list can be loaded', async () => {
    fetchBehavior = async () => { throw new Error('offline'); };
    await import('../js/blog.js?case=no-listing');
    await settle();
    assert.equal(main.textContent, 'couldn’t load the blog');
});

test('a failed listing request is retried on the next navigation', async () => {
    let calls = 0;
    fetchBehavior = async url => {
        if (url === '/blog/posts/index.json') {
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
        if (url === '/blog/posts/index.json') return new Promise((resolve, reject) => { rejectListing = reject; });
        if (url === '/blog/posts/2026-01-02-newer.md') return { ok: true, text: async () => '# Newer post' };
        throw new Error('Unexpected fetch: ' + url);
    };
    await import('../js/blog.js?case=stale-listing-error');
    await nextTurn();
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
        if (url === '/blog/posts/index.json') return { ok: true, json: async () => ['2026-01-02-aaa.md'] };
        if (url === '/blog/posts/2026-01-02-aaa.md') {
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

test('old links still open the renamed my site post', async () => {
    fetchBehavior = async url => {
        assert.equal(url, '/blog/posts/2026-12-31-my-site.md');
        return { ok: true, text: async () => '# my site :D' };
    };
    location.hash = '#2026-12-31-my-portfolio';
    fireHash();
    await settle();
    assert.match(main.children[1].innerHTML, /my site :D/);
});
// AI CODE END
