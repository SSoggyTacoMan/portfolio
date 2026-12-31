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
        this.events = new Map();
        this.animations = [];
        this.textContent = '';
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
    addEventListener(k, fn) { this.events.set(k, fn); }
    emit(k, e = {}) { this.events.get(k)?.(e); }
    contains(n) { return n === this || this.children.some(c => c.contains(n)); }
    closest() { return this.host ?? null; }
    querySelector(selector) {
        if (!this.queries.has(selector)) {
            const el = new Element(selector.includes('toggle') || selector.includes('close') ? 'button' : 'span');
            this.append(el);
            this.queries.set(selector, el);
        }
        return this.queries.get(selector);
    }
    animate(frames, options) {
        const anim = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
        this.animations.push(anim);
        return anim;
    }
    getBoundingClientRect() { return { left: 0, width: 100 }; }
    focus() { document.activeElement = this; }
}

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
const body = new Element('body');
globalThis.document = {
    body, documentElement: new Element('html'), hidden: false,
    events: new Map(),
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
const { coverAction, stopPreviewWithin } = await import('./previews.js');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const track = (id, extra = {}) => ({ id, name: `Song ${id}`, artists: [{ name: 'Artist' }], spotifyPreview: `https://example.com/${id}.mp3`, ...extra });
const dock = () => body.children.find(n => n.id === 'preview-dock');

test('preview player interaction regressions', async t => {
    await t.test('inline playback opens dock and creates row progress', async () => {
        const button = coverAction(track(1));
        button.host = new Element('li');
        button.onclick();
        await flush();
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.equal(dock().dataset.state, 'playing');
        assert.equal(dock().inert, false);
        assert.equal(button.host.firstElementChild.className, 'preview-track');
        assert.equal(dock().querySelector('.dock-ring .ring-fill').animations.at(-1).options.duration, 30000);
        stopPreviewWithin(button);
        assert.equal(dock().inert, true);
    });
    await t.test('pause and resume retain position and keep dock open', async () => {
        const button = coverAction(track(2));
        button.onclick();
        await flush();
        audio.currentTime = 12;
        button.onclick();
        assert.equal(dock().dataset.state, 'paused');
        assert.equal(audio.paused, true);
        assert.equal(button.getAttribute('data-paused'), 'true');
        assert.equal(dock().classList.contains('open'), true);
        button.onclick();
        await flush();
        assert.equal(audio.currentTime, 12);
        assert.equal(dock().dataset.state, 'playing');
        assert.equal(button.getAttribute('data-paused'), null);
        stopPreviewWithin(button);
    });
    await t.test('switching during lookup ignores late results and resets loading time', async () => {
        const first = coverAction(track(3));
        first.onclick();
        await flush();
        audio.currentTime = 20;
        let resolve;
        fetchBehavior = () => new Promise(r => { resolve = r; });
        const slow = coverAction(track(4, { spotifyPreview: null }));
        slow.onclick();
        await flush();
        assert.equal(dock().querySelector('.dock-time').textContent, '0:00');
        assert.equal(dock().querySelector('.dock-scrub').getAttribute('aria-valuenow'), '0');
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
    await t.test('keyboard and pointer scrubbing sync with paused player', async () => {
        const button = coverAction(track(6));
        button.onclick();
        await flush();
        button.onclick();
        const slider = dock().querySelector('.dock-scrub');
        slider.emit('keydown', { key: 'End', preventDefault() {} });
        assert.equal(audio.currentTime, 30);
        slider.emit('keydown', { key: 'Home', preventDefault() {} });
        assert.equal(audio.currentTime, 0);
        slider.emit('pointerdown', { clientX: 50, pointerId: 1 });
        assert.equal(audio.currentTime, 15);
        slider.emit('pointerup');
        assert.equal(slider.getAttribute('aria-valuenow'), '15');
        stopPreviewWithin(button);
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
        playBehavior = async () => {};
    });
    await t.test('close restores focus and cancels progress', async () => {
        const button = coverAction(track(8));
        button.onclick();
        await flush();
        const ringAnim = dock().querySelector('.dock-ring .ring-fill').animations.at(-1);
        const close = dock().querySelector('.dock-close');
        close.focus();
        close.onclick();
        assert.equal(document.activeElement, button);
        assert.equal(dock().getAttribute('aria-hidden'), 'true');
        assert.equal(ringAnim.cancelled, true);
    });
    await t.test('autoplay block caches resolved URL for a fresh user gesture', async () => {
        let calls = 0;
        fetchBehavior = async () => ({ ok: true, json: async () => ({ item: { appleMusicPreview: 'https://example.com/resolved.m4a' } }) });
        playBehavior = async () => {
            if (++calls === 1) throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
        };
        const button = coverAction(track(10, { spotifyPreview: null }));
        button.onclick();
        await flush();
        assert.equal(button.title, 'Tap again to play preview');
        assert.equal(dock().classList.contains('open'), false);
        fetchBehavior = async () => { throw new Error('Cached URL should skip fetch'); };
        button.onclick();
        await flush();
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.equal(audio.src, 'https://example.com/resolved.m4a');
        stopPreviewWithin(button);
        playBehavior = async () => {};
    });
    await t.test('ended playback clears host and dock state', async () => {
        const button = coverAction(track(11));
        button.host = new Element('li');
        button.onclick();
        await flush();
        audio.onended();
        assert.equal(button.host.classList.contains('is-previewing'), false);
        assert.equal(button.getAttribute('aria-pressed'), 'false');
        assert.equal(dock().inert, true);
    });
    await t.test('reduced motion sets static progress without animations', async () => {
        media.matches = true;
        const button = coverAction(track(9));
        const ring = dock().querySelector('.dock-ring .ring-fill');
        const count = ring.animations.length;
        button.onclick();
        await flush();
        audio.currentTime = 15;
        audio.events.get('timeupdate')();
        assert.equal(ring.animations.length, count);
        assert.equal(ring.style.strokeDashoffset, '0.5');
        stopPreviewWithin(button);
        media.matches = false;
    });
});
