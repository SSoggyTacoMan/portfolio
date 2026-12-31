import { el } from './shared.js';
import { landscapes, portraits, extraPhotos, photoPages } from './photos.js?v=4';
import { openPhoto } from './viewer.js?v=4';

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

function show(which) {
    picker.value = which;
    for (const pin of map.children) pin.setAttribute('aria-pressed', pin.textContent === which);
    const list = entries.filter(([, entry]) => which === 'all' || country(entry) === which);
    album.replaceChildren(...list.map(([id, entry], i) => {
        if (tiles.has(id)) return tiles.get(id);
        const image = new Image();
        image.loading = 'lazy';
        image.decoding = 'async';
        image.alt = names.get('photo-' + id) || extraPhotos[id] || entry[1] || 'Photo by Maaren Aurich';
        const src = w => 'https://images.unsplash.com/photo-' + id + '?w=' + w + '&h=' + w * 13 / 16 + '&fit=crop&auto=format&q=72';
        image.sizes = '(max-width: 640px) 45vw, (max-width: 960px) 32vw, 300px';
        image.srcset = [320, 480, 640].map(w => src(w) + ' ' + w + 'w').join(', ');
        image.src = src(320);
        const tile = el('button', '', image);
        tile.style.setProperty('--delay', Math.min(i, 8) * 28 + 'ms');
        tile.onclick = () => openPhoto(image);
        tiles.set(id, tile);
        return tile;
    }));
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
