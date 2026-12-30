import { calm } from './shared.js';
import { landscapes, portraits } from './photos.js';

const viewer = document.getElementById('viewer');
const grid = document.querySelector('.photo-grid');
const photos = grid.getElementsByTagName('img');
let photo;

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
const paused = () => document.hidden || calm.matches || photo || viewer.open || grid.querySelector(':focus-visible');
const available = slot => visibleSlots.has(slot) && !slot.matches(':hover, :active');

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
    queue.push([oldId, previous.alt.replace(/, photo by Maaren Aurich$/, '')]);
    slot.style.backgroundImage = 'url("' + previous.src + '")';
    slot.replaceChildren(next);
    next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 850, easing: 'ease-in-out' })
        .finished.finally(() => slot.style.backgroundImage = '');
}

let rotating = false;
async function shufflePhotos() {
    if (rotating || paused()) return;
    const slots = shuffled([...visibleSlots].filter(available));
    rotating = true;
    try {
        await Promise.all(slots.slice(0, 2).map(rotatePhoto));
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
        viewer.replaceChildren(big);
        if (!viewer.open) viewer.showModal();
    });
}

function closePhoto() {
    const img = photo;
    photo = null;
    if (!document.startViewTransition || calm.matches) return viewer.close();
    document.startViewTransition(() => {
        viewer.close();
        img.style.viewTransitionName = 'photo';
    }).finished.finally(() => img.style.viewTransitionName = '');
}

for (const img of photos) {
    const slot = img.parentElement;
    slotObserver.observe(slot);
    slot.addEventListener('click', () => openPhoto(slot.firstElementChild));
    slot.addEventListener('pointerenter', () => new Image().src = full(slot.firstElementChild));
}
viewer.addEventListener('click', closePhoto);
viewer.addEventListener('cancel', e => {
    e.preventDefault();
    closePhoto();
});
viewer.addEventListener('keydown', e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by && photo) openPhoto(photos[([...photos].indexOf(photo) + by + photos.length) % photos.length]);
});
