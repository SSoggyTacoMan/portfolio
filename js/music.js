import { coverAction, stopPreviewWithin, smallArtwork } from './previews.js?v=44';
import { fetchWithTimeout } from './timeout.js?v=2';
import { updateFavicon } from './favicon.js';
import { calm, countUp, el, rollTo } from './shared.js';
import { setArtwork } from './music-background.js?v=14';

const np = document.getElementById('now-playing');
const npBg = document.getElementById('np-bg');
const npDisc = document.getElementById('np-disc');
const npCover = document.getElementById('np-cover');
const npLabel = document.getElementById('np-label');
const npSong = document.getElementById('np-song');
const npArtist = document.getElementById('np-artist');

// Shrink the cover to a few pixels and stretch it back out. The blur is painted
// once; CSS animates the resulting canvas without a live filter or frame loop.
function paintBackground(canvas, url) {
    if (canvas.dataset.url === url) return;
    canvas.dataset.url = url;
    setArtwork(canvas, null);
    if (!url) return canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    const cover = new Image();
    cover.decoding = 'async';
    cover.src = url;
    // Finish decoding before painting so a track change doesn't block the player.
    cover.decode().then(() => {
        if (canvas.dataset.url !== url) return;
        drawBackground(canvas, cover);
    }).catch(() => {
        if (canvas.dataset.url !== url) return;
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    });
}

// These tiny, synchronous passes can share scratch space across all slides.
const blurSteps = [[64, 64], [16, 16], [6, 4], [12, 8], [24, 16], [48, 24]].map(([w, h]) => {
    const step = document.createElement('canvas');
    step.width = w;
    step.height = h;
    const ctx = step.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'copy';
    return ctx;
});

function drawBackground(canvas, cover) {
    const paint = canvas.getContext('2d');
    const { width, height } = canvas;
    let from = cover;
    for (const ctx of blurSteps) {
        ctx.drawImage(from, 0, 0, ctx.canvas.width, ctx.canvas.height);
        from = ctx.canvas;
    }
    paint.imageSmoothingQuality = 'high';
    paint.drawImage(from, 0, 0, width, height);
    paint.fillStyle = 'rgba(17, 17, 19, 0.38)';
    paint.fillRect(0, 0, width, height);
    setArtwork(canvas, cover);
}

let pendingArtistMix = null;

// Mix the same thumbnails already shown on the artists slide, once per range.
async function mixArtists(rows) {
    if (rows.isConnected === false) return;
    const slide = document.getElementById('weeks');
    // Artist images and canvas work are only useful when this slide is shown.
    if (!slide.classList.contains('on')) {
        pendingArtistMix = rows;
        return;
    }
    pendingArtistMix = null;
    const images = [...rows.querySelectorAll('img')];
    // These few thumbnails are also the source for the weeks background.
    // Load them on demand even when the artists slide itself is offscreen.
    for (const img of images) img.loading = 'eager';
    const decoded = await Promise.all(images.map(img => img.decode().then(() => img, () => null)));
    if (!rows.isConnected) return;
    const portraits = decoded.filter(Boolean);
    let bg = slide.querySelector('.slide-bg');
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
    drawBackground(bg, mix);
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

// Slide a full-size pill behind the track so its leading edge stays round.
function fillPosition(ms, length) {
    return `translateX(${(ms / length - 1) * 100}%)`;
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
            { transform: fillPosition(position, length) },
            { transform: 'translateX(0%)' }
        ], { duration: length - position, fill: 'forwards' });
    }
    function tick() {
        const ms = Math.min(length, performance.now() - start);
        elapsed.textContent = timestamp(ms);
        if (calm.matches || ms === length) fill.style.transform = fillPosition(ms, length);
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
    const cover = track.albums?.[0]?.image || '';
    const artwork = small(cover);
    const changed = song && song !== track.name + cover;
    song = track.name + cover;
    const mine = ++turn;
    if (changed && !calm.matches && !document.hidden) {
        // record goes back in, cover flips, new one comes out
        np.classList.remove('playing');
        np.classList.add('changing');
        if (artwork) {
            const next = new Image();
            next.src = cover;
            await Promise.all([next.decode().catch(() => {}), new Promise(done => setTimeout(done, 700))]);
        }
        if (mine !== turn) return;
    }
    const art = npCover.parentElement;
    if (art.dataset.track !== String(track.id)) {
        art.dataset.track = track.id;
        stopPreviewWithin(art);
        art.querySelector('.cover-action')?.remove();
        const action = cover && coverAction(track);
        if (action) art.append(action);
    }
    npCover.hidden = !cover;
    // The small artwork is fine for blurs, but soft at this size on sharp screens.
    if (cover && npCover.src !== cover) npCover.src = cover;
    np.dataset.artwork = artwork;
    paintBackground(npBg, artwork);
    npDisc.style.backgroundImage = artwork ? `url("${artwork}")` : '';
    np.classList.remove('changing');
    np.classList.toggle('playing', playing);
    npCover.alt = 'Album cover for ' + track.name;
    npLabel.textContent = label;
    npSong.textContent = track.name;
    setProgress(start, track.durationMs);
    npArtist.textContent = track.artists.map(a => a.name).join(', ');
    showSlide(np, true);
}

function ago(endTime, compact = false) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(endTime)) / 60000));
    if (!Number.isFinite(mins)) return 'recently played';
    const prefix = compact ? '' : 'last played ';
    if (!mins) return prefix + 'just now';
    if (mins < 60) return prefix + mins + (compact ? 'm ago' : ' min ago');
    const hours = Math.floor(mins / 60);
    if (hours < 24) return prefix + hours + (compact ? 'h ago' : ' hr ago');
    const days = Math.floor(hours / 24);
    if (compact) return prefix + days + 'd ago';
    return prefix + days + (days === 1 ? ' day ago' : ' days ago');
}

async function recentTracks() {
    const res = await fetchWithTimeout('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/recent', {}, 10000);
    if (!res.ok) throw new Error('stats.fm returned ' + res.status);
    const { items = [] } = await res.json();
    showHistory(items);
    return items;
}

async function updateNowPlaying() {
    clearTimeout(refreshTimer);
    if (refreshing) return;
    refreshing = true;
    let delay = 30000;
    try {
        const res = await fetchWithTimeout('https://api.stats.fm/api/v1/users/ssoggytacoman/streams/current', {}, 10000);
        if (!res.ok) throw new Error('stats.fm returned ' + res.status);
        const body = await res.text();
        const data = body ? JSON.parse(body) : null;
        const listening = Boolean(data?.item?.track && data.item.isPlaying);
        updateFavicon({ listening });
        // Background tabs only need the current stream for the favicon.
        if (document.hidden) return;
        if (listening) {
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
        updateFavicon({ listening: false });
        if (document.hidden) return;
        setProgress();
        showSlide(np, false);
    } finally {
        refreshing = false;
        refreshTimer = setTimeout(updateNowPlaying, delay);
    }
}

const music = document.getElementById('music');
const slides = document.getElementById('slides');
const dots = document.getElementById('dots');
const slideNames = { 'now-playing': 'Now listening', 'weeks': 'Listening stats', 'top-songs': 'Top 5 songs', 'top-artists': 'Top 5 artists', genres: 'Genres' };

let active = np;
let moved = false;

const shown = () => [...slides.children].filter(s => s.style.display === 'flex');

let sliding = [];

// Let the browser animate incoming artwork without polling slide positions.
function liftItems(slide) {
    if (calm.matches) return;
    const items = slide.querySelectorAll('.stats-heading, .row, .totals > span, .np-art, .np-text, .top-cover, .genre-artists > div, .cover-fan');
    items.forEach((item, index) => {
        const cover = item.matches('.np-art, .top-cover');
        item.animate([
            { transform: 'translateY(24px) scale(.94)' + (cover ? ' rotate(-5deg)' : '') },
            { transform: 'translateY(-2px) scale(1.012)', offset: .74 },
            { transform: 'none' }
        ], { duration: 440, delay: index * 32, fill: 'backwards', easing: 'cubic-bezier(.22,.72,.24,1)' });
    });
}

// jump to the slide right away, then slide everything into place from where it was
function goTo(slide, direction) {
    moved = true;
    if (calm.matches) {
        stopSliding();
        slides.scrollTo({ left: slide.offsetLeft });
        markActive(slide);
        return;
    }
    if (slide === active) return;

    const list = shown();
    const box = slides.getBoundingClientRect();
    const left = s => s.getBoundingClientRect().left - box.left;
    // Snapshot what is on screen right now, including any in-flight slide.
    const visual = new Map(list.map(s => [s, left(s)]));
    const before = new Map([...visual].filter(([, x]) => x > -box.width && x < box.width));
    const way = direction || Math.sign(list.indexOf(slide) - list.indexOf(active));
    const step = way * (box.width + 14);
    if (!before.has(slide)) {
        const activeX = visual.get(active) ?? 0;
        const targetX = visual.get(slide);
        // Adjacent slides (including rapid clicks) enter from their real spot;
        // a multi-slide jump still comes in from one step away for a clean slide.
        // With two slides, wrapping around must not reuse the spot on the other side.
        const adjacent = Number.isFinite(targetX) && Math.sign(targetX - activeX) === way &&
            Math.abs(targetX - activeX) <= Math.abs(step) + 1;
        before.set(slide, adjacent ? targetX : activeX + step);
    }
    const distance = before.get(slide);

    // Cancel, jump the native scroll, then measure again without transforms.
    // Starting each slide at (visualBefore - nativeAfter) keeps rapid clicks
    // continuous instead of dropping the in-flight offset.
    sliding.forEach(a => a.cancel());
    slides.style.scrollSnapType = 'none';
    slides.classList.add('sliding');
    slides.scrollLeft = slide.offsetLeft;
    const after = new Map(list.map(s => [s, left(s)]));
    sliding = [...before].map(([s, x]) => {
        const now = after.get(s) ?? x;
        return s.animate([{ transform: `translateX(${x - now}px)` }, { transform: `translateX(${x - distance - now}px)` }], { duration: 540, easing: 'cubic-bezier(.26,.06,.12,1)' });
    });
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

function syncArtwork(slide) {
    const url = slide.dataset.artwork || '';
    let bg = slide.querySelector('.slide-bg');
    if (!url) {
        if (!bg) return;
        bg.dataset.url = '';
        setArtwork(bg, null);
        bg.getContext('2d').clearRect(0, 0, bg.width, bg.height);
        return;
    }
    if (!bg) {
        bg = background();
        slide.prepend(bg);
    }
    paintBackground(bg, url);
}

function enter(slide) {
    const firstEntry = !slide.classList.contains('on');
    if (firstEntry) slide.classList.add('on');
    if (slide.id === 'weeks' && pendingArtistMix) {
        const rows = pendingArtistMix;
        pendingArtistMix = null;
        Promise.resolve(mixArtists(rows)).catch(() => {});
    }
    if (slide.id !== 'weeks') syncArtwork(slide);
    if (!firstEntry) return;
    liftItems(slide);
    slide.querySelectorAll('[data-count]').forEach(number => {
        countUp(number);
        delete number.dataset.count;
    });
}

function markActive(slide) {
    if (active !== slide) stopPreviewWithin(active);
    active = slide;
    for (const dot of dots.children) {
        dot.classList.toggle('active', dot.dataset.slide === slide.id);
        dot.setAttribute('aria-current', dot.dataset.slide === slide.id);
    }
}

function showSlide(slide, visible) {
    const display = visible ? 'flex' : 'none';
    if (slide.style.display === display) return;
    if (!visible) stopPreviewWithin(slide);
    slide.style.display = display;
    if (visible && slide === active && slide.id !== 'weeks') syncArtwork(slide);
    // The stats response can add four slides at once. Rebuild controls once.
    if (!controlsQueued) {
        controlsQueued = true;
        queueMicrotask(refreshControls);
    }
}

let controlsQueued = false;
let previousSlides = '';
function refreshControls() {
    controlsQueued = false;
    const list = shown();
    const ids = list.map(s => s.id).join('|');
    dots.replaceChildren(...list.map(s => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.dataset.slide = s.id;
        dot.setAttribute('aria-label', slideNames[s.id]);
        dot.append(document.createElement('i'));
        dot.onclick = () => {
            dot.focus({ preventScroll: true });
            music.classList.add('manual');
            goTo(s);
        };
        return dot;
    }));
    music.tabIndex = list.length > 1 ? 0 : -1;
    document.getElementById('controls').hidden = list.length < 2;
    if (!list.length) {
        previousSlides = '';
        return;
    }
    if (!moved || !list.includes(active)) {
        active = list[0];
        slides.scrollLeft = active.offsetLeft;
    } else if (ids !== previousSlides) {
        // The set of visible slides changed, so earlier offsets moved. Keep the
        // active slide aligned without yanking a steady carousel on refresh.
        slides.scrollLeft = active.offsetLeft;
    }
    previousSlides = ids;
    markActive(active);
}

function move(by) {
    const list = shown();
    goTo(list[(list.indexOf(active) + by + list.length) % list.length], by);
}

for (const [id, by] of [['prev', -1], ['next', 1]]) {
    document.getElementById(id).onclick = event => {
        event.currentTarget.focus({ preventScroll: true });
        music.classList.add('manual');
        move(by);
    };
}

music.addEventListener('keydown', event => {
    const { key, target } = event;
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    if (target.closest('select, input, textarea, .period-picker, .genre-choice, #history-panel, #history-toggle') || target.isContentEditable) return;
    const list = shown();
    if (list.length < 2) return;
    event.preventDefault();
    music.classList.add('manual');
    if (slides.contains(target)) music.focus({ preventScroll: true });
    if (key === 'Home') goTo(list[0]);
    else if (key === 'End') goTo(list.at(-1));
    else move(key === 'ArrowRight' ? 1 : -1);
    if (dots.contains(target)) dots.querySelector('.active')?.focus({ preventScroll: true });
});

// The active dot fills up, then the next slide comes in. Ignore bubbled
// animations and manual navigation so they cannot cause surprise advances.
dots.addEventListener('animationend', event => {
    const dot = event.target.closest?.('.dots button');
    if (event.animationName !== 'fill' || !dot?.classList.contains('active') || music.classList.contains('manual')) return;
    move(1);
});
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

function picture(url, className) {
    const img = el('img', className);
    img.decoding = 'async';
    img.loading = 'lazy';
    img.fetchPriority = 'low';
    img.src = url;
    img.alt = '';
    return img;
}

const small = smallArtwork;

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
    if (genreOverlay?.contains(e.target) || genreTrigger?.contains(e.target)) return;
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
        if (e.key === 'Escape' && openPicker === picker) {
            e.preventDefault();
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

function topList(items) {
    return el('span', 'rows', ...items.map(({ name, by, image, streams, track }, i) => {
        const num = el('span', 'num', streams.toLocaleString('en'));
        num.dataset.value = String(streams);
        let art = image ? picture(small(image), '') : null;
        if (track && image) {
            const action = coverAction(track);
            if (action) {
                action.append(art);
                art = action;
            }
        }
        return el('span', 'row',
            el('span', 'rank', i + 1),
            ...(art ? [art] : []),
            el('span', 'name', el('b', '', name), ...(by ? [el('span', '', by)] : [])),
            el('span', 'plays', num, ' plays')
        );
    }));
}

let genreOverlay, genreSheet, genreList, genreTrigger, genreOnPick;

function ensureGenreMenu() {
    if (genreOverlay) return;
    const backdrop = el('div', 'genre-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');
    const handle = el('span', 'genre-handle');
    handle.setAttribute('aria-hidden', 'true');
    const closeBtn = el('button', 'genre-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close genre picker');
    closeBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
    const header = el('div', 'genre-sheet-header', handle, el('span', '', 'explore a genre'), closeBtn);
    genreList = el('div', 'genre-list');
    genreList.id = 'genre-listbox';
    genreList.setAttribute('role', 'listbox');
    genreList.setAttribute('aria-label', 'Explore a genre');
    genreSheet = el('div', 'genre-sheet', header, genreList);
    genreOverlay = el('div', 'genre-overlay', backdrop, genreSheet);
    genreOverlay.inert = true;
    genreOverlay.setAttribute('aria-hidden', 'true');
    document.body.append(genreOverlay);

    backdrop.onclick = () => closeGenreMenu(true);
    closeBtn.onclick = () => closeGenreMenu(true);

    let dragStart = null;
    header.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) return;
        dragStart = { y: e.touches[0].clientY, t: performance.now(), dy: 0 };
        genreSheet.style.transition = 'none';
    }, { passive: true });
    header.addEventListener('touchmove', e => {
        if (!dragStart) return;
        const dy = Math.max(0, e.touches[0].clientY - dragStart.y);
        dragStart.dy = dy;
        genreSheet.style.transform = `translateY(${dy}px)`;
        backdrop.style.opacity = String(Math.max(0, 1 - dy / 260));
    }, { passive: true });
    const endDrag = () => {
        if (!dragStart) return;
        const { dy, t } = dragStart;
        const velocity = dy / Math.max(1, performance.now() - t);
        dragStart = null;
        genreSheet.style.transition = '';
        genreSheet.style.transform = '';
        backdrop.style.opacity = '';
        if (dy > 76 || velocity > 0.55) closeGenreMenu(true);
    };
    header.addEventListener('touchend', endDrag, { passive: true });
    header.addEventListener('touchcancel', endDrag, { passive: true });

    genreOverlay.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeGenreMenu(true);
        } else if (e.key === 'Tab') {
            // Resume normal tab order from the trigger, outside the overlay.
            closeGenreMenu(true);
        }
    });
    genreOverlay.addEventListener('focusout', e => {
        if (e.relatedTarget && !genreOverlay.contains(e.relatedTarget)) closeGenreMenu();
    });
    genreList.addEventListener('keydown', e => {
        const opts = [...genreList.children];
        const i = opts.indexOf(e.target);
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            opts[(i + 1) % opts.length]?.focus();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            opts[(i - 1 + opts.length) % opts.length]?.focus();
        } else if (e.key === 'Home') {
            e.preventDefault();
            opts[0]?.focus();
        } else if (e.key === 'End') {
            e.preventDefault();
            opts.at(-1)?.focus();
        }
    });
    document.addEventListener('scroll', e => {
        if (!genreOverlay.classList.contains('open') || genreOverlay.contains(e.target)) return;
        if (window.innerWidth > 640) closeGenreMenu(false);
    }, { passive: true, capture: true });
    window.addEventListener('resize', () => {
        if (genreOverlay.classList.contains('open')) positionGenreMenu();
    }, { passive: true });
}

function positionGenreMenu() {
    if (!genreOverlay || !genreTrigger) return;
    const mobile = window.innerWidth <= 640;
    document.body.classList.toggle('genre-sheet-open', mobile);
    if (mobile) {
        genreSheet.style.cssText = '';
        genreSheet.dataset.placement = 'sheet';
        return;
    }
    const r = genreTrigger.getBoundingClientRect();
    const width = Math.min(290, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - r.bottom - 14;
    const spaceAbove = r.top - 14;
    const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(250, Math.max(0, flipUp ? spaceAbove : spaceBelow));
    const left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12));
    genreSheet.style.width = width + 'px';
    genreSheet.style.left = left + 'px';
    genreSheet.style.maxHeight = maxHeight + 'px';
    if (flipUp) {
        genreSheet.style.top = 'auto';
        genreSheet.style.bottom = (window.innerHeight - r.top + 8) + 'px';
        genreSheet.dataset.placement = 'top';
    } else {
        genreSheet.style.bottom = 'auto';
        genreSheet.style.top = (r.bottom + 8) + 'px';
        genreSheet.dataset.placement = 'bottom';
    }
}

function closeGenreMenu(restoreFocus = false) {
    if (!genreOverlay?.classList.contains('open')) return;
    const returnTo = restoreFocus ? genreTrigger : null;
    genreOverlay.classList.remove('open');
    genreOverlay.inert = true;
    genreOverlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('genre-sheet-open');
    genreTrigger?.setAttribute('aria-expanded', 'false');
    genreSheet.style.transform = '';
    genreSheet.style.transition = '';
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
}

function openGenreMenu(trigger, genres, current, onPick) {
    if (slides.hasAttribute('aria-busy')) return;
    ensureGenreMenu();
    closePicker();
    music.classList.add('manual');
    genreTrigger = trigger;
    genreOnPick = onPick;
    const maxStreams = Math.max(1, ...genres.map(g => g.streams));
    genreList.replaceChildren(...genres.map(({ genre, streams, previewArtists }, i) => {
        const option = el('button', 'genre-option');
        option.type = 'button';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(i === current));
        option.style.setProperty('--share', (streams / maxStreams).toFixed(3));
        option.style.setProperty('--i', Math.min(i, 9));
        const img = previewArtists.find(p => p.artist?.image)?.artist.image;
        const avatar = img ? picture(small(img), 'genre-opt-avatar') : el('span', 'genre-opt-avatar fallback', genre.tag[0]?.toUpperCase() || '#');
        const name = el('span', 'genre-opt-name', genre.tag);
        const count = el('span', 'genre-opt-count', streams.toLocaleString('en'), el('small', '', ' plays'));
        const check = el('span', 'genre-opt-check');
        check.setAttribute('aria-hidden', 'true');
        check.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-6.5"/></svg>';
        option.append(avatar, name, count, check);
        option.onclick = () => {
            closeGenreMenu(true);
            genreOnPick?.(i);
        };
        return option;
    }));
    positionGenreMenu();
    genreOverlay.inert = false;
    genreOverlay.setAttribute('aria-hidden', 'false');
    genreOverlay.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    const selectedOpt = genreList.children[current];
    if (selectedOpt) {
        selectedOpt.scrollIntoView({ block: 'nearest' });
        selectedOpt.focus({ preventScroll: true });
    }
}

function genreExplorer(genres, tracks) {
    let selectedIndex = 0;
    const trigger = el('button', 'genre-choice');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', 'genre-listbox');
    trigger.setAttribute('aria-label', 'Explore a genre');
    const avatarWrap = el('span', 'genre-choice-avatar');
    const nameEl = el('span', 'genre-choice-name');
    const countEl = el('span', 'genre-choice-count');
    const chevron = el('span', 'genre-choice-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = '<svg viewBox="0 0 12 8"><path d="M1.5 1.75L6 6.25l4.5-4.5"/></svg>';
    trigger.append(avatarWrap, nameEl, countEl, chevron);

    const detail = el('div', 'genre-detail');
    function updateTrigger() {
        const { genre, streams, previewArtists } = genres[selectedIndex];
        const image = previewArtists.find(p => p.artist?.image)?.artist.image;
        avatarWrap.replaceChildren(image ? picture(small(image), '') : el('span', 'fallback', genre.tag[0]?.toUpperCase() || '#'));
        nameEl.textContent = genre.tag;
        countEl.textContent = streams.toLocaleString('en') + ' plays';
        trigger.setAttribute('aria-label', `Explore a genre: ${genre.tag}, ${streams.toLocaleString('en')} plays`);
    }
    function explore(animate = true) {
        updateTrigger();
        const { previewArtists } = genres[selectedIndex];
        const ids = new Set(previewArtists.map(({ artist }) => artist.id));
        const songs = tracks.filter(({ track }) => track.artists.some(a => ids.has(a.id))).slice(0, 3);
        const artists = el('div', 'genre-artists');
        previewArtists.slice(0, 4).forEach(({ artist }, i) => {
            const item = el('div', '', el('b', '', artist.name));
            item.style.setProperty('--i', i);
            if (artist.image) item.prepend(picture(small(artist.image), ''));
            artists.append(item);
        });
        const list = el('div', 'genre-tracks', el('small', '', 'songs by these artists in my top 100'));
        songs.forEach(({ track }, i) => {
            const text = el('div', '', el('b', '', track.name), el('small', '', track.artists.map(a => a.name).join(', ')));
            text.style.setProperty('--i', i);
            const cover = track.albums?.[0]?.image;
            if (cover) text.prepend(picture(small(cover), ''));
            list.append(text);
        });
        if (!songs.length) list.replaceChildren(el('small', '', 'no tracks in my top 100'));
        detail.replaceChildren(artists, list);
        if (animate && !calm.matches) {
            avatarWrap.animate?.([{ transform: 'scale(.72)', opacity: .4 }, { transform: 'scale(1)', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
        }
        const image = previewArtists.find(p => p.artist.image)?.artist.image;
        const slide = document.getElementById('genres');
        const bg = slide?.querySelector('.slide-bg');
        if (image) {
            if (slide) slide.dataset.artwork = small(image);
            if (bg) paintBackground(bg, small(image));
        } else if (slide) {
            delete slide.dataset.artwork;
        }
    }
    const open = () => openGenreMenu(trigger, genres, selectedIndex, idx => {
        if (idx === selectedIndex) return;
        selectedIndex = idx;
        explore(true);
    });
    trigger.onclick = () => {
        if (genreOverlay?.classList.contains('open') && genreTrigger === trigger) closeGenreMenu(true);
        else open();
    };
    trigger.onkeydown = e => {
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            open();
        }
    };
    explore(false);
    return el('div', 'genre-explorer', trigger, detail);
}

const historyToggle = document.getElementById('history-toggle');
const historyPanel = document.getElementById('history-panel');
const historyList = document.getElementById('history-list');
let plays = [];

function renderHistory() {
    const rows = new Map([...historyList.children].map(row => [row.dataset.key, row]));
    const visiblePlays = historyPanel.classList.contains('expanded') ? plays : plays.slice(0, 3);
    visiblePlays.forEach(({ track, endTime }, index) => {
        const key = track.id + '/' + endTime;
        let row = rows.get(key);
        if (!row) {
            const cover = track.albums?.[0]?.image;
            const art = coverAction(track) || el('span', 'cover-action');
            if (cover) art.append(picture(small(cover), ''));
            const info = el('div', '', el('b', '', track.name), el('small', '', track.artists.map(a => a.name).join(', ')));
            const time = el('time');
            time.dateTime = endTime;
            time.title = new Date(endTime).toLocaleString();
            row = el('li', '', art, info, time);
            row.dataset.key = key;
        }
        rows.delete(key);
        row.style.setProperty('--i', Math.min(index, 8));
        row.lastElementChild.textContent = ago(endTime, true);
        if (historyList.children[index] !== row) historyList.insertBefore(row, historyList.children[index] || null);
    });
    for (const row of rows.values()) {
        stopPreviewWithin(row);
        row.remove();
    }
}

function setHistoryOpen(open) {
    historyToggle.setAttribute('aria-expanded', open);
    historyToggle.textContent = open ? 'show less' : 'view all';
    historyPanel.classList.toggle('expanded', open);
    renderHistory();
    historyList.scrollTop = 0;
}
historyToggle.onclick = () => {
    historyToggle.focus({ preventScroll: true });
    setHistoryOpen(!historyPanel.classList.contains('expanded'));
};
music.addEventListener('keydown', event => {
    if (!event.defaultPrevented && event.key === 'Escape' && active === np && historyPanel.classList.contains('expanded')) {
        event.preventDefault();
        setHistoryOpen(false);
        historyToggle.focus({ preventScroll: true });
    }
});

function showHistory(items) {
    plays = items.filter(item => item.track?.name && item.track.artists?.length && Number.isFinite(Date.parse(item.endTime))).slice(0, 20);
    document.getElementById('np-history').hidden = !plays.length;
    historyToggle.hidden = plays.length <= 3;
    if (plays.length <= 3) setHistoryOpen(false);
    else renderHistory();
}

const statsCache = new Map();
function hasCoreStats({ totals, songs, artists }) {
    return Boolean(totals?.count && songs.length && artists.length);
}

async function loadStats(range) {
    if (statsCache.has(range)) return statsCache.get(range);
    const get = async path => {
        const res = await fetchWithTimeout(`https://api.stats.fm/api/v1/users/ssoggytacoman/${path}range=${range}`, {}, 10000);
        if (!res.ok) throw new Error('stats.fm returned ' + res.status);
        return (await res.json()).items;
    };
    const [totals, songs, artists, genres] = await Promise.allSettled([get('streams/stats?'), get('top/tracks?limit=100&'), get('top/artists?limit=5&'), get('top/genres?limit=20&')]);
    const data = {
        failed: totals.status === 'rejected' || songs.status === 'rejected' || artists.status === 'rejected',
        genresFailed: genres.status === 'rejected',
        totals: totals.value,
        genres: Array.isArray(genres.value) ? genres.value.filter(g =>
            g?.genre?.tag && Number.isFinite(g.streams) && Array.isArray(g.previewArtists) &&
            g.previewArtists.length && g.previewArtists.every(p => p?.artist?.name)
        ) : [],
        tracks: songs.value || [],
        artists: (artists.value || []).slice(0, 5).map(({ artist, streams }) => ({ name: artist.name, image: artist.image, streams })),
        songs: (songs.value || []).slice(0, 5).map(({ track, streams }) => ({
            name: track.name, by: track.artists.map(a => a.name).join(', '), image: track.albums?.[0]?.image, streams, track
        }))
    };
    // A missing genre response should be retried on the next visit to this range.
    if (Array.isArray(genres.value) && hasCoreStats(data)) statsCache.set(range, data);
    return data;
}

function renderStats(id, title, image, content) {
    const slide = document.getElementById(id);
    let body = slide.querySelector('.slide-body');
    if (!body) {
        body = el('span', 'slide-body', statsHeading(title, id));
        slide.append(body);
    }
    if (id !== 'weeks') {
        if (image) slide.dataset.artwork = small(image);
        else delete slide.dataset.artwork;
        // Hidden slides keep their artwork URL, but don't decode or paint it
        // until the visitor actually brings the slide into view.
        if (slide === active || !image) syncArtwork(slide);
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
        stopPreviewWithin(previous);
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
    showSlide(slide, true);
}

const periodStatus = el('span', 'period-status');
periodStatus.setAttribute('role', 'status');
music.append(periodStatus);

async function changePeriod(range, initial = false) {
    // Store the token on the function so rapid calls supersede older renders.
    const mine = (changePeriod.request || 0) + 1;
    changePeriod.request = mine;
    closeGenreMenu(true);
    periodStatus.textContent = '';
    slides.setAttribute('aria-busy', 'true');
    try {
        const data = await loadStats(range);
        if (mine !== changePeriod.request) return;
        if (!initial && (data.failed || data.genresFailed)) throw new Error('Incomplete period');
        const { totals, songs, artists, genres, tracks } = data;
        selected = range;
        if (totals) {
            const { count = 0, playedMs, cardinality } = totals;
            const values = [playedMs?.sum / 36e5 || 0, count, cardinality?.tracks || 0, cardinality?.artists || 0].map(Math.round);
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
        else showSlide(document.getElementById('top-songs'), false);
        if (artists.length) {
            const rows = topList(artists);
            renderStats('top-artists', 'top 5 artists', artists[0].image, rows);
            if (totals?.count) Promise.resolve(mixArtists(rows)).catch(() => {});
        } else showSlide(document.getElementById('top-artists'), false);
        if (genres.length) {
            renderStats('genres', 'genres', genres[0].previewArtists[0].artist.image, genreExplorer(genres, tracks));
        } else showSlide(document.getElementById('genres'), false);
    } catch {
        if (mine === changePeriod.request && !initial) periodStatus.textContent = "couldn’t load " + periods[range] + ", try again";
    } finally {
        if (mine === changePeriod.request) slides.removeAttribute('aria-busy');
    }
}

music.classList.add('loading');
Promise.allSettled([changePeriod(selected, true), updateNowPlaying()]).then(() => music.classList.remove('loading'));
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateNowPlaying().catch(() => {});
});
