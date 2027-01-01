import assert from 'node:assert/strict';
import test from 'node:test';

class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.style = {};
        this.dataset = {};
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = new Map();
        this.events = new Map();
        this.animations = [];
        this.isConnected = true;
        this.textContent = '';
        this.innerHTML = '';
        const classes = new Set();
        this.classList = {
            toggle(name, force) {
                const add = force === undefined ? !classes.has(name) : Boolean(force);
                if (add) classes.add(name);
                else classes.delete(name);
                return add;
            },
            contains: name => classes.has(name),
        };
    }
    append(...nodes) {
        for (const node of nodes) {
            if (node && typeof node === 'object') {
                node.parentNode = this;
                node.parentElement = this;
            }
            this.children.push(node);
        }
    }
    prepend(node) {
        if (node && typeof node === 'object') {
            node.parentNode = this;
            node.parentElement = this;
        }
        this.children.unshift(node);
    }
    replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
    }
    replaceWith(node) {
        const parent = this.parentNode;
        if (!parent) return;
        const index = parent.children.indexOf(this);
        if (index === -1) return;
        parent.children.splice(index, 1, node);
        if (node && typeof node === 'object') {
            node.parentNode = parent;
            node.parentElement = parent;
        }
        this.parentNode = null;
        this.parentElement = null;
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    addEventListener(type, listener) {
        const listeners = this.events.get(type) || [];
        listeners.push(listener);
        this.events.set(type, listeners);
    }
    emit(type, event = {}) {
        for (const listener of this.events.get(type) || []) listener(event);
    }
    animate(frames, options) {
        const animation = { frames, options };
        this.animations.push(animation);
        return animation;
    }
    focus(options) {
        this.focused = true;
        this.focusOptions = options;
    }
    closest() { return this.host ?? null; }
    querySelectorAll(selector) { return this.photoList?.[selector] ?? []; }
}

const viewer = new Element('dialog');
viewer.open = false;
viewer.showModalCalls = 0;
viewer.closeCalls = 0;
viewer.showModal = () => {
    viewer.open = true;
    viewer.showModalCalls += 1;
};
viewer.close = () => {
    viewer.open = false;
    viewer.closeCalls += 1;
};

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
globalThis.document = {
    documentElement: new Element('html'),
    hidden: false,
    getElementById: id => id === 'viewer' ? viewer : null,
    createElement: tag => new Element(tag),
    createElementNS: (namespace, tag) => new Element(tag),
    addEventListener() {},
};

const images = [];
globalThis.Image = class extends Element {
    constructor() {
        super('img');
        this.currentSrc = '';
        this.alt = '';
        images.push(this);
    }
};
globalThis.innerWidth = 600;
globalThis.innerHeight = 400;
globalThis.devicePixelRatio = 2;

const { deviceBadge, openPhoto, photoLink, viewing } = await import('../js/viewer.js?test=viewer');

const firstSrc = 'https://images.unsplash.com/photo-1793645978901-249e8577107e';
const secondSrc = 'https://images.unsplash.com/photo-1793645972961-4f9343e35f1f';

function makeImage(src = firstSrc, properties = {}) {
    const img = new Element('img');
    img.src = src;
    img.currentSrc = '';
    img.alt = 'Test photo';
    Object.assign(img, properties);
    return img;
}

function makeGrid(photos, connected = true) {
    const grid = new Element('div');
    grid.isConnected = connected;
    grid.photoList = { img: photos };
    for (const photo of photos) photo.host = grid;
    return grid;
}

function resetViewer() {
    document.startViewTransition = undefined;
    media.matches = false;
    document.hidden = false;
    viewer.emit('click', { target: { closest: () => null } });
    viewer.open = false;
    viewer.replaceChildren();
    viewer.showModalCalls = 0;
    viewer.closeCalls = 0;
    images.length = 0;
}

test.afterEach(resetViewer);
resetViewer();

test('deviceBadge returns null without a device and renders phone and camera icons', () => {
    assert.equal(deviceBadge('', 'badge'), null);
    const phone = deviceBadge('Pixel 9', 'viewer-device');
    assert.equal(phone.tagName, 'SPAN');
    assert.equal(phone.className, 'viewer-device');
    assert.equal(phone.getAttribute('aria-label'), 'Shot on Pixel 9');
    assert.equal(phone.children[0].tagName, 'SVG');
    assert.match(phone.children[0].innerHTML, /<rect/);
    assert.equal(phone.children[1], 'Pixel 9');

    const camera = deviceBadge('Canon EOS 100D', 'badge');
    assert.match(camera.children[0].innerHTML, /<path/);
});

test('photoLink uses metadata, currentSrc, and Unsplash fallbacks', () => {
    const link = photoLink(makeImage(firstSrc + '?w=320'), 'caption');
    assert.equal(link.tagName, 'A');
    assert.equal(link.className, 'caption');
    assert.equal(link.href, 'https://unsplash.com/photos/yCnqsWdTfIU');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(link.getAttribute('aria-label'), 'Bangkok, Thailand on Unsplash');
    assert.deepEqual(link.children, ['Bangkok, Thailand']);

    const noLocation = photoLink(makeImage(secondSrc + '?w=320'), 'caption');
    assert.deepEqual(noLocation.children, ['Unsplash']);
    assert.equal(noLocation.getAttribute('aria-label'), 'View photo on Unsplash');

    const current = makeImage('https://images.unsplash.com/photo-unknown?w=320', {
        currentSrc: firstSrc + '?w=100',
    });
    assert.equal(photoLink(current, 'caption').href, 'https://unsplash.com/photos/yCnqsWdTfIU');
    assert.equal(photoLink(makeImage('https://images.unsplash.com/photo-unknown?w=320'), 'caption'), '');
});

test('openPhoto builds the dialog, metadata, controls, and high-resolution source', () => {
    innerWidth = 600;
    innerHeight = 400;
    devicePixelRatio = 2;
    const img = makeImage(firstSrc + '?w=320', {
        currentSrc: firstSrc + '?current=1',
        alt: 'Temple',
    });
    openPhoto(img);

    assert.equal(viewing(), true);
    assert.equal(viewer.open, true);
    assert.equal(viewer.showModalCalls, 1);
    assert.equal(images.length, 2);
    const [big, highRes] = images;
    assert.equal(big.decoding, 'async');
    assert.equal(big.src, firstSrc + '?current=1');
    assert.equal(big.alt, 'Temple');
    assert.equal(highRes.decoding, 'async');
    const original = firstSrc + '?w=1200&h=1200&fit=max&auto=format&q=75';
    assert.equal(highRes.src, original);

    assert.equal(viewer.children[0], big);
    const meta = viewer.children[1];
    assert.equal(meta.className, 'viewer-meta');
    assert.equal(meta.tabIndex, -1);
    assert.equal(meta.autofocus, true);
    assert.equal(meta.children[0].href, 'https://unsplash.com/photos/yCnqsWdTfIU');
    assert.equal(meta.children[1].className, 'viewer-device');

    const controls = viewer.children[2];
    assert.equal(controls.className, 'viewer-controls');
    assert.deepEqual(controls.children.map(button => button.getAttribute('aria-label')), ['previous', 'next', 'close']);
    assert.deepEqual(controls.children.map(button => button.children[0]), ['‹', '›', '×']);
    const settings = viewer.children[3];
    assert.equal(settings.className, 'settings');
    assert.equal(settings.children[0], '18.0mm · f/11.0 · 1/800s · ISO 400');

    highRes.onload();
    assert.equal(big.src, original);
});

test('keyboard stepping wraps through a connected grid and animates direction', () => {
    innerWidth = 500;
    innerHeight = 500;
    devicePixelRatio = 1;
    const first = makeImage(firstSrc);
    const second = makeImage(secondSrc);
    makeGrid([first, second]);
    openPhoto(first);

    viewer.emit('keydown', { key: 'ArrowLeft' });
    assert.equal(images.length, 4);
    const backward = images[2];
    assert.equal(viewer.children[0], backward);
    assert.equal(backward.animations[0].frames[0].transform, 'translateX(-20px)');
    assert.equal(backward.animations[0].options.duration, 230);
    assert.equal(viewer.children[1].focused, true);

    viewer.emit('keydown', { key: 'ArrowRight' });
    assert.equal(images.length, 6);
    const forward = images[4];
    assert.equal(viewer.children[0], forward);
    assert.equal(forward.animations[0].frames[0].transform, 'translateX(20px)');
});

test('stepping does nothing when the photo grid is disconnected', () => {
    const img = makeImage();
    makeGrid([img], false);
    openPhoto(img);
    const imageCount = images.length;
    viewer.emit('keydown', { key: 'ArrowRight' });
    assert.equal(images.length, imageCount);
    assert.equal(viewer.children[0], images[0]);
});

test('openPhoto abandons an image that is no longer connected', () => {
    const img = makeImage(firstSrc, { isConnected: false });
    openPhoto(img);
    assert.equal(viewing(), false);
    assert.equal(viewer.open, false);
    assert.equal(viewer.children.length, 0);
    assert.equal(images.length, 1);
    assert.equal(viewer.showModalCalls, 0);
});

test('dialog controls and events close correctly without closing from interactive clicks', () => {
    const img = makeImage();
    openPhoto(img);
    const controls = viewer.children[2];
    controls.children[2].onclick();
    assert.equal(viewer.open, false);
    assert.equal(viewing(), false);

    openPhoto(img);
    viewer.emit('click', { target: { closest: () => true } });
    assert.equal(viewer.open, true);
    viewer.emit('click', { target: { closest: () => null } });
    assert.equal(viewer.open, false);

    openPhoto(img);
    let prevented = false;
    viewer.emit('cancel', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(viewer.open, false);
});

test('clicking the enlarged image dismisses the viewer', () => {
    openPhoto(makeImage());
    const enlarged = viewer.children[0];
    assert.equal(viewer.open, true);
    viewer.emit('click', { target: enlarged });
    assert.equal(viewer.open, false);
    assert.equal(viewing(), false);
});

test('view transitions wrap opening and closing and clean up the transition name', async () => {
    const img = makeImage();
    let calls = 0;
    document.startViewTransition = callback => {
        calls += 1;
        callback();
        return { finished: Promise.resolve() };
    };

    openPhoto(img);
    assert.equal(calls, 1);
    assert.equal(img.style.viewTransitionName, '');
    assert.equal(viewer.open, true);

    viewer.emit('click', { target: { closest: () => null } });
    assert.equal(calls, 2);
    assert.equal(viewer.open, false);
    assert.equal(img.style.viewTransitionName, 'photo');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(img.style.viewTransitionName, '');
    assert.equal(viewing(), false);
});

test('reduced motion bypasses transitions and directional animation', () => {
    media.matches = true;
    let transitions = 0;
    document.startViewTransition = () => { transitions += 1; };
    const img = makeImage();
    openPhoto(img, 1);
    assert.equal(transitions, 0);
    assert.equal(images[0].animations.length, 0);
    assert.equal(viewer.open, true);

    viewer.emit('click', { target: { closest: () => null } });
    assert.equal(transitions, 0);
    assert.equal(viewer.open, false);
});
