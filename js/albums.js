import { el } from './shared.js';
import { landscapes, portraits, extraPhotos, photoPages } from './photos.js';
import { openPhoto } from './viewer.js';

const album = document.querySelector('.album');
const filters = document.querySelector('.filters');
const map = document.querySelector('.places');
const names = new Map([...landscapes, ...portraits]);
const places = { Netherlands: [119, 63], Austria: [180, 96], Thailand: [789, 323] };
const entries = Object.entries(photoPages).reverse();
const country = entry => (entry[1] || '').split(', ').at(-1);
const buttons = new Map();

function show(which) {
    for (const [name, button] of buttons) button.setAttribute('aria-pressed', name === which);
    const list = entries.filter(([, entry]) => which === 'all' || country(entry) === which);
    album.replaceChildren(...list.map(([id, entry], i) => {
        const image = new Image();
        image.loading = 'lazy';
        image.decoding = 'async';
        image.alt = names.get('photo-' + id) || extraPhotos[id] || entry[1] || 'Photo by Maaren Aurich';
        image.src = 'https://images.unsplash.com/photo-' + id + '?w=640&h=520&fit=crop&auto=format&q=75';
        const tile = el('button', '', image);
        tile.style.setProperty('--delay', Math.min(i, 8) * 28 + 'ms');
        tile.onclick = () => openPhoto(image);
        return tile;
    }));
}

for (const place of ['all', ...Object.keys(places)]) {
    const button = el('button', '', place);
    button.onclick = () => show(place);
    filters.append(button);
    buttons.set(place, button);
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
filters.append(toggle);
show('all');
