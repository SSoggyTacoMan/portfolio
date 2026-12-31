import { calm, countUp, el, rollTo } from './shared.js';
import { setArtwork } from './music-background.js?v=5';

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
    if (!url) return canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    const cover = new Image();
    cover.decoding = 'async';
    cover.crossOrigin = 'anonymous';
    cover.onerror = () => {
        // Some artwork hosts allow display but not WebGL texture uploads.
        cover.onerror = null;
        cover.removeAttribute('crossorigin');
        cover.src = url;
    };
    cover.onload = () => {
        if (canvas.dataset.url !== url) return;
        drawBackground(canvas, cover, !!cover.crossOrigin);
    };
    cover.src = url;
}

function drawBackground(canvas, cover, animate) {
    if (animate) setArtwork(canvas, cover);
    const paint = canvas.getContext('2d');
    const { width, height } = canvas;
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
}

// Mix the same thumbnails already shown on the artists slide, once per range.
// Kawarp blurs the seams between four corners and the fifth portrait in the middle.
async function mixArtists(rows) {
    const images = [...rows.querySelectorAll('img')];
    const decoded = await Promise.all(images.map(img => img.decode().then(() => img, () => null)));
    if (!rows.isConnected) return;
    const portraits = decoded.filter(img => img?.crossOrigin);
    const slide = document.getElementById('weeks');
    let bg = slide.querySelector('.slide-bg:not(.warp)');
    if (!bg) {
        bg = background();
        slide.prepend(bg);
    }
    if (!portraits.length) {
        setArtwork(bg, null);
        bg.getContext('2d').clearRect(0, 0, bg.width, bg.height);
        return;
    }
    const mix = document.createElement('canvas');
    mix.width = mix.height = 128;
    const ctx = mix.getContext('2d');
    for (let i = 0; i < 4; i++) {
        ctx.drawImage(portraits[i % portraits.length], (i % 2) * 64, Math.floor(i / 2) * 64, 64, 64);
    }
    if (portraits[4]) ctx.drawImage(portraits[4], 32, 32, 64, 64);
    drawBackground(bg, mix, true);
}

let song = '', turn = 0;

const progress = document.getElementById('np-progress');
const elapsed = document.getElementById('np-elapsed');
const duration = document.getElementById('np-duration');
const fill = document.getElementById('np-fill');
let playback, tickTimer, refreshTimer, bar;
let inView = false, refreshing = false;

function timestamp(ms) {
    const seconds = Math.floor(ms / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function syncProgress() {
    clearTimeout(tickTimer);
    if (bar) {
        bar.pause();
        if (playback && (!inView || document.hidden)) return;
        bar.cancel();
        bar = null;
    }
    if (!playback || document.hidden || !inView) return;
    const { start, length } = playback;
    const position = Math.min(length, performance.now() - start);
    if (!calm.matches && position < length) {
        bar = fill.animate([
            { transform: `scaleX(${position / length})` },
            { transform: 'scaleX(1)' }
        ], { duration: length - position, fill: 'forwards' });
    }
    function tick() {
        const ms = Math.min(length, performance.now() - start);
        elapsed.textContent = timestamp(ms);
        if (calm.matches || ms === length) fill.style.transform = `scaleX(${ms / length})`;
        if (ms < length) tickTimer = setTimeout(tick, Math.min(1000 - ms % 1000, length - ms));
    }
    tick();
}

function setProgress(start, length) {
    playback = Number.isFinite(start) && Number.isFinite(length) && length > 0 ? { start, length } : null;
    progress.hidden = !playback;
    if (playback) duration.textContent = timestamp(length);
    syncProgress();
}

new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncProgress();
}).observe(np);
calm.addEventListener('change', syncProgress);
document.addEventListener('visibilitychange', syncProgress);

async function showTrack(track, label, playing, start) {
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
    setProgress(start, track.durationMs);
    npArtist.textContent = track.artists.map(a => a.name).join(', ');
    showSlide(np, true);
}

function ago(endTime) {
    const diff = Date.now() - new Date(endTime);
    if (!Number.isFinite(diff)) return 'recently played';
    const mins = Math.max(1, Math.round(diff / 60000));
    if (mins < 60) return 'last played ' + mins + ' min ago';
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return 'last played ' + hrs + ' hr ago';
    return 'last played ' + Math.round(hrs / 24) + ' days ago';
}

async function recentTracks() {
    const res = await fetch('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/recent', { signal: AbortSignal.timeout?.(10000) });
    if (!res.ok) throw new Error('stats.fm returned ' + res.status);
    const { items = [] } = await res.json();
    showHistory(items);
    return items;
}

async function updateNowPlaying() {
    clearTimeout(refreshTimer);
    if (document.hidden || refreshing) return;
    refreshing = true;
    let delay = 30000;
    try {
        const res = await fetch('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/current');
        if (!res.ok) throw new Error('stats.fm returned ' + res.status);
        const body = await res.text();
        const data = body ? JSON.parse(body) : null;
        if (data && data.item && data.item.track && data.item.isPlaying) {
            const { track, progressMs } = data.item;
            const start = Number.isFinite(progressMs) && progressMs >= 0 ? performance.now() - progressMs : null;
            await showTrack(track, 'now listening', true, start);
            await recentTracks().catch(() => {});
            if (playback) delay = Math.min(delay, Math.max(5000, start + track.durationMs - performance.now() + 1000));
            return;
        }
        const [last] = await recentTracks();
        if (last?.track) {
            await showTrack(last.track, ago(last.endTime), false);
            return;
        }
        setProgress();
        showSlide(np, false);
    } catch (e) {
        setProgress();
        showSlide(np, false);
    } finally {
        refreshing = false;
        if (!document.hidden) refreshTimer = setTimeout(updateNowPlaying, delay);
    }
}

const music = document.getElementById('music');
const slides = document.getElementById('slides');
const dots = document.getElementById('dots');
const slideNames = { 'now-playing': 'Now listening', 'weeks': 'Listening stats', 'top-songs': 'Top 5 songs', 'top-artists': 'Top 5 artists', genres: 'Genres', recent: 'Recently played' };

let active = np;
let moved = false;

const shown = () => [...slides.children].filter(s => s.style.display === 'flex');

let sliding = [];

// Drive the lift from slide position, including partial and reversed swipes.
const mobile = matchMedia('(max-width: 640px), (pointer: coarse)');
let liftFrame;
function queueLift() {
    if (mobile.matches) return;
    liftFrame ??= requestAnimationFrame(updateLift);
}

// Keep a short follow-through even when a quick flick snaps into place.
const liftProgress = new WeakMap();
let lastLiftTime = 0;
function updateLift(now) {
    liftFrame = null;
    if (mobile.matches) return;
    const box = slides.getBoundingClientRect();
    if (!box.width) return;
    const dt = Math.min(32, now - lastLiftTime);
    lastLiftTime = now;
    const positions = shown().map(s => [s, s.getBoundingClientRect().left - box.left]);
    for (const [slide, x] of positions) {
        const target = Math.abs(x) < 1 ? 1 : Math.max(0, 1 - Math.abs(x) / box.width);
        const previous = liftProgress.get(slide);
        let progress = target;
        if (!calm.matches && previous != null && target > 0) {
            progress += (previous - target) * Math.exp(-dt / 85);
            if (Math.abs(progress - target) > 0.002) queueLift();
            else progress = target;
        }
        liftProgress.set(slide, progress);
        if (previous === progress && !calm.matches) continue;

        const items = slide.querySelectorAll('.row, .totals > span, .np-art, .top-cover');
        items.forEach((item, i) => {
            if (calm.matches || progress === 1) {
                item.style.transform = '';
                return;
            }
            const cover = item.matches('.np-art, .top-cover');
            const delay = cover ? 0 : i * 0.085;
            const t = Math.max(0, (progress - delay) / (1 - delay));
            // Ease into a springy overshoot, then settle back at full size.
            const rest = 1 - t * t * (3 - 2 * t);
            const lift = rest * rest * (3.4 * rest - 2.4);
            const tilt = cover ? ' rotate(' + (-9 * lift) + 'deg)' : '';
            item.style.transform = `translateY(${38 * lift}px) scale(${1 - 0.18 * lift})` + tilt;
        });
    }
    if (sliding.length && !calm.matches) queueLift();
}

slides.addEventListener('scroll', queueLift, { passive: true });
mobile.addEventListener('change', () => {
    for (const slide of slides.children) {
        liftProgress.delete(slide);
        for (const item of slide.querySelectorAll('.row, .totals > span, .np-art, .top-cover')) {
            item.style.transform = '';
        }
    }
    queueLift();
});
calm.addEventListener('change', () => {
    for (const slide of slides.children) liftProgress.delete(slide);
    queueLift();
});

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
    slides.classList.add('sliding');
    slides.scrollLeft = slide.offsetLeft;
    sliding = [...before].map(([s, x]) => {
        const now = left(s);
        return s.animate([{ transform: `translateX(${x - now}px)` }, { transform: `translateX(${x - distance - now}px)` }], { duration: 750, easing: 'cubic-bezier(0.35, 0, 0.1, 1)' });
    });
    queueLift();
    enter(slide);
    markActive(slide);

    const mine = sliding;
    Promise.all(mine.map(a => a.finished)).then(() => {
        if (mine !== sliding) return;
        sliding = [];
        slides.style.scrollSnapType = '';
        slides.classList.remove('sliding');
        for (const s of list) if (s !== active) s.classList.remove('on');
    }, () => {});
}

function stopSliding() {
    if (!sliding.length) return;
    sliding.forEach(a => a.cancel());
    sliding = [];
    slides.style.scrollSnapType = '';
    slides.classList.remove('sliding');
}

function enter(slide) {
    if (slide.classList.contains('on')) return;
    slide.classList.add('on');
    // Keep touch scrolling native. Animate incoming rows once, without
    // measuring every card or writing inline transforms on every frame.
    if (mobile.matches && !calm.matches) {
        slide.querySelectorAll('.row, .totals > span, .np-art').forEach((item, i) => {
            item.animate([
                { transform: 'translateY(22px) scale(.93)' },
                { transform: 'translateY(-3px) scale(1.015)', offset: 0.72 },
                { transform: 'none' }
            ], { duration: 380, delay: i * 28, fill: 'backwards', easing: 'ease-out' });
        });
    }
    slide.querySelectorAll('[data-count]').forEach(number => {
        countUp(number);
        delete number.dataset.count;
    });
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
    // The stats response can add four slides at once. Rebuild controls once.
    if (!controlsQueued) {
        controlsQueued = true;
        queueMicrotask(refreshControls);
    }
}

let controlsQueued = false;
function refreshControls() {
    controlsQueued = false;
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
    queueLift();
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
            stopSliding();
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

function picture(url, className, forMix = false) {
    const img = el('img', className);
    img.decoding = 'async';
    if (forMix) {
        img.crossOrigin = 'anonymous';
        img.onerror = () => {
            img.onerror = null;
            img.removeAttribute('crossorigin');
            img.src = url;
        };
    }
    img.src = url;
    img.alt = '';
    return img;
}

const small = url => url.replace('768x768bb', '200x200bb')
    .replace('ab67616d0000b273', 'ab67616d00001e02')
    .replace('ab6761610000e5eb', 'ab67616100005174');

function background(url) {
    const canvas = el('canvas', 'slide-bg');
    canvas.width = 96;
    canvas.height = 32;
    canvas.setAttribute('aria-hidden', true);
    if (url) paintBackground(canvas, small(url));
    return canvas;
}

const periods = { days: 'last 7 days', weeks: 'last 4 weeks', months: 'last 6 months', lifetime: 'lifetime' };
let selected = 'weeks';
let openPicker;

function closePicker() {
    if (!openPicker) return;
    openPicker.firstElementChild.setAttribute('aria-expanded', 'false');
    openPicker.lastElementChild.inert = true;
    openPicker = null;
}

document.addEventListener('pointerdown', e => {
    if (!openPicker?.contains(e.target)) closePicker();
});
slides.addEventListener('scroll', closePicker, { passive: true });

function statsHeading(title, id) {
    const trigger = el('button', 'stats-period', periods[selected]);
    const options = el('span', 'period-options');
    options.id = id + '-periods';
    options.inert = true;
    trigger.type = 'button';
    trigger.setAttribute('aria-controls', options.id);
    trigger.setAttribute('aria-expanded', 'false');
    const picker = el('span', 'period-picker', trigger, options);
    for (const [range, label] of Object.entries(periods)) {
        const option = el('button', '', label);
        option.type = 'button';
        option.dataset.range = range;
        option.setAttribute('aria-pressed', range === selected);
        option.onclick = () => {
            trigger.focus({ preventScroll: true });
            closePicker();
            if (range !== selected) changePeriod(range);
        };
        options.append(option);
    }
    function open() {
        if (slides.hasAttribute('aria-busy')) return;
        closePicker();
        music.classList.add('manual');
        openPicker = picker;
        options.inert = false;
        trigger.setAttribute('aria-expanded', 'true');
    }
    trigger.onclick = () => {
        trigger.focus({ preventScroll: true });
        if (openPicker === picker) closePicker();
        else open();
    };
    // Safari doesn't focus buttons on click. Keep focus inside until selection.
    options.onmousedown = e => e.preventDefault();
    picker.onfocusout = e => {
        if (openPicker === picker && !picker.contains(e.relatedTarget)) closePicker();
    };
    picker.onkeydown = e => {
        if (slides.hasAttribute('aria-busy')) return;
        if (e.key === 'Escape') {
            closePicker();
            trigger.focus({ preventScroll: true });
        } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            if (openPicker !== picker) open();
            const buttons = [...options.children];
            const index = buttons.indexOf(e.target);
            const next = index < 0 ? options.querySelector('[aria-pressed=true]')
                : buttons[(index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
            next.focus({ preventScroll: true });
        }
    };
    return el('span', 'stats-heading', title, picker);
}

function topList(items, forMix = false) {
    return el('span', 'rows', ...items.map(({ name, by, image, streams }, i) => {
        const num = el('span', 'num', streams.toLocaleString('en'));
        num.dataset.value = String(streams);
        return el('span', 'row',
            el('span', 'rank', i + 1),
            ...(image ? [picture(small(image), '', forMix)] : []),
            el('span', 'name', el('b', '', name), ...(by ? [el('span', '', by)] : [])),
            el('span', 'plays', num, ' plays')
        );
    }));
}

function genreExplorer(genres, tracks) {
    const select = el('select', 'genre-choice');
    select.setAttribute('aria-label', 'Explore a genre');
    for (const { genre, streams } of genres) {
        select.append(el('option', '', genre.tag + ' · ' + streams.toLocaleString('en') + ' plays'));
    }
    const detail = el('div', 'genre-detail');
    function explore() {
        const { previewArtists } = genres[select.selectedIndex];
        const ids = new Set(previewArtists.map(({ artist }) => artist.id));
        const songs = tracks.filter(({ track }) => track.artists.some(a => ids.has(a.id))).slice(0, 3);
        const artists = el('div', 'genre-artists');
        for (const { artist } of previewArtists.slice(0, 4)) {
            const item = el('div', '', el('b', '', artist.name));
            if (artist.image) item.prepend(picture(small(artist.image), ''));
            artists.append(item);
        }
        const list = el('div', 'genre-tracks', el('small', '', 'songs by these artists in my top 100'));
        for (const { track } of songs) {
            const text = el('div', '', el('b', '', track.name), el('small', '', track.artists.map(a => a.name).join(', ')));
            const cover = track.albums?.[0]?.image;
            if (cover) text.prepend(picture(small(cover), ''));
            list.append(text);
        }
        if (!songs.length) list.replaceChildren(el('small', '', 'no tracks in my top 100'));
        detail.replaceChildren(artists, list);
        const image = previewArtists.find(p => p.artist.image)?.artist.image;
        const bg = document.querySelector('#genres .slide-bg:not(.warp)');
        if (bg && image) paintBackground(bg, small(image));
    }
    select.onchange = explore;
    select.onfocus = () => music.classList.add('manual');
    explore();
    return el('div', 'genre-explorer', select, detail);
}

let historyKey;
function showHistory(items) {
    const slide = document.getElementById('recent');
    const entries = items.filter(item => item.track?.albums?.[0]?.image).slice(0, 7);
    if (entries.length < 2) {
        historyKey = null;
        return showSlide(slide, false);
    }
    const key = entries.map(item => item.endTime).join();
    if (key === historyKey) return;
    historyKey = key;
    const fan = el('div', 'cover-fan');
    const title = el('b'), artist = el('span'), when = el('time');
    const bg = slide.querySelector('.slide-bg:not(.warp)') || background();
    let picked = -1;
    const body = el('div', 'slide-body', el('div', 'stats-heading', 'recently played', when), fan, title, artist);
    if (!bg.parentNode) slide.prepend(bg);
    const old = slide.querySelector('.slide-body');
    if (old) old.replaceWith(body);
    else slide.append(body);
    function pick(i) {
        if (picked === i) return;
        picked = i;
        const { track, endTime } = entries[i];
        title.textContent = track.name;
        artist.textContent = track.artists.map(a => a.name).join(', ');
        const date = new Date(endTime);
        when.dateTime = date.toISOString();
        when.textContent = date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
        when.title = 'Amsterdam time';
        [...fan.children].forEach((button, j) => {
            button.setAttribute('aria-pressed', i === j);
            button.style.zIndex = 10 - Math.abs(j - i);
        });
        paintBackground(bg, small(track.albums[0].image));
    }
    entries.forEach(({ track }, i) => {
        const button = el('button', '', picture(small(track.albums[0].image), ''));
        button.setAttribute('aria-label', track.name);
        button.style.setProperty('--tilt', (i - (entries.length - 1) / 2) * 5 + 'deg');
        button.onclick = () => pick(i);
        button.onfocus = () => pick(i);
        button.onpointerenter = e => { if (e.pointerType === 'mouse') pick(i); };
        fan.append(button);
    });
    pick(0);
    showSlide(slide, true);
}

const statsCache = new Map();
async function loadStats(range) {
    if (statsCache.has(range)) return statsCache.get(range);
    const get = async path => {
        const res = await fetch(`https://api.stats.fm/api/v1/users/ssoggytacoman/${path}range=${range}`, {
            signal: AbortSignal.timeout?.(10000)
        });
        if (!res.ok) throw new Error('stats.fm returned ' + res.status);
        return (await res.json()).items;
    };
    const [totals, songs, artists, genres] = await Promise.allSettled([get('streams/stats?'), get('top/tracks?limit=100&'), get('top/artists?limit=5&'), get('top/genres?limit=20&')]);
    const data = {
        totals: totals.value,
        genres: (genres.value || []).filter(g => g.genre?.tag && g.previewArtists?.length),
        tracks: songs.value || [],
        artists: (artists.value || []).slice(0, 5).map(({ artist, streams }) => ({ name: artist.name, image: artist.image, streams })),
        songs: (songs.value || []).slice(0, 5).map(({ track, streams }) => ({
            name: track.name, by: track.artists.map(a => a.name).join(', '), image: track.albums?.[0]?.image, streams
        }))
    };
    if (Array.isArray(genres.value) && data.totals?.count && data.artists.length && data.songs.length) statsCache.set(range, data);
    return data;
}

function renderStats(id, title, image, content) {
    const slide = document.getElementById(id);
    let body = slide.querySelector('.slide-body');
    if (!body) {
        body = el('span', 'slide-body', statsHeading(title, id));
        slide.append(body);
    }
    if (image) {
        const bg = slide.querySelector('.slide-bg:not(.warp)');
        if (bg) paintBackground(bg, small(image));
        else slide.prepend(background(image));
    }
    if (id === 'top-songs') {
        const cover = slide.querySelector('.top-cover');
        if (!image) cover?.remove();
        else if (cover) cover.src = image;
        else body.before(picture(image, 'top-cover'));
    }
    body.querySelector('.stats-period').textContent = periods[selected];
    for (const option of body.querySelectorAll('[data-range]')) {
        option.setAttribute('aria-pressed', option.dataset.range === selected);
    }
    const previous = body.children[1];
    if (previous) {
        const oldCounts = [...previous.querySelectorAll('.plays .num')].map(n => Number(n.dataset.value));
        previous.replaceWith(content);
        if (!calm.matches && slide === active) {
            content.animate([
                { opacity: 0.45, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }
            ], { duration: 280, easing: 'ease-out' });
            content.querySelectorAll('.plays .num').forEach((num, i) => {
                if (Number.isFinite(oldCounts[i])) rollTo(num, Number(num.dataset.value), oldCounts[i]);
            });
        }
    } else body.append(content);
    liftProgress.delete(slide);
    showSlide(slide, true);
}

const periodStatus = el('span', 'period-status');
periodStatus.setAttribute('role', 'status');
music.append(periodStatus);

async function changePeriod(range, initial = false) {
    periodStatus.textContent = '';
    slides.setAttribute('aria-busy', 'true');
    try {
        const { totals, songs, artists, genres, tracks } = await loadStats(range);
        // Keep the previous period intact if any part of a switch fails.
        if (!initial && !statsCache.has(range)) throw new Error('Incomplete period');
        selected = range;
        if (totals?.count) {
            const { count, playedMs, cardinality } = totals;
            const values = [playedMs.sum / 36e5, count, cardinality.tracks, cardinality.artists].map(Math.round);
            const labels = ['hours', 'plays', 'songs', 'artists'];
            const existing = document.querySelectorAll('#weeks .totals > span > b');
            if (existing.length === 4 && !initial) {
                const weekSlide = document.getElementById('weeks');
                weekSlide.querySelector('.stats-period').textContent = periods[selected];
                for (const option of weekSlide.querySelectorAll('[data-range]')) {
                    option.setAttribute('aria-pressed', option.dataset.range === selected);
                }
                existing.forEach((b, i) => {
                    rollTo(b, values[i], undefined, weekSlide === active);
                });
            } else {
                renderStats('weeks', 'listening stats', null, el('span', 'totals', ...values.map((n, i) => {
                    const number = el('b', '', n.toLocaleString('en'));
                    number.dataset.value = String(n);
                    if (initial) number.dataset.count = n;
                    return el('span', '', number, el('span', '', labels[i]));
                })));
            }
        }
        if (songs.length) renderStats('top-songs', 'top 5 songs', songs[0].image, topList(songs));
        if (artists.length) {
            const rows = topList(artists, true);
            renderStats('top-artists', 'top 5 artists', artists[0].image, rows);
            if (totals?.count) mixArtists(rows);
        }
        if (genres.length) {
            renderStats('genres', 'genres', genres[0].previewArtists[0].artist.image, genreExplorer(genres, tracks));
        } else showSlide(document.getElementById('genres'), false);
        queueLift();
    } catch {
        if (!initial) periodStatus.textContent = "couldn’t load " + periods[range] + ", try again";
    } finally {
        slides.removeAttribute('aria-busy');
    }
}

music.classList.add('loading');
Promise.allSettled([changePeriod(selected, true), updateNowPlaying()]).then(() => music.classList.remove('loading'));
document.addEventListener('visibilitychange', updateNowPlaying);
