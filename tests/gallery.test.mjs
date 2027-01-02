// AI CODE START
import assert from 'node:assert/strict';
import test from 'node:test';
import { El, installPhotoDom } from './dom.mjs';

const { root, mediaQueries, observers } = installPhotoDom();
let calm; // filled in after the module import, once shared.js has called matchMedia
let phone;

const globalListeners = new Map();
globalThis.addEventListener = (type, fn) => {
    if (!globalListeners.has(type)) globalListeners.set(type, new Set());
    globalListeners.get(type).add(fn);
};
const fireGlobal = (type, event = {}) => { for (const fn of globalListeners.get(type) ?? []) fn(event); };


const intervals = new Map();
const timeouts = new Map();
let timerId = 0;
globalThis.setInterval = fn => { const id = ++timerId; intervals.set(id, fn); return id; };
globalThis.clearInterval = id => { intervals.delete(id); };
globalThis.setTimeout = (fn, ms) => { const id = ++timerId; timeouts.set(id, { fn, ms }); return id; };
globalThis.clearTimeout = id => { timeouts.delete(id); };
const tickIntervals = () => { for (const fn of [...intervals.values()]) fn(); };
const runTimeouts = () => { const list = [...timeouts.values()]; timeouts.clear(); for (const t of list) t.fn(); };

let randomQueue = [];
let randomDefault = 0; // Math.random() === 0 makes every shuffle a rotation by one
Math.random = () => (randomQueue.length ? randomQueue.shift() : randomDefault);

globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;
globalThis.devicePixelRatio = 2;

// --- the homepage DOM: hero banner, 14-tile photo grid, viewer dialog --------

const photos = await import('../js/photos.js?v=4');
const originalLandscapes = photos.landscapes.map(e => [...e]);
const originalPortraits = photos.portraits.map(e => [...e]);
const names = new Map([...photos.landscapes, ...photos.portraits]);

const hero = new El('div');
hero.classList.add('hero');
const picture = new El('picture');
const banner = new El('img');
const bannerSrc = 'https://images.unsplash.com/photo-1771264755517-d40d951373b4?w=1400&h=644&fit=crop&auto=format&q=50';
banner.src = bannerSrc;
banner.complete = true;
banner.naturalWidth = 1400;
picture.append(banner);
hero.append(picture);

const grid = new El('div');
grid.classList.add('photo-grid');
const tileIds = [
    '1793645966196-08a6fd1506b0', '1793645973271-cc39522008ec', '1785180233690-d50bd4035f21',
    '1793645967066-fd6ac7f94378', '1785175763455-4d9c4f4ce342', '1793646102611-e536cd58b90c',
    '1793645957769-cff89066fde6', '1771264755537-f46eaac93ad7', '1793645969696-c7d46c174cc7',
    '1793646065066-d3e874d33aed', '1773432682150-2a9ab6f4e35a', '1793645964650-8f004f013f5d',
    '1778855962493-1abef557e0b5', '1793645973620-f47a20765982',
];
const tileClasses = { 0: 'big', 1: 'tall', 5: 'tall', 7: 'tall' };
const tiles = tileIds.map((id, i) => {
    const tile = new El('button');
    if (tileClasses[i]) tile.className = tileClasses[i];
    const img = new El('img');
    img.src = `https://images.unsplash.com/photo-${id}?w=600&h=400&fit=crop&auto=format&q=70`;
    img.alt = (names.get('photo-' + id) ?? photos.extraPhotos[id] ?? 'Photo') + ', by Maaren Aurich';
    img.naturalWidth = 600;
    img.complete = true;
    tile.append(img);
    tile.initialImg = img;
    grid.append(tile);
    return tile;
});

const viewer = new El('dialog');
viewer.id = 'viewer';
viewer.open = false;
viewer.showModal = function () { this.open = true; };
viewer.close = function () { this.open = false; };

root.append(hero, grid, viewer);

await import('../js/gallery.js');
calm = mediaQueries.get('(prefers-reduced-motion: reduce)');
phone = mediaQueries.get('(max-width: 640px)');
randomDefault = 0.5;
const slotObserver = observers[0];
const flush = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

// --- tests -------------------------------------------------------------------

test('photo queues are shuffled in place at import', () => {
    const rotated = original => original.map((_, i) => original[(i + 1) % original.length]);
    assert.deepEqual(photos.landscapes, rotated(originalLandscapes));
    assert.deepEqual(photos.portraits, rotated(originalPortraits));
});

test('tiles are reshuffled within their shape groups', () => {
    const tall = [1, 5, 7];
    assert.equal(tiles[1].firstElementChild, tiles[5].initialImg);
    assert.equal(tiles[5].firstElementChild, tiles[7].initialImg);
    assert.equal(tiles[7].firstElementChild, tiles[1].initialImg);
    const wide = [0, 2, 3, 4, 6, 8, 9, 10, 11, 12, 13];
    wide.forEach((tileIndex, position) => {
        assert.equal(tiles[tileIndex].firstElementChild, tiles[wide[(position + 1) % wide.length]].initialImg);
    });
});

test('each grid tile gets an aria-hidden caption from its photo page', () => {
    for (const tile of tiles) {
        const id = tile.firstElementChild.src.split('?')[0].split('/').pop().replace(/^photo-/, '');
        const caption = tile.lastElementChild;
        assert.ok(caption.classList.contains('tile-caption'));
        assert.equal(caption.getAttribute('aria-hidden'), 'true');
        assert.equal(caption.textContent, photos.photoPages[id]?.[1] || '');
    }
});

test('the banner is linked to its Unsplash page with a device badge', () => {
    const meta = document.querySelector('.banner-meta');
    assert.ok(meta, 'banner meta was inserted');
    assert.equal(root.children[root.children.indexOf(hero) + 1], meta, 'meta sits right after the hero');
    const link = meta.querySelector('a');
    assert.equal(link.href, 'https://unsplash.com/photos/FYRvRnmj1XY');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(link.textContent, 'Unsplash');
    assert.equal(link.getAttribute('aria-label'), 'View photo on Unsplash');
    const badge = meta.querySelector('.banner-device');
    assert.equal(badge.getAttribute('aria-label'), 'Shot on Pixel 9');
    assert.equal(badge.textContent, 'Pixel 9');
});

test('repeated banner load events do not duplicate the caption', () => {
    banner.fire('load');
    banner.fire('load');
    assert.equal(document.querySelectorAll('.banner-meta').length, 1);
});

test('a banner without a known photo page gets no caption', async () => {
    document.querySelector('.banner-meta')?.remove();
    banner.src = 'https://images.unsplash.com/photo-not-a-real-id?w=1400';
    await import('../js/gallery.js?case=unknown-banner');
    assert.equal(document.querySelector('.banner-meta'), null);
    banner.src = bannerSrc;
});

test('reduced motion keeps the tile order and features the first tile', async () => {
    calm.matches = true;
    const before = tiles.map(t => t.firstElementChild);
    await import('../js/gallery.js?case=calm');
    for (let i = 0; i < tiles.length; i++) assert.equal(tiles[i].firstElementChild, before[i]);
    assert.deepEqual(tiles.filter(t => t.classList.contains('big')), [tiles[0]]);
    calm.matches = false;
});

test('the featured tile follows the viewport breakpoint', () => {
    randomQueue.push(0);
    phone.matches = true;
    phone.fire('change');
    assert.ok(tiles[0].classList.contains('big')); // phone choices [0,3,9,11,13][0]
    randomQueue.push(0.5);
    phone.fire('change');
    assert.ok(tiles[9].classList.contains('big')); // floor(0.5 * 5) = 2 -> tiles[9]
    randomQueue.push(0.5);
    phone.matches = false;
    phone.fire('change');
    assert.ok(tiles[10].classList.contains('big')); // desktop [0,2,10,11], floor(0.5 * 4) = 2
    assert.equal(tiles.filter(t => t.classList.contains('big')).length, 1);
});

test('scrolling toggles the scrolling class only while tiles are visible', () => {
    slotObserver.trigger(tiles.map(t => ({ target: t, isIntersecting: true })));
    assert.equal(intervals.size, 1, 'rotation interval started');
    fireGlobal('scroll');
    assert.ok(grid.classList.contains('scrolling'));
    runTimeouts();
    assert.equal(grid.classList.contains('scrolling'), false, 'class removed after the scroll settles');
    slotObserver.trigger(tiles.map(t => ({ target: t, isIntersecting: false })));
    assert.equal(intervals.size, 0, 'rotation interval stopped when nothing is visible');
    fireGlobal('scroll');
    assert.equal(grid.classList.contains('scrolling'), false);
});

test('a rotation moves the feature, swaps three tiles and recycles the old photos', async () => {
    randomQueue.push(0);
    phone.matches = false;
    phone.fire('change'); // feature back on tiles[0]
    slotObserver.trigger(tiles.map(t => ({ target: t, isIntersecting: true })));
    assert.equal(intervals.size, 1);
    const before = new Map(tiles.map(t => [t, t.firstElementChild]));
    const idOf = img => img.src.split('?')[0].split('/').pop();
    const photoIds = () => [
        ...tiles.map(tile => idOf(tile.firstElementChild)),
        ...photos.landscapes.map(([id]) => id),
        ...photos.portraits.map(([id]) => id),
    ].sort();
    const beforeIds = photoIds();
    const landscapeSize = photos.landscapes.length;
    const portraitSize = photos.portraits.length;
    tickIntervals();
    await flush();
    assert.deepEqual(photoIds(), beforeIds, 'rotation moves photos without losing or duplicating them');
    // the feature moved to another eligible tile and the moved tiles were animated
    const big = tiles.filter(t => t.classList.contains('big'));
    assert.deepEqual(big, [tiles[10]]);
    assert.match(tiles[0].animations.at(-1).frames[0].transform, /translate\(-100px, -100px\)/);
    assert.ok(tiles[10].animations.length > 0);
    // exactly three slots were rotated
    const changed = tiles.filter(t => t.firstElementChild instanceof Image);
    assert.equal(changed.length, 3);
    for (const slot of changed) {
        const next = slot.firstElementChild;
        const previous = before.get(slot);
        assert.notEqual(idOf(next), idOf(previous), 'a queued photo is displayed');
        const queue = slot.matches('.tall') ? photos.portraits : photos.landscapes;
        assert.equal(queue.length, slot.matches('.tall') ? portraitSize : landscapeSize);
        const oldFile = previous.src.split('?')[0].split('/').pop();
        const recycled = queue.find(e => e[0] === oldFile);
        assert.ok(recycled, 'old photo returned to the queue');
        assert.equal(recycled[1], previous.alt.replace(/, by Maaren Aurich$/, ''));
        assert.ok(next.src.startsWith('https://images.unsplash.com/photo-'));
        assert.ok(next.src.includes(slot.matches('.tall') ? 'w=600&h=820' : 'w=600&h=400'));
        assert.ok(next.alt.endsWith(', by Maaren Aurich'));
        const newId = next.src.split('?')[0].split('/').pop().replace(/^photo-/, '');
        assert.equal(slot.lastElementChild.textContent, photos.photoPages[newId]?.[1] || '');
        assert.equal(slot.style.backgroundImage, `url("${previous.src}")`);
        next.animations.at(-1).onfinish();
        assert.equal(slot.style.backgroundImage, '', 'background cleared when the fade finishes');
    }
});

test('a failed decode puts the photo back in the queue without swapping', async () => {
    slotObserver.trigger(tiles.map((t, i) => ({ target: t, isIntersecting: i === 3 })));
    const slot = tiles[3];
    const previous = slot.firstElementChild;
    const head = photos.landscapes[0][0];
    const size = photos.landscapes.length;
    Image.failDecode = true;
    tickIntervals();
    await flush();
    Image.failDecode = false;
    assert.equal(slot.firstElementChild, previous, 'tile kept its image');
    assert.equal(photos.landscapes.length, size);
    assert.equal(photos.landscapes.at(-1)[0], head, 'failed photo requeued at the end');
});

test('a rotation that becomes paused unshifts the photo back and leaves the tile alone', async () => {
    slotObserver.trigger(tiles.map((t, i) => ({ target: t, isIntersecting: i === 4 })));
    const slot = tiles[4];
    const previous = slot.firstElementChild;
    const head = photos.landscapes[0][0];
    const size = photos.landscapes.length;
    tickIntervals(); // rotatePhoto is now suspended on decode()
    document.hidden = true;
    await flush();
    document.hidden = false;
    assert.equal(slot.firstElementChild, previous);
    assert.equal(photos.landscapes.length, size);
    assert.equal(photos.landscapes[0][0], head, 'photo returned to the front of the queue');
});

test('a focused tile inside the grid pauses rotation', async () => {
    slotObserver.trigger(tiles.map((t, i) => ({ target: t, isIntersecting: i === 6 })));
    const slot = tiles[6];
    const previous = slot.firstElementChild;
    const head = photos.landscapes[0][0];
    tiles[5].states.add('focus-visible');
    tickIntervals();
    await flush();
    tiles[5].states.delete('focus-visible');
    assert.equal(slot.firstElementChild, previous);
    assert.equal(photos.landscapes[0][0], head);
});

test('clicking a tile opens the photo in the viewer and pauses rotation', async () => {
    slotObserver.trigger(tiles.map((t, i) => ({ target: t, isIntersecting: i === 8 })));
    const slot = tiles[8];
    const img = slot.firstElementChild;
    const head = photos.landscapes[0][0];
    slot.fire('click');
    assert.equal(viewer.open, true);
    assert.ok(viewer.children.length >= 3); // big image, meta, controls (+ settings when known)
    const [big, meta, controls] = viewer.children;
    assert.equal(big.src, img.currentSrc || img.src);
    assert.ok(meta.querySelector('a').href.startsWith('https://unsplash.com/photos/'));
    assert.deepEqual(controls.children.map(b => b.getAttribute('aria-label')), ['previous', 'next', 'close']);
    tickIntervals();
    await flush();
    assert.equal(photos.landscapes[0][0], head, 'rotation paused while the viewer is open');
    controls.children[2].fire('click'); // close button
    assert.equal(viewer.open, false);
});
// AI CODE END
