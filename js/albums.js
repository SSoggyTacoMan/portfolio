// AI CODE START
import { calm, el } from './shared.js';
import { landscapes, portraits, extraPhotos, photoPages } from './photos.js?v=4';
import { openPhoto } from './viewer.js?v=10';

const album = document.querySelector('.album');
const filters = document.querySelector('.filters');
const map = document.querySelector('.places');
const names = new Map([...landscapes, ...portraits]);
const places = { Netherlands: [119, 63], Austria: [180, 96], Thailand: [789, 323] };
const first = [...album.querySelectorAll('img')].map(img => img.src.split('photo-')[1].split('?')[0]);
const entries = [...new Set([...first, ...Object.keys(photoPages).reverse()])].map(id => [id, photoPages[id]]);
const country = entry => (entry[1] || '').split(', ').at(-1);
const picker = el('select', 'album-picker');
picker.setAttribute('aria-label', 'Photo album');
const tiles = new Map();

// Only animate tiles near the viewport. Keep the rest out of the animation queue.
const reveal = new IntersectionObserver(entries => {
    let order = 0;
    for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        reveal.unobserve(target);
        if (calm.matches) continue;
        target.animate([
            { opacity: .35, transform: 'translateY(12px) scale(.98)' },
            { opacity: 1, transform: 'none' }
        ], { duration: 330, delay: Math.min(order++, 5) * 32, easing: 'cubic-bezier(.22,.8,.2,1)', fill: 'backwards' });
    }
}, { rootMargin: '64px 0px' });

function show(which) {
    reveal.disconnect();
    picker.value = which;
    for (const pin of map.children) pin.setAttribute('aria-pressed', pin.textContent === which);
    const list = entries.filter(([, entry]) => which === 'all' || country(entry) === which);
    album.replaceChildren(...list.map(([id, entry]) => {
        if (tiles.has(id)) return tiles.get(id);
        const image = new Image();
        image.loading = 'lazy';
        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.alt = names.get('photo-' + id) || extraPhotos[id] || entry[1] || 'Photo by Maaren Aurich';
        const src = w => 'https://images.unsplash.com/photo-' + id + '?w=' + w + '&h=' + w * 13 / 16 + '&fit=crop&auto=format&q=72';
        image.sizes = '(max-width: 640px) 45vw, (max-width: 960px) 32vw, 300px';
        image.srcset = [320, 480, 640].map(w => src(w) + ' ' + w + 'w').join(', ');
        image.src = src(320);
        const tile = el('button', '', image);
        if (entry[1]) {
            const caption = el('span', 'tile-caption', entry[1]);
            caption.setAttribute('aria-hidden', true);
            tile.append(caption);
        }
        tile.onclick = () => openPhoto(image);
        tiles.set(id, tile);
        return tile;
    }));
    if (!calm.matches) {
        for (const tile of album.children) reveal.observe(tile);
    }
}

for (const place of ['all', ...Object.keys(places)]) {
    picker.add(new Option(place === 'all' ? 'all photos' : place, place));
    if (place === 'all') continue;
    const [x, y] = places[place];
    const pin = el('button', '', place);
    pin.style.left = x / 920 * 100 + '%';
    pin.style.top = y / 380 * 100 + '%';
    pin.onclick = () => show(place);
    map.append(pin);
}
const toggle = el('button', 'map-toggle', 'map');
toggle.setAttribute('aria-expanded', 'false');
toggle.onclick = () => {
    map.hidden = !map.hidden;
    toggle.setAttribute('aria-expanded', !map.hidden);
};
picker.onchange = () => show(picker.value);
filters.append(picker, toggle);
show('all');
// AI CODE END
