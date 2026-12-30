import { calm, countUp, el } from './shared.js';
import { setArtwork } from './music-background.js';

const np = document.getElementById('now-playing');
const npBg = document.getElementById('np-bg');
const npDisc = document.getElementById('np-disc');
const npCover = document.getElementById('np-cover');
const npLabel = document.getElementById('np-label');
const npSong = document.getElementById('np-song');
const npArtist = document.getElementById('np-artist');

// shrinks the cover to a few pixels and stretches it back out, so it's blurry without a live filter
function paintBackground(canvas, url) {
    if (canvas.dataset.url === url) return;
    canvas.dataset.url = url;
    setArtwork(canvas, null);
    const paint = canvas.getContext('2d');
    const { width, height } = canvas;
    if (!url) return paint.clearRect(0, 0, width, height);
    const cover = new Image();
    cover.crossOrigin = 'anonymous';
    cover.onerror = () => {
        // Some artwork hosts allow display but not WebGL texture uploads.
        cover.onerror = null;
        cover.removeAttribute('crossorigin');
        cover.src = url;
    };
    cover.onload = () => {
        if (canvas.dataset.url !== url) return;
        if (cover.crossOrigin) setArtwork(canvas, cover);
        let from = cover;
        for (const [w, h] of [[64, 64], [16, 16], [6, 4], [12, 8], [24, 16], [48, 24]]) {
            const step = document.createElement('canvas');
            step.width = w;
            step.height = h;
            const ctx = step.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(from, 0, 0, w, h);
            from = step;
        }
        paint.imageSmoothingQuality = 'high';
        paint.drawImage(from, 0, 0, width, height);
        paint.fillStyle = 'rgba(17, 17, 19, 0.63)';
        paint.fillRect(0, 0, width, height);
    };
    cover.src = url;
}

let song = '', turn = 0;

async function showTrack(track, label, playing) {
    const cover = track.albums && track.albums[0] ? track.albums[0].image : '';
    const changed = song && song !== track.name + cover;
    song = track.name + cover;
    const mine = ++turn;
    if (changed && !calm.matches && !document.hidden) {
        // record goes back in, cover flips, new one comes out
        np.classList.remove('playing');
        np.classList.add('changing');
        const next = new Image();
        next.src = cover;
        await Promise.all([next.decode().catch(() => {}), new Promise(done => setTimeout(done, 700))]);
        if (mine !== turn) return;
    }
    npCover.hidden = !cover;
    if (cover && npCover.src !== cover) npCover.src = cover;
    paintBackground(npBg, cover);
    npDisc.style.backgroundImage = cover ? `url("${cover}")` : '';
    np.classList.remove('changing');
    np.classList.toggle('playing', playing);
    npCover.alt = 'Album cover for ' + track.name;
    npLabel.textContent = label;
    npSong.textContent = track.name;
    npArtist.textContent = track.artists.map(a => a.name).join(', ');
    showSlide(np, true);
}

function ago(endTime) {
    const mins = Math.max(1, Math.round((Date.now() - new Date(endTime)) / 60000));
    if (mins < 60) return 'last played ' + mins + ' min ago';
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return 'last played ' + hrs + ' hr ago';
    return 'last played ' + Math.round(hrs / 24) + ' days ago';
}

async function updateNowPlaying() {
    try {
        const res = await fetch('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/current');
        if (!res.ok) throw new Error();
        const body = await res.text();
        const data = body ? JSON.parse(body) : null;
        if (data && data.item && data.item.track && data.item.isPlaying) {
            showTrack(data.item.track, 'now listening', true);
            return;
        }
        const recentRes = await fetch('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/recent');
        if (!recentRes.ok) throw new Error();
        const recent = await recentRes.json();
        if (recent && recent.items && recent.items[0] && recent.items[0].track) {
            showTrack(recent.items[0].track, ago(recent.items[0].endTime), false);
            return;
        }
        showSlide(np, false);
    } catch (e) {
        showSlide(np, false);
    }
}

const music = document.getElementById('music');
const slides = document.getElementById('slides');
const dots = document.getElementById('dots');
const slideNames = { 'now-playing': 'Now listening', 'weeks': 'Last 4 weeks', 'top-songs': 'Top 5 songs', 'top-artists': 'Top 5 artists' };

let active = np;
let moved = false;

const shown = () => [...slides.children].filter(s => s.style.display === 'flex');

let sliding = [];

// jump to the slide right away, then slide everything into place from where it was
function goTo(slide, direction) {
    moved = true;
    if (calm.matches) return slides.scrollTo({ left: slide.offsetLeft });
    if (slide === active) return;

    const list = shown();
    const box = slides.getBoundingClientRect();
    const left = s => s.getBoundingClientRect().left - box.left;
    const before = new Map(list.map(s => [s, left(s)]).filter(([, x]) => x > -box.width && x < box.width));
    const way = direction || Math.sign(list.indexOf(slide) - list.indexOf(active));
    const step = way * (box.width + 14);
    if (!before.has(slide)) before.set(slide, (before.get(active) ?? 0) + step);
    const distance = before.get(slide);

    sliding.forEach(a => a.cancel());
    slides.style.scrollSnapType = 'none';
    slides.scrollLeft = slide.offsetLeft;
    sliding = [...before].map(([s, x]) => {
        const now = left(s);
        return s.animate([{ transform: `translateX(${x - now}px)` }, { transform: `translateX(${x - distance - now}px)` }], { duration: 750, easing: 'cubic-bezier(0.35, 0, 0.1, 1)' });
    });
    enter(slide);
    markActive(slide);

    const mine = sliding;
    Promise.all(mine.map(a => a.finished)).then(() => {
        if (mine !== sliding) return;
        sliding = [];
        slides.style.scrollSnapType = '';
        for (const s of list) if (s !== active) s.classList.remove('on');
    }, () => {});
}

function enter(slide) {
    if (slide.classList.contains('on')) return;
    slide.classList.add('on');
    slide.querySelectorAll('[data-count]').forEach(countUp);
}

function markActive(slide) {
    active = slide;
    for (const dot of dots.children) {
        dot.classList.toggle('active', dot.dataset.slide === slide.id);
        dot.setAttribute('aria-current', dot.dataset.slide === slide.id);
    }
}

function showSlide(slide, visible) {
    const display = visible ? 'flex' : 'none';
    if (slide.style.display === display) return;
    slide.style.display = display;
    const list = shown();
    dots.replaceChildren(...list.map(s => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.dataset.slide = s.id;
        dot.setAttribute('aria-label', slideNames[s.id]);
        dot.append(document.createElement('i'));
        dot.onclick = () => {
            music.classList.add('manual');
            goTo(s);
        };
        return dot;
    }));
    document.getElementById('controls').hidden = list.length < 2;
    if (!list.length) return;
    if (!moved || !list.includes(active)) active = list[0];
    slides.scrollLeft = active.offsetLeft;
    markActive(active);
}

function move(by) {
    const list = shown();
    goTo(list[(list.indexOf(active) + by + list.length) % list.length], by);
}

for (const [id, by] of [['prev', -1], ['next', 1]]) {
    document.getElementById(id).onclick = () => {
        music.classList.add('manual');
        move(by);
    };
}

// the active dot fills up, then the next slide comes in
dots.addEventListener('animationend', () => move(1));
for (const event of ['touchstart', 'wheel']) {
    slides.addEventListener(event, e => {
        if (event === 'touchstart' || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
            moved = true;
            music.classList.add('manual');
        }
    }, { passive: true });
}
new IntersectionObserver(([e]) => music.classList.toggle('away', !e.isIntersecting), { threshold: 0.4 }).observe(music);

const slideWatcher = new IntersectionObserver(entries => {
    if (sliding.length) return;
    for (const { target, isIntersecting, intersectionRatio } of entries) {
        if (!isIntersecting) target.classList.remove('on');
        else if (intersectionRatio >= 0.15) enter(target);
        if (intersectionRatio >= 0.5 && target !== active) markActive(target);
    }
}, { root: slides, threshold: [0, 0.15, 0.5] });
for (const slide of slides.children) slideWatcher.observe(slide);

function pop(node, i) {
    node.classList.add('pop');
    node.style.setProperty('--i', i);
    return node;
}

function picture(url, className) {
    const img = el('img', className);
    img.src = url;
    img.alt = '';
    return img;
}

const small = url => url.replace('768x768bb', '200x200bb').replace('ab67616d0000b273', 'ab67616d00001e02');

function background(url) {
    const canvas = el('canvas', 'slide-bg');
    canvas.width = 96;
    canvas.height = 32;
    canvas.setAttribute('aria-hidden', true);
    paintBackground(canvas, small(url));
    return canvas;
}

function topList(items) {
    return el('span', 'rows', ...items.map(({ name, by, image, streams }, i) => pop(el('span', 'row',
        el('span', 'rank', i + 1),
        ...(image ? [picture(small(image))] : []),
        el('span', 'name', el('b', '', name), ...(by ? [el('span', '', by)] : [])),
        el('span', 'plays', streams.toLocaleString('en') + ' plays')
    ), i)));
}

async function loadStats() {
    const get = async path => {
        const res = await fetch(`https://api.stats.fm/api/v1/users/ssoggytacoman/${path}range=weeks`);
        if (!res.ok) throw new Error();
        return (await res.json()).items;
    };
    const [totals, songs, artists] = await Promise.allSettled([get('streams/stats?'), get('top/tracks?limit=5&'), get('top/artists?limit=5&')]);

    const topArtists = (artists.value || []).slice(0, 5).map(({ artist, streams }) => ({ name: artist.name, image: artist.image, streams }));
    const topSongs = (songs.value || []).slice(0, 5).map(({ track, streams }) => ({
        name: track.name, by: track.artists.map(a => a.name).join(', '), image: track.albums && track.albums[0] && track.albums[0].image, streams
    }));

    if (totals.value && totals.value.count) {
        const { count, playedMs, cardinality } = totals.value;
        const numbers = [[playedMs.sum / 36e5, 'hours'], [count, 'plays'], [cardinality.tracks, 'songs'], [cardinality.artists, 'artists']];
        const slide = document.getElementById('weeks');
        if (topArtists[0] && topArtists[0].image) slide.append(background(topArtists[0].image));
        slide.append(el('span', 'slide-body', 'last 4 weeks', el('span', 'totals', ...numbers.map(([n, label], i) => {
            const number = el('b', '', Math.round(n).toLocaleString('en'));
            number.dataset.count = Math.round(n);
            return pop(el('span', '', number, el('span', '', label)), i);
        }))));
        showSlide(slide, true);
    }
    for (const [id, label, items] of [['top-songs', 'top 5 songs, last 4 weeks', topSongs], ['top-artists', 'top 5 artists, last 4 weeks', topArtists]]) {
        if (!items.length) continue;
        const slide = document.getElementById(id);
        if (items[0].image) {
            slide.append(background(items[0].image));
            if (id === 'top-songs') slide.append(picture(items[0].image, 'top-cover'));
        }
        slide.append(el('span', 'slide-body', label, topList(items)));
        showSlide(slide, true);
    }
}

music.classList.add('loading');
Promise.allSettled([loadStats(), updateNowPlaying()]).then(() => music.classList.remove('loading'));
setInterval(() => document.hidden || updateNowPlaying(), 30000);
document.addEventListener('visibilitychange', () => document.hidden || updateNowPlaying());
