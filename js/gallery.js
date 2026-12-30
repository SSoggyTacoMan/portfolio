import { calm, el } from './shared.js';
import { landscapes, portraits, photoPages } from './photos.js';

const viewer = document.getElementById('viewer');
const grid = document.querySelector('.photo-grid');
const photos = grid.getElementsByTagName('img');
let photo;

function pageFor(img) {
    const src = img.currentSrc || img.src;
    return photoPages[src.split('?')[0].split('/').pop().replace(/^photo-/, '')];
}

function deviceIcon(device) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    const phone = /Pixel|Galaxy/i.test(device);
    svg.innerHTML = phone
        ? '<rect x="4.5" y="1.5" width="7" height="13" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.35"/><circle cx="8" cy="12.2" r=".6" fill="currentColor"/>'
        : '<path d="M2 5.2h2.2l1.1-1.7h5.4l1.1 1.7H14a1.2 1.2 0 0 1 1.2 1.2v5.4A1.2 1.2 0 0 1 14 13H2a1.2 1.2 0 0 1-1.2-1.2V6.4A1.2 1.2 0 0 1 2 5.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="8" cy="9" r="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/>';
    return svg;
}

function deviceBadge(device, className) {
    if (!device) return null;
    const badge = el('span', className, deviceIcon(device), device);
    badge.setAttribute('aria-label', 'Shot on ' + device);
    return badge;
}

function photoLink(img, className) {
    const entry = pageFor(img);
    if (!entry) return '';
    const [id, location] = entry;
    const link = el('a', className, location || 'Unsplash');
    link.href = 'https://unsplash.com/photos/' + id;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', location ? location + ' on Unsplash' : 'View photo on Unsplash');
    return link;
}

const banner = document.querySelector('.hero img');
function linkBanner() {
    const entry = pageFor(banner);
    if (!entry) return;
    const existing = document.querySelector('.banner-meta');
    // Crossing 640px reloads the banner image; keep the link without replaying its entrance.
    if (existing?.querySelector('a')?.href === 'https://unsplash.com/photos/' + entry[0]) return;
    const meta = el('div', 'banner-meta', photoLink(banner, 'banner-caption'));
    const badge = deviceBadge(entry[2], 'banner-device');
    if (badge) meta.append(badge);
    existing?.remove();
    banner.closest('.hero').after(meta);
}
banner.addEventListener('load', linkBanner);
if (banner.complete && banner.naturalWidth) linkBanner();

const descriptionOf = img => img.alt.replace(/, photo by Maaren Aurich$/, '');
const full = img => img.src.split('?')[0] + '?w=1800&h=1800&fit=max&auto=format&q=75';

// Keep separate queues so portraits never get cropped into wide slots.
function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
}

shuffle(landscapes);
shuffle(portraits);

const visibleSlots = new Set();
// A stationary pointer can pass over several tiles during a single scroll.
let scrollTimer;
addEventListener('scroll', () => {
    if (!visibleSlots.size) return;
    if (!scrollTimer) grid.classList.add('scrolling');
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        grid.classList.remove('scrolling');
        scrollTimer = null;
    }, 200);
}, { passive: true });

const paused = () => scrollTimer || document.hidden || calm.matches || photo || viewer.open || grid.querySelector(':focus-visible');
const available = slot => visibleSlots.has(slot) && !slot.matches(':hover, :active');

// With portraits at 1, 5 and 7, these landscape slots can expand to 2x2
// without leaving holes or changing the order for Tab and the arrow keys.
const phone = matchMedia('(max-width: 640px)');
const tiles = [...grid.children];
const features = () => (phone.matches ? [0, 3, 9, 11, 13] : [0, 2, 10, 11]).map(i => tiles[i]);

// Start with a different arrangement without fetching any extra photos.
if (!calm.matches) {
    for (const selector of ['.tall', ':not(.tall)']) {
        const group = tiles.filter(tile => tile.matches(selector));
        const images = group.map(tile => tile.firstElementChild);
        shuffle(images);
        group.forEach((tile, i) => tile.replaceChildren(images[i]));
    }
}

function feature(next) {
    grid.querySelector('.big').classList.remove('big');
    next.classList.add('big');
}

function initialLayout() {
    const choices = features();
    feature(calm.matches ? tiles[0] : choices[Math.floor(Math.random() * choices.length)]);
}

initialLayout();
phone.addEventListener('change', initialLayout);

function moveFeature() {
    if (grid.matches(':active') || grid.querySelector('button:hover')) return;
    const choices = features().filter(tile => visibleSlots.has(tile) && !tile.matches('.big') && tile.firstElementChild.naturalWidth);
    if (!choices.length) return;

    // Measure both layouts once, then let the browser animate just the transforms.
    const bounds = () => tiles.map(tile => tile.getBoundingClientRect());
    const before = bounds();
    feature(choices[Math.floor(Math.random() * choices.length)]);
    const after = bounds();
    tiles.forEach((tile, i) => {
        const from = before[i], to = after[i];
        const x = from.left - to.left, y = from.top - to.top;
        if (!x && !y && from.width === to.width) return;
        const transform = `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
        tile.animate([
            { transformOrigin: 'top left', transform },
            { transformOrigin: 'top left', transform: 'none' }
        ], { duration: 750, easing: 'cubic-bezier(0.35, 0, 0.1, 1)' });
    });
}

async function rotatePhoto(slot) {
    const queue = slot.matches('.tall') ? portraits : landscapes;
    const [id, description] = queue.shift();
    const previous = slot.firstElementChild;
    const size = slot.matches('.big') ? '1000&h=680' : slot.matches('.tall') ? '600&h=820' : '600&h=400';
    const next = new Image();
    next.alt = description + ', photo by Maaren Aurich';
    next.src = `https://images.unsplash.com/${id}?w=${size}&fit=crop&auto=format&q=70`;
    try {
        await next.decode();
    } catch {
        queue.push([id, description]);
        return;
    }
    if (paused() || !available(slot)) {
        queue.unshift([id, description]);
        return;
    }

    // Only return a photo to the queue once it has left the grid.
    const oldId = previous.src.split('?')[0].split('/').pop();
    queue.push([oldId, descriptionOf(previous)]);
    slot.style.backgroundImage = 'url("' + previous.src + '")';
    previous.replaceWith(next);
    slot.lastElementChild.textContent = pageFor(next)?.[1] || '';
    next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 850, easing: 'ease-in-out' })
        .finished.finally(() => slot.style.backgroundImage = '');
}

let rotating = false;
let changeLayout = true;
let lastSlots = [];
async function shufflePhotos() {
    if (rotating || paused()) return;
    if (changeLayout) moveFeature();
    const slots = [...visibleSlots].filter(available);
    shuffle(slots);
    // Let the new feature settle, and give other tiles a turn before repeating.
    const priority = slot => (changeLayout && slot.matches('.big') ? 2 : 0) + Number(lastSlots.includes(slot));
    slots.sort((a, b) => priority(a) - priority(b));
    lastSlots = slots.slice(0, 2);
    changeLayout = !changeLayout;
    rotating = true;
    try {
        await Promise.all(lastSlots.map(rotatePhoto));
    } finally {
        rotating = false;
    }
}

let shuffleTimer;
const slotObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
        if (isIntersecting) visibleSlots.add(target);
        else visibleSlots.delete(target);
    }
    if (visibleSlots.size && !shuffleTimer) shuffleTimer = setInterval(shufflePhotos, 8000);
    if (!visibleSlots.size) {
        clearInterval(shuffleTimer);
        shuffleTimer = null;
    }
});

// the clicked photo grows into the big one, and shrinks back when you close it
function morph(from, change) {
    if (!document.startViewTransition || calm.matches) return change();
    if (from) from.style.viewTransitionName = 'photo';
    document.startViewTransition(() => {
        if (from) from.style.viewTransitionName = '';
        change();
    });
}

async function openPhoto(img) {
    photo = img;
    const big = new Image();
    big.src = full(img);
    await big.decode().catch(() => big.src = img.src);
    if (photo !== img) return;
    big.alt = img.alt;
    morph(viewer.open ? null : img, () => {
        const meta = el('div', 'viewer-meta', photoLink(img, 'viewer-caption'));
        meta.tabIndex = -1;
        meta.autofocus = true;
        const badge = deviceBadge(pageFor(img)?.[2], 'viewer-device');
        if (badge) meta.append(badge);
        viewer.replaceChildren(big, meta);
        if (!viewer.open) viewer.showModal();
        else meta.focus({ preventScroll: true });
    });
}

function closePhoto() {
    const img = photo;
    photo = null;
    if (!img || !document.startViewTransition || calm.matches) return viewer.close();
    document.startViewTransition(() => {
        viewer.close();
        img.style.viewTransitionName = 'photo';
    }).finished.finally(() => img.style.viewTransitionName = '');
}

for (const img of photos) {
    const slot = img.parentElement;
    const caption = el('span', 'tile-caption', pageFor(img)?.[1] || '');
    caption.setAttribute('aria-hidden', 'true');
    slot.append(caption);
    slotObserver.observe(slot);
    slot.addEventListener('click', () => openPhoto(slot.firstElementChild));
    let preload;
    slot.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        preload = setTimeout(() => {
            if (!paused() && slot.matches(':hover')) new Image().src = full(slot.firstElementChild);
        }, 320);
    });
    slot.addEventListener('pointerleave', () => clearTimeout(preload));
}
viewer.addEventListener('click', e => {
    if (!e.target.closest('a')) closePhoto();
});
viewer.addEventListener('cancel', e => {
    e.preventDefault();
    closePhoto();
});
viewer.addEventListener('keydown', e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by && photo) openPhoto(photos[([...photos].indexOf(photo) + by + photos.length) % photos.length]);
});
