import assert from 'node:assert/strict';
import { test } from 'node:test';

class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.attrs = new Map();
        this.style = {};
        this.dataset = {};
        this.children = [];
        this.queries = new Map();
        this.listeners = new Map();
        this.animations = [];
        const classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(n => classes.add(n)),
            remove: (...names) => names.forEach(n => classes.delete(n)),
            contains: n => classes.has(n),
            toggle(n, force = !classes.has(n)) { if (force) classes.add(n); else classes.delete(n); },
        };
    }
    append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
    prepend(n) { n.parentElement = this; this.children.unshift(n); }
    remove() { this.parentElement.children = this.parentElement.children.filter(n => n !== this); }
    get firstElementChild() { return this.children[0]; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    removeAttribute(k) { this.attrs.delete(k); }
    contains(n) { return n === this || this.children.some(c => c.contains(n)); }
    closest() { return this.host ?? null; }
    querySelector(selector) {
        if (!this.queries.has(selector)) this.queries.set(selector, new Element());
        return this.queries.get(selector);
    }
    addEventListener(type, listener) {
        const listeners = this.listeners.get(type) ?? [];
        listeners.push(listener);
        this.listeners.set(type, listeners);
    }
    fire(type, event = {}) {
        for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
    getBoundingClientRect() {
        return this.rect || { left: 0, width: 100 };
    }
    animate(frames, options) {
        const anim = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
        this.animations.push(anim);
        return anim;
    }
}

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
const body = new Element('body');
globalThis.document = {
    body, documentElement: new Element('html'), hidden: false,
    events: new Map(),
    querySelector: () => null,
    addEventListener(k, fn) { this.events.set(k, fn); },
    createElement: tag => new Element(tag),
};
let playBehavior = async () => {};
let audio;
globalThis.Audio = class {
    constructor() {
        audio = this;
        this.events = new Map();
        this.duration = 30;
        this.currentTime = 0;
        this.volume = 1;
        this.paused = true;
    }
    set src(url) { this.url = url; this.currentTime = 0; }
    get src() { return this.url; }
    play() { this.paused = false; return playBehavior(this.src); }
    pause() { this.paused = true; }
    addEventListener(k, fn) { this.events.set(k, fn); }
};
let fetchBehavior = async () => { throw new Error('Unexpected fetch'); };
globalThis.fetch = (...args) => fetchBehavior(...args);
const { coverAction, coverTint, stopPreviewWithin } = await import('./previews.js');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const track = (id, extra = {}) => ({ id, name: `Song ${id}`, artists: [{ name: 'Artist' }], spotifyPreview: `https://example.com/${id}.mp3`, ...extra });

test('inline preview interaction regressions', async t => {
    await t.test('playback mounts the slim glass player and inline progress', async () => {
        const button = coverAction(track(1));
        button.host = new Element('li');
        button.onclick();
        await flush();
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.equal(button.host.firstElementChild.className, 'preview-track');
        assert.equal(button.querySelector('.ring-fill').animations.at(-1).options.duration, 30000);
        assert.equal(body.children.length, 1);
        assert.equal(body.children[0].id, 'preview-dock');
        assert.equal(body.children[0].dataset.state, 'playing');
        stopPreviewWithin(button);
    });
    await t.test('Escape respects other dismissals before closing the dock', async t => {
        const button = coverAction(track(20));
        button.onclick();
        await flush();
        const keydown = document.events.get('keydown');
        const dock = body.children[0];
        keydown({ key: 'Escape', defaultPrevented: true });
        assert.ok(dock.classList.contains('open'));
        const query = t.mock.method(document, 'querySelector', selector => selector === 'dialog[open]');
        keydown({ key: 'Escape' });
        assert.ok(dock.classList.contains('open'));
        query.mock.restore();
        keydown({ key: 'Escape' });
        assert.ok(!dock.classList.contains('open'));
    });
    await t.test('pause and resume retain position', async () => {
        const button = coverAction(track(2));
        button.onclick();
        await flush();
        audio.currentTime = 12;
        const dock = body.children[0];
        dock.querySelector('.dock-toggle').onclick();
        assert.equal(dock.dataset.state, 'paused');
        assert.equal(dock.querySelector('.dock-time').textContent, '0:12 / 0:30');
        assert.equal(dock.querySelector('.dock-toggle').getAttribute('aria-label'), 'Resume preview');
        assert.equal(audio.paused, true);
        assert.equal(button.dataset.paused, 'true');
        button.onclick();
        await flush();
        assert.equal(audio.currentTime, 12);
        assert.equal(button.dataset.paused, undefined);
        assert.equal(body.children[0].dataset.state, 'playing');
        stopPreviewWithin(button);
    });
    await t.test('switching during lookup ignores late results', async () => {
        let resolve;
        fetchBehavior = () => new Promise(r => { resolve = r; });
        const slow = coverAction(track(4, { spotifyPreview: null }));
        slow.onclick();
        await flush();
        const fast = coverAction(track(5));
        fast.onclick();
        await flush();
        resolve({ ok: true, json: async () => ({ item: { spotifyPreview: 'https://example.com/late.mp3' } }) });
        await flush();
        assert.equal(audio.src, 'https://example.com/5.mp3');
        assert.equal(slow.getAttribute('aria-busy'), null);
        assert.equal(fast.getAttribute('aria-pressed'), 'true');
        stopPreviewWithin(fast);
    });
    await t.test('failed Spotify preview falls back to Apple and caches it', async () => {
        let badCalls = 0;
        playBehavior = async url => { if (url.includes('bad')) { badCalls++; throw new Error('unavailable'); } };
        const button = coverAction(track(7, { spotifyPreview: 'https://example.com/bad.mp3', appleMusicPreview: 'https://example.com/apple.m4a' }));
        button.onclick();
        await flush();
        assert.equal(audio.src, 'https://example.com/apple.m4a');
        stopPreviewWithin(button);
        button.onclick();
        await flush();
        assert.equal(badCalls, 1);
        stopPreviewWithin(button);
        playBehavior = async url => { if (url.endsWith('apple.m4a')) throw new Error('expired'); };
        button.onclick();
        await flush();
        assert.equal(audio.src, 'https://example.com/bad.mp3');
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        stopPreviewWithin(button);
        playBehavior = async () => {};
    });
    await t.test('stalled or failed starts release the spinner and allow retry', async t => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const previousFetch = fetchBehavior;
        t.after(() => {
            fetchBehavior = previousFetch;
            playBehavior = async () => {};
        });
        fetchBehavior = async () => ({ ok: true, json: async () => ({}) });
        const song = track(12);
        const button = coverAction(song);
        for (const play of [() => new Promise(() => {}), async () => { throw new Error('offline'); }]) {
            playBehavior = play;
            button.onclick();
            t.mock.timers.tick(8100);
            await flush();
            assert.equal(audio.paused, true);
            assert.equal(button.getAttribute('aria-busy'), null);
            assert.ok(!button.disabled && !coverAction(song).disabled);
        }
        playBehavior = async () => {};
        button.onclick();
        await flush();
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        stopPreviewWithin(button);
    });
    await t.test('leaving the container stops audio and cancels progress', async () => {
        const button = coverAction(track(8));
        button.onclick();
        await flush();
        const animation = button.querySelector('.ring-fill').animations.at(-1);
        stopPreviewWithin(button);
        assert.equal(audio.paused, true);
        assert.equal(button.getAttribute('aria-pressed'), 'false');
        assert.equal(animation.cancelled, true);
    });
    await t.test('autoplay block caches resolved URL for another tap', async () => {
        let calls = 0;
        fetchBehavior = async () => ({ ok: true, json: async () => ({ item: { appleMusicPreview: 'https://example.com/resolved.m4a' } }) });
        playBehavior = async () => {
            if (++calls === 1) throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
        };
        const button = coverAction(track(10, { spotifyPreview: null }));
        button.onclick();
        await flush();
        assert.equal(button.title, 'Tap again to play preview');
        fetchBehavior = async () => { throw new Error('Cached URL should skip fetch'); };
        button.onclick();
        await flush();
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.equal(audio.src, 'https://example.com/resolved.m4a');
        stopPreviewWithin(button);
        playBehavior = async () => {};
    });
    await t.test('ended playback clears host state', async () => {
        const button = coverAction(track(11));
        button.host = new Element('li');
        button.onclick();
        await flush();
        audio.onended();
        assert.equal(button.host.classList.contains('is-previewing'), false);
        assert.equal(button.getAttribute('aria-pressed'), 'false');
    });
    await t.test('scrubbing paints continuously but seeks only on release', async t => {
        const button = coverAction(track(30));
        button.onclick();
        await flush();
        const dock = body.children[0];
        const scrub = dock.querySelector('.dock-scrub');
        scrub.rect = { left: 100, width: 200 };
        const descriptor = Object.getOwnPropertyDescriptor(audio, 'currentTime');
        let current = audio.currentTime;
        let seeks = 0;
        Object.defineProperty(audio, 'currentTime', {
            configurable: true,
            get: () => current,
            set: value => { current = value; seeks++; }
        });
        t.after(() => {
            stopPreviewWithin(button);
            Object.defineProperty(audio, 'currentTime', descriptor);
        });

        scrub.fire('pointerdown', { clientX: 150, pointerId: 1 });
        scrub.fire('pointermove', { clientX: 250 });
        assert.equal(seeks, 0, 'pointer moves do not seek the audio stream');
        assert.equal(scrub.getAttribute('aria-valuenow'), '23', 'the UI still follows the drag');
        scrub.fire('pointerup');
        assert.equal(seeks, 1, 'release commits one seek');
        assert.equal(current, 22.5);
        assert.equal(dock.classList.contains('is-scrubbing'), false);

        scrub.fire('pointerdown', { clientX: 150, pointerId: 2 });
        scrub.fire('pointermove', { clientX: 200 });
        scrub.fire('lostpointercapture');
        assert.equal(seeks, 1, 'capture loss releases without another seek');
        assert.equal(current, 22.5);
        assert.equal(dock.classList.contains('is-scrubbing'), false);
    });
    await t.test('audio ending mid-drag waits for the release', async () => {
        const button = coverAction(track(31));
        const dock = body.children[0];
        const scrub = dock.querySelector('.dock-scrub');
        scrub.rect = { left: 0, width: 100 };
        const endDuringDrag = async clientX => {
            button.onclick();
            await flush();
            scrub.fire('pointerdown', { clientX: 90, pointerId: 1 });
            scrub.fire('pointermove', { clientX });
            audio.currentTime = 30;
            audio.paused = true;
            audio.onended();
            assert.ok(dock.classList.contains('open'), 'the player stays under the finger');
        };

        await endDuringDrag(20);
        scrub.fire('pointerup');
        await flush();
        assert.equal(audio.currentTime, 6);
        assert.equal(audio.paused, false, 'playback continues from the release point');
        assert.equal(dock.dataset.state, 'playing');
        stopPreviewWithin(button);

        await endDuringDrag(100);
        scrub.fire('pointerup');
        assert.ok(!dock.classList.contains('open'), 'releasing at the end closes the player');

        await endDuringDrag(20);
        scrub.fire('pointercancel');
        assert.ok(!dock.classList.contains('open'), 'a cancelled drag closes the player');
    });
    await t.test('reduced motion uses static inline progress', async () => {
        media.matches = true;
        const button = coverAction(track(9));
        const ring = button.querySelector('.ring-fill');
        button.onclick();
        await flush();
        audio.currentTime = 15;
        audio.events.get('timeupdate')();
        assert.equal(ring.animations.length, 0);
        assert.equal(ring.style.strokeDashoffset, '0.5');
        stopPreviewWithin(button);
        media.matches = false;
        assert.equal(body.children[0].classList.contains('open'), false);
    });
});

test('cover tint picks the strongest hue and keeps white text readable', () => {
    const cover = (...areas) => areas.flatMap(([count, ...rgb]) => Array.from({ length: count }, () => [...rgb, 255]).flat());
    const contrast = rgb => {
        const [r, g, b] = rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
        return 1.05 / (r * .2126 + g * .7152 + b * .0722 + .05);
    };
    const red = coverTint(cover([80, 0, 0, 0], [20, 220, 60, 65]));
    assert.ok(red[0] > red[1] * 2 && red[0] > red[2] * 2, 'a mostly black cover still gives its red');
    for (const rgb of [[255, 240, 0], [0, 255, 255], [255, 0, 0], [20, 20, 90], [255, 190, 200]]) {
        assert.ok(contrast(coverTint(cover([100, ...rgb]))) >= 4.5, `white text on ${rgb}`);
    }
    assert.equal(coverTint(cover([50, 0, 0, 0], [50, 255, 255, 255])), null);
});

test('a downward swipe on the song closes the player without seeking', async () => {
    const button = coverAction(track(30));
    button.onclick();
    await flush();
    const dock = body.children[0];
    const scrub = dock.querySelector('.dock-scrub');
    scrub.rect = { left: 0, width: 100 };
    dock.contains = scrub.contains = node => node === scrub;
    const touch = (clientX, clientY) => ({ target: scrub, touches: [{ clientX, clientY }] });
    audio.currentTime = 5;

    scrub.fire('pointerdown', { clientX: 80, pointerId: 1 });
    dock.fire('touchstart', touch(80, 10));
    dock.fire('touchmove', touch(110, 12));
    dock.fire('touchend');
    scrub.fire('pointerup');
    assert.ok(dock.classList.contains('open'), 'a sideways drag seeks');
    assert.equal(audio.currentTime, 24);

    scrub.fire('pointerdown', { clientX: 20, pointerId: 2 });
    dock.fire('touchstart', touch(20, 10));
    dock.fire('touchmove', touch(22, 90));
    scrub.fire('pointerup');
    assert.equal(audio.currentTime, 24);
    dock.fire('touchend');
    assert.ok(!dock.classList.contains('open'));
});
