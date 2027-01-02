import { calm, el } from './shared.js';
import { photoPages, settings } from './photos.js?v=4';

const viewer = document.getElementById('viewer');
let photo;
const loaded = new Set();
export const viewing = () => !!photo || viewer.open;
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

export function deviceBadge(device, className) {
    if (!device) return null;
    const badge = el('span', className, deviceIcon(device), device);
    badge.setAttribute('aria-label', 'Shot on ' + device);
    return badge;
}

export function photoLink(img, className) {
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
function full(img) {
    const size = Math.min(1800, Math.ceil(Math.max(innerWidth, innerHeight) * devicePixelRatio));
    return img.src.split('?')[0] + '?w=' + size + '&h=' + size + '&fit=max&auto=format&q=75';
}

// the clicked photo grows into the big one, and shrinks back when you close it
function morph(from, change) {
    if (!from || !document.startViewTransition || calm.matches) return change();
    from.style.viewTransitionName = 'photo';
    document.startViewTransition(() => {
        from.style.viewTransitionName = '';
        change();
    });
}

export function openPhoto(img, direction = 0) {
    photo = img;
    const big = new Image();
    const original = full(img);
    big.decoding = 'async';
    big.src = loaded.has(original) ? original : img.currentSrc || img.src;
    big.alt = img.alt;
    morph(viewer.open ? null : img, () => {
        if (photo !== img) return;
        if (!img.isConnected) {
            photo = null;
            return;
        }
        const meta = el('div', 'viewer-meta', photoLink(img, 'viewer-caption'));
        meta.tabIndex = -1;
        meta.autofocus = true;
        const badge = deviceBadge(pageFor(img)?.[2], 'viewer-device');
        if (badge) meta.append(badge);
        const info = settings[pageFor(img)?.[0]];
        const controls = el('div', 'viewer-controls');
        const focused = document.activeElement;
        let focusTarget = meta;
        for (const [label, by, symbol] of [['previous', -1, '‹'], ['next', 1, '›'], ['close', 0, '×']]) {
            const button = el('button', '', symbol);
            button.setAttribute('aria-label', label);
            if (focused?.parentElement?.className === 'viewer-controls' && focused.getAttribute('aria-label') === label) {
                focusTarget = button;
            }
            button.onclick = () => by ? step(by) : closePhoto();
            controls.append(button);
        }
        viewer.replaceChildren(big, meta, controls);
        if (info) viewer.append(el('small', 'settings', info));
        if (!viewer.open) viewer.showModal();
        else focusTarget.focus({ preventScroll: true });
        // Keep the dialog still when stepping between photos.
        if (direction && !calm.matches) {
            big.animate([
                { opacity: .55, transform: `translateX(${direction * 20}px)` },
                { opacity: 1, transform: 'none' }
            ], { duration: 230, easing: 'ease-out' });
        }
        const highRes = new Image();
        highRes.decoding = 'async';
        highRes.onload = () => {
            loaded.add(original);
            if (photo !== img) return;
            if (big.isConnected) big.src = original;
            preload(neighbour(direction || 1));
        };
        highRes.src = original;
    });
}
function closePhoto() {
    const img = photo;
    photo = null;
    if (!img || !document.startViewTransition || calm.matches) return viewer.close();
    const done = () => { img.style.viewTransitionName = ''; };
    document.startViewTransition(() => {
        viewer.close();
        img.style.viewTransitionName = 'photo';
    }).finished.then(done, done);
}

viewer.addEventListener('click', e => {
    if (swiped) {
        swiped = false;
        return;
    }
    if (e.target.closest?.('a, .viewer-controls')) return;
    closePhoto();
});
viewer.addEventListener('cancel', e => {
    e.preventDefault();
    closePhoto();
});
viewer.addEventListener('keydown', e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) step(by);
});

// Swipe sideways to step, or down to close. The photo follows the finger.
let drag, swiped = false;
function endDrag() {
    const ended = drag;
    drag = null;
    if (!ended?.axis) return null;
    const { image } = ended, from = image.style.translate;
    image.style.translate = '';
    if (from && !calm.matches) {
        ended.settle = () => image.animate([{ translate: from }, { translate: '0px 0px' }], { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
    return ended;
}
viewer.addEventListener('pointerdown', e => {
    swiped = false;
    // A second finger means pinch to zoom.
    if (drag) return endDrag()?.settle?.();
    if (e.pointerType !== 'touch' || !e.isPrimary || viewer.classList.contains('zoomed')) return;
    if (e.target.closest?.('a, .viewer-controls')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, image: viewer.querySelector('img') };
});
viewer.addEventListener('pointermove', e => {
    if (!drag?.image || e.pointerId !== drag.id) return;
    drag.dx = e.clientX - drag.x;
    drag.dy = e.clientY - drag.y;
    if (!drag.axis) {
        if (Math.hypot(drag.dx, drag.dy) < 8) return;
        drag.axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? 'x' : 'y';
    }
    if (calm.matches) return;
    drag.image.style.translate = drag.axis === 'x' ? drag.dx + 'px 0px' : '0px ' + Math.max(0, drag.dy) + 'px';
});
viewer.addEventListener('pointerup', e => {
    if (e.pointerId !== drag?.id) return;
    const ended = endDrag();
    if (!ended) return;
    swiped = true;
    if (ended.axis === 'x' && Math.abs(ended.dx) > 56) step(ended.dx < 0 ? 1 : -1);
    else if (ended.axis === 'y' && ended.dy > 90) closePhoto();
    else ended.settle?.();
});
viewer.addEventListener('pointercancel', () => { endDrag()?.settle?.(); });
// Leave one-finger panning to the browser while the page is pinched in.
globalThis.visualViewport?.addEventListener('resize', () => {
    viewer.classList.toggle('zoomed', visualViewport.scale > 1.01);
});

function neighbour(by) {
    const grid = photo?.closest('.photo-grid, .album');
    if (!grid?.isConnected) return;
    const photos = [...grid.querySelectorAll('img')];
    return photos[(photos.indexOf(photo) + by + photos.length) % photos.length];
}

function preload(img) {
    if (!img || img === photo || navigator.connection?.saveData) return;
    const src = full(img);
    if (loaded.has(src)) return;
    const next = new Image();
    next.fetchPriority = 'low';
    next.onload = () => loaded.add(src);
    next.src = src;
}

function step(by) {
    const next = neighbour(by);
    if (next) openPhoto(next, by);
}
