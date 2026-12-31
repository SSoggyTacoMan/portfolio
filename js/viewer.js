import { calm, el } from './shared.js';
import { photoPages, settings } from './photos.js';

const viewer = document.getElementById('viewer');
let photo;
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

const full = img => img.src.split('?')[0] + '?w=1800&h=1800&fit=max&auto=format&q=75';

// the clicked photo grows into the big one, and shrinks back when you close it
function morph(from, change) {
    if (!document.startViewTransition || calm.matches) return change();
    if (from) from.style.viewTransitionName = 'photo';
    document.startViewTransition(() => {
        if (from) from.style.viewTransitionName = '';
        change();
    });
}

export async function openPhoto(img) {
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
        const info = settings[pageFor(img)?.[0]];
        const controls = el('div', 'viewer-controls');
        for (const [label, by] of [['previous', -1], ['next', 1], ['close', 0]]) {
            const button = el('button', '', by === 0 ? '×' : by > 0 ? '›' : '‹');
            button.setAttribute('aria-label', label);
            button.onclick = () => by ? step(by) : closePhoto();
            controls.append(button);
        }
        viewer.replaceChildren(big, meta, controls);
        if (info) viewer.append(el('small', 'settings', info));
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

viewer.addEventListener('click', e => {
    if (!e.target.closest('a,button')) closePhoto();
});
viewer.addEventListener('cancel', e => {
    e.preventDefault();
    closePhoto();
});
viewer.addEventListener('keydown', e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) step(by);
});

function step(by) {
    if (!photo) return;
    const photos = [...photo.closest('.photo-grid, .album').querySelectorAll('img')];
    openPhoto(photos[(photos.indexOf(photo) + by + photos.length) % photos.length]);
}
