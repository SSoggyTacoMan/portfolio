import { calm } from './shared.js';

const player = new Audio();
const previewCache = new Map();
let active = null;
let activeHost = null;
let activeTrack = null;
let activePaused = false;
let progressBar = null;
let progressAnims = [];
let attempt = 0;
let fadeToken = 0;
let fadeFrame = 0;
let scrubbing = false;
let lastTimeText = '';
let artworkAnims = [];

let dock = null;
let dockBg, dockArt, dockSong, dockArtist, dockStatusText, dockTime, dockToggle, dockRingFill, dockScrub, dockScrubFill, dockThumbPos;

const BUTTON_BADGE = `
<svg class="progress-ring" viewBox="0 0 48 48" aria-hidden="true">
    <circle class="ring-track" cx="24" cy="24" r="22" pathLength="1"/>
    <circle class="ring-fill" cx="24" cy="24" r="22" pathLength="1"/>
</svg>
<svg class="icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13l10.5-6.5z"/></svg>
<svg class="icon-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5.5" width="4" height="13" rx="1.4"/><rect x="13.5" y="5.5" width="4" height="13" rx="1.4"/></svg>
<span class="icon-eq" aria-hidden="true"><i></i><i></i><i></i></span>
<svg class="icon-spin" viewBox="0 0 24 24" aria-hidden="true"><circle class="spin-track" cx="12" cy="12" r="8.5"/><circle class="spin-arc" cx="12" cy="12" r="8.5"/></svg>
<svg class="icon-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8l8 8M16 8l-8 8"/></svg>`;

const LINK_BADGE = `<svg class="icon-link" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>`;

const DOCK_HTML = `
<img class="dock-bg" alt="" aria-hidden="true">
<div class="dock-scrim" aria-hidden="true"></div>
<div class="dock-inner">
    <div class="dock-art-wrap">
        <img class="dock-art" alt="">
        <span class="dock-art-dot" aria-hidden="true"></span>
    </div>
    <div class="dock-meta">
        <span class="dock-status">
            <span class="dock-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
            <svg class="dock-status-spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/></svg>
            <span class="dock-status-text">preview</span>
            <span class="dock-time">0:00</span>
        </span>
        <div class="dock-titles">
            <b class="dock-song"></b>
            <small class="dock-artist"></small>
        </div>
    </div>
    <button type="button" class="dock-toggle" aria-label="Pause preview">
        <svg class="dock-ring" viewBox="0 0 44 44" aria-hidden="true">
            <circle class="ring-track" cx="22" cy="22" r="19.5" pathLength="1"/>
            <circle class="ring-fill" cx="22" cy="22" r="19.5" pathLength="1"/>
        </svg>
        <svg class="dock-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5.5" width="4" height="13" rx="1.4"/><rect x="13.5" y="5.5" width="4" height="13" rx="1.4"/></svg>
        <svg class="dock-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13l10.5-6.5z"/></svg>
    </button>
    <button type="button" class="dock-close" aria-label="Close preview">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>
    </button>
</div>
<div class="dock-scrub" role="slider" tabindex="0" aria-label="Preview position" aria-valuemin="0" aria-valuemax="30" aria-valuenow="0">
    <span class="dock-scrub-track">
        <i class="dock-scrub-fill"></i>
        <span class="dock-scrub-thumb-pos"><span class="dock-scrub-thumb"></span></span>
    </span>
</div>`;

const fmtTime = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

function ensureDock() {
    if (dock) return dock;
    if (!document.body?.append) return null;
    dock = document.createElement('aside');
    dock.id = 'preview-dock';
    dock.className = 'preview-dock';
    dock.setAttribute('aria-label', 'Song preview player');
    dock.setAttribute('aria-hidden', 'true');
    dock.inert = true;
    dock.innerHTML = DOCK_HTML;
    document.body.append(dock);

    dockBg = dock.querySelector('.dock-bg');
    dockArt = dock.querySelector('.dock-art');
    dockSong = dock.querySelector('.dock-song');
    dockArtist = dock.querySelector('.dock-artist');
    dockStatusText = dock.querySelector('.dock-status-text');
    dockTime = dock.querySelector('.dock-time');
    dockToggle = dock.querySelector('.dock-toggle');
    dockRingFill = dock.querySelector('.dock-ring .ring-fill');
    dockScrub = dock.querySelector('.dock-scrub');
    dockScrubFill = dock.querySelector('.dock-scrub-fill');
    dockThumbPos = dock.querySelector('.dock-scrub-thumb-pos');

    dockToggle.onclick = () => {
        if (!active) return;
        if (activePaused) void resumeActive();
        else pauseActive();
    };
    dock.querySelector('.dock-close').onclick = () => stop(true);

    const seekTo = clientX => {
        const dur = player.duration;
        if (!Number.isFinite(dur) || dur <= 0) return;
        const rect = dockScrub.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        player.currentTime = ratio * dur;
        setProgressInstant(ratio, dur);
    };
    dockScrub.addEventListener('pointerdown', e => {
        if (!active || dock.dataset.state === 'loading' || !Number.isFinite(player.duration) || player.duration <= 0) return;
        scrubbing = true;
        dock.classList.add('is-scrubbing');
        dockScrub.setPointerCapture?.(e.pointerId);
        seekTo(e.clientX);
    });
    dockScrub.addEventListener('pointermove', e => {
        if (scrubbing) seekTo(e.clientX);
    });
    const endScrub = () => {
        if (!scrubbing) return;
        scrubbing = false;
        dock.classList.remove('is-scrubbing');
        syncProgress();
    };
    dockScrub.addEventListener('pointerup', endScrub);
    dockScrub.addEventListener('pointercancel', endScrub);
    dockScrub.addEventListener('keydown', e => {
        const dur = player.duration;
        if (!active || dock.dataset.state === 'loading' || !Number.isFinite(dur) || dur <= 0) return;
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            player.currentTime = e.key === 'Home' ? 0 : e.key === 'End' ? dur :
                Math.min(dur, Math.max(0, player.currentTime + (e.key === 'ArrowRight' ? 2 : -2)));
            syncProgress();
        }
    });

    // Swipe down on the dock pill to dismiss cleanly on mobile
    let swipe = null;
    dock.addEventListener('touchstart', e => {
        if (e.touches.length !== 1 || dockScrub.contains(e.target)) return;
        swipe = { y: e.touches[0].clientY, t: performance.now(), dy: 0 };
        dock.style.transition = 'none';
    }, { passive: true });
    dock.addEventListener('touchmove', e => {
        if (!swipe) return;
        const dy = Math.max(0, e.touches[0].clientY - swipe.y);
        swipe.dy = dy;
        dock.style.transform = `translateX(-50%) translateY(${dy}px) scale(${1 - Math.min(0.08, dy / 900)})`;
        dock.style.opacity = String(Math.max(0.15, 1 - dy / 190));
    }, { passive: true });
    const endSwipe = () => {
        if (!swipe) return;
        const { dy, t } = swipe;
        const velocity = dy / Math.max(1, performance.now() - t);
        swipe = null;
        dock.style.transition = '';
        dock.style.transform = '';
        dock.style.opacity = '';
        if (dy > 48 || velocity > 0.45) stop(true);
    };
    dock.addEventListener('touchend', endSwipe, { passive: true });
    dock.addEventListener('touchcancel', endSwipe, { passive: true });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && dock?.classList.contains('open')) stop(true);
    });
    return dock;
}

function showDock(track, state) {
    if (!ensureDock()) return;
    const cover = track?.albums?.[0]?.image || '';
    const changed = activeTrack?.id !== track?.id || dockSong.textContent !== (track?.name || '');
    activeTrack = track;
    if (changed) {
        for (const anim of artworkAnims) anim.cancel();
        artworkAnims = [];
        setProgressInstant(0);
        dockSong.textContent = track?.name || '';
        dockArtist.textContent = (track?.artists || []).map(a => a.name).join(', ');
        if (cover) {
            dockArt.hidden = false;
            dockBg.hidden = false;
            if (dockArt.src !== cover) dockArt.src = cover;
            if (dockBg.src !== cover) dockBg.src = cover;
        } else {
            dockArt.hidden = true;
            dockBg.hidden = true;
        }
        if (!calm.matches && dock.classList.contains('open')) {
            artworkAnims = [
                dockSong.parentElement.animate?.(
                    [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
                    { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' }
                ),
                dockArt.parentElement.animate?.(
                    [{ transform: 'scale(.94)', opacity: 0.3 }, { transform: 'scale(1)', opacity: 1 }],
                    { duration: 400, easing: 'cubic-bezier(.22,1,.36,1)' }
                )
            ].filter(Boolean);
        }
    }
    dock.dataset.state = state;
    dockStatusText.textContent = state === 'loading' ? 'loading' : state === 'paused' ? 'paused' : 'preview';
    dockToggle.setAttribute('aria-label', state === 'paused' ? 'Resume preview' : 'Pause preview');
    dockToggle.disabled = state === 'loading';
    if (!dock.classList.contains('open')) {
        dock.inert = false;
        dock.setAttribute('aria-hidden', 'false');
        dock.classList.add('open');
    }
    updateTimeReadout();
}

function hideDock() {
    if (!dock) return;
    dock.classList.remove('open', 'is-scrubbing');
    dock.inert = true;
    dock.setAttribute('aria-hidden', 'true');
    dock.style.transform = '';
    dock.style.opacity = '';
    dock.style.transition = '';
    activeTrack = null;
    lastTimeText = '';
}

function updateTimeReadout() {
    if (!dockTime) return;
    const loading = dock?.dataset.state === 'loading';
    const dur = loading ? 0 : player.duration;
    const cur = loading ? 0 : player.currentTime || 0;
    const text = Number.isFinite(dur) && dur > 0 ? `${fmtTime(cur)} / ${fmtTime(dur)}` : fmtTime(cur);
    dockScrub?.setAttribute('aria-disabled', String(loading));
    dockScrub?.setAttribute('aria-valuetext', `${fmtTime(cur)} of ${fmtTime(dur)}`);
    if (text !== lastTimeText) {
        lastTimeText = text;
        dockTime.textContent = text;
    }
    if (dockScrub) {
        dockScrub.setAttribute('aria-valuemax', String(Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 30));
        dockScrub.setAttribute('aria-valuenow', String(Math.round(cur)));
    }
}

function setProgressInstant(ratio, dur) {
    for (const anim of progressAnims) anim.cancel();
    progressAnims = [];
    const clamped = Math.min(1, Math.max(0, ratio));
    const ring = active?.querySelector?.('.ring-fill');
    if (ring?.style) ring.style.strokeDashoffset = String(1 - clamped);
    if (dockRingFill?.style) dockRingFill.style.strokeDashoffset = String(1 - clamped);
    if (dockScrubFill?.style) dockScrubFill.style.transform = `scaleX(${clamped})`;
    if (dockThumbPos?.style) dockThumbPos.style.transform = `translateX(${clamped * 100}%)`;
    const fill = progressBar?.firstElementChild;
    if (fill?.style) fill.style.transform = `scaleX(${clamped})`;
    if (Number.isFinite(dur) && dur > 0) updateTimeReadout();
}

function setVolume(value) {
    try { player.volume = Math.min(1, Math.max(0, value)); } catch {}
}

function cancelFade() {
    fadeToken++;
    if (fadeFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(fadeFrame);
    fadeFrame = 0;
}

function fadeVolume(to, duration, onDone) {
    cancelFade();
    if (typeof requestAnimationFrame !== 'function' || document.hidden || duration <= 0) {
        setVolume(to);
        onDone?.();
        return;
    }
    let from = to > 0 ? 0 : 1;
    try { from = Number.isFinite(player.volume) ? player.volume : from; } catch {}
    if (Math.abs(from - to) < 0.01) {
        setVolume(to);
        onDone?.();
        return;
    }
    const mine = fadeToken;
    const start = performance.now();
    const step = now => {
        if (mine !== fadeToken) return;
        const t = Math.min(1, (now - start) / duration);
        const eased = to > from ? 1 - (1 - t) * (1 - t) : t * t;
        setVolume(from + (to - from) * eased);
        if (t < 1) {
            fadeFrame = requestAnimationFrame(step);
        } else {
            fadeFrame = 0;
            onDone?.();
        }
    };
    fadeFrame = requestAnimationFrame(step);
}

function clearProgress() {
    for (const anim of progressAnims) anim.cancel();
    progressAnims = [];
    progressBar?.remove();
    progressBar = null;
}

function syncProgress() {
    for (const anim of progressAnims) anim.cancel();
    progressAnims = [];
    if (!active || active.getAttribute('aria-pressed') !== 'true') return;
    const dur = player.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;

    const ratio = Math.min(1, Math.max(0, player.currentTime / dur));
    const remaining = Math.max(0, (dur - player.currentTime) * 1000);
    const animate = !activePaused && !scrubbing && !calm.matches && !document.hidden && remaining > 0;

    const animDash = el => {
        if (!el) return;
        if (animate && el.animate) {
            progressAnims.push(el.animate(
                [{ strokeDashoffset: 1 - ratio }, { strokeDashoffset: 0 }],
                { duration: remaining, fill: 'forwards', easing: 'linear' }
            ));
        } else if (el.style) {
            el.style.strokeDashoffset = String(1 - ratio);
        }
    };
    const animScale = el => {
        if (!el) return;
        if (animate && el.animate) {
            progressAnims.push(el.animate(
                [{ transform: `scaleX(${ratio})` }, { transform: 'scaleX(1)' }],
                { duration: remaining, fill: 'forwards', easing: 'linear' }
            ));
        } else if (el.style) {
            el.style.transform = `scaleX(${ratio})`;
        }
    };

    animDash(active.querySelector?.('.ring-fill'));
    animDash(dockRingFill);
    animScale(dockScrubFill);
    if (dockThumbPos) {
        if (animate && dockThumbPos.animate) {
            progressAnims.push(dockThumbPos.animate(
                [{ transform: `translateX(${ratio * 100}%)` }, { transform: 'translateX(100%)' }],
                { duration: remaining, fill: 'forwards', easing: 'linear' }
            ));
        } else if (dockThumbPos.style) {
            dockThumbPos.style.transform = `translateX(${ratio * 100}%)`;
        }
    }

    if (activeHost?.tagName === 'LI' || activeHost?.classList?.contains('row')) {
        if (!progressBar) {
            progressBar = document.createElement('span');
            progressBar.className = 'preview-track';
            progressBar.setAttribute('aria-hidden', 'true');
            progressBar.append(document.createElement('i'));
            activeHost.prepend?.(progressBar);
        }
        animScale(progressBar.firstElementChild);
    }
    updateTimeReadout();
}

function pauseActive() {
    if (!active || activePaused) return;
    activePaused = true;
    const pausedMine = ++attempt;
    activeHost?.classList?.add('is-paused');
    active.setAttribute('data-paused', 'true');
    if (dock) {
        dock.dataset.state = 'paused';
        dockStatusText.textContent = 'paused';
        dockToggle.setAttribute('aria-label', 'Resume preview');
    }
    syncProgress();
    fadeVolume(0, 120, () => {
        if (pausedMine !== attempt) return;
        player.pause();
        setVolume(1);
    });
}

async function resumeActive() {
    if (!active || !activePaused) return;
    const mine = ++attempt;
    activePaused = false;
    activeHost?.classList?.remove('is-paused');
    active.removeAttribute('data-paused');
    cancelFade();
    setVolume(0);
    if (dock) {
        dock.dataset.state = 'playing';
        dockStatusText.textContent = 'preview';
        dockToggle.setAttribute('aria-label', 'Pause preview');
    }
    try {
        await player.play();
        if (mine !== attempt) return;
        fadeVolume(1, 160);
        syncProgress();
    } catch {
        if (mine === attempt) stop(false);
    }
}

function markPlaying(button, track) {
    activePaused = false;
    activeHost = button.closest?.('#now-playing, #history-list li, .songs .row') || null;
    activeHost?.classList?.remove('is-paused');
    activeHost?.classList?.add('is-previewing');
    button.removeAttribute('aria-busy');
    button.removeAttribute('data-paused');
    button.setAttribute('aria-pressed', 'true');
    showDock(track, 'playing');
    syncProgress();
}

function stop(fade = false, keepDock = false) {
    attempt++;
    activePaused = false;
    scrubbing = false;
    clearProgress();
    const shouldFade = fade && !player.paused && !document.hidden;
    if (shouldFade) {
        const pausedMine = attempt;
        fadeVolume(0, 140, () => {
            if (pausedMine !== attempt) return;
            player.pause();
            setVolume(1);
        });
    } else {
        cancelFade();
        player.pause();
        setVolume(1);
    }
    activeHost?.classList?.remove('is-previewing', 'is-paused');
    activeHost = null;
    if (!keepDock) {
        if (dock?.contains(document.activeElement)) active?.focus?.({ preventScroll: true });
        hideDock();
    }
    if (!active) return;
    active.setAttribute('aria-pressed', 'false');
    active.removeAttribute('aria-busy');
    active.removeAttribute('data-paused');
    active = null;
}

player.onended = () => stop(false);
player.onerror = () => {
    if (active && active.getAttribute('aria-pressed') === 'true') stop(false);
};
for (const event of ['durationchange', 'loadedmetadata', 'playing', 'seeked']) {
    player.addEventListener?.(event, syncProgress);
}
player.addEventListener?.('timeupdate', () => {
    updateTimeReadout();
    if (calm.matches && !scrubbing) syncProgress();
});
calm.addEventListener?.('change', syncProgress);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop(false);
});

const safeUrl = url => typeof url === 'string' && url.startsWith('https://');
const normalize = s => (s || '').toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
function stripParens(s = '') {
    const parts = [];
    let start = 0;
    let open = -1;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (open < 0 && (c === '(' || c === '[')) open = i;
        else if (open >= 0 && (c === ')' || c === ']')) {
            parts.push(s.slice(start, open).trimEnd());
            start = i + 1;
            open = -1;
        }
    }
    return (parts.join('') + s.slice(start)).trim();
}

function trackKey(track) {
    return track.id ?? track.externalIds?.spotify?.[0] ?? `${track.name}\0${track.artists?.[0]?.name || ''}`;
}

function inlineUrls(track) {
    return [...new Set([track.spotifyPreview, track.appleMusicPreview].filter(safeUrl))];
}

function addUnique(list, url, tried) {
    if (safeUrl(url) && !tried.has(url) && !list.includes(url)) list.push(url);
}

async function fetchJson(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout?.(8000) });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
}

function pickItunesMatch(results, track) {
    const nameNorm = normalize(track.name);
    const cleanNorm = normalize(stripParens(track.name));
    const artistsNorm = (track.artists || []).map(a => normalize(a.name)).filter(Boolean);
    const candidates = results.filter(r => safeUrl(r.previewUrl) && (!r.kind || r.kind === 'song'));
    const byArtist = candidates.filter(r => {
        const ra = normalize(r.artistName);
        return ra && artistsNorm.some(a => ra.includes(a) || a.includes(ra));
    });
    const exact = byArtist.find(r => nameNorm && normalize(r.trackName) === nameNorm);
    if (exact) return exact.previewUrl;
    const stripped = byArtist.find(r => cleanNorm && normalize(stripParens(r.trackName)) === cleanNorm);
    return stripped?.previewUrl || null;
}

async function tryPlayUrl(url, mine) {
    cancelFade();
    setVolume(0);
    player.src = url;
    try {
        await player.play();
        if (mine !== attempt) return 'cancelled';
        fadeVolume(1, 180);
        return 'playing';
    } catch (err) {
        if (mine !== attempt) return 'cancelled';
        setVolume(1);
        if (err?.name === 'NotAllowedError') return 'blocked';
        return 'failed';
    }
}

async function tryCandidates(urls, mine, tried, onFound) {
    for (const url of urls) {
        if (tried.has(url)) continue;
        tried.add(url);
        const result = await tryPlayUrl(url, mine);
        if (result === 'playing' || result === 'blocked') {
            onFound(url);
            return result;
        }
        if (result === 'cancelled') return result;
    }
    return 'none';
}

async function playWithFallback(track, action, mine) {
    const key = trackKey(track);
    const tried = new Set();
    const initial = previewCache.get(key) ?? inlineUrls(track);
    const remember = url => previewCache.set(key, [url]);

    const runStep = async urls => {
        const result = await tryCandidates(urls, mine, tried, remember);
        if (result === 'playing') {
            markPlaying(action, track);
            return true;
        }
        if (result === 'cancelled') return true;
        if (result === 'blocked') {
            stop(false);
            action.title = 'Tap again to play preview';
            return true;
        }
        return false;
    };

    if (await runStep(initial)) return;

    let hadError = false;
    const appleIds = [...(track.externalIds?.appleMusic || [])];

    // 1. Full stats.fm track record (often has appleMusicPreview even when stream payloads omit it)
    if (track.id != null) {
        try {
            const { item } = await fetchJson(`https://api.stats.fm/api/v1/tracks/${encodeURIComponent(track.id)}`);
            if (mine !== attempt) return;
            const urls = [];
            addUnique(urls, item?.spotifyPreview, tried);
            addUnique(urls, item?.appleMusicPreview, tried);
            for (const id of item?.externalIds?.appleMusic || []) {
                if (!appleIds.includes(id)) appleIds.push(id);
            }
            if (urls.length && await runStep(urls)) return;
        } catch {
            if (mine !== attempt) return;
            hadError = true;
        }
    }

    // 2. iTunes lookup by Apple Music ID (CORS-enabled)
    if (appleIds.length) {
        try {
            const ids = appleIds.slice(0, 5).map(encodeURIComponent).join(',');
            const { results = [] } = await fetchJson(`https://itunes.apple.com/lookup?id=${ids}&entity=song`);
            if (mine !== attempt) return;
            const urls = [];
            const matched = pickItunesMatch(results, track);
            addUnique(urls, matched, tried);
            for (const r of results) {
                if (!r.kind || r.kind === 'song') addUnique(urls, r.previewUrl, tried);
            }
            if (urls.length && await runStep(urls)) return;
        } catch {
            if (mine !== attempt) return;
            hadError = true;
        }
    }

    // 3. iTunes search by title + primary artist (CORS-enabled)
    const firstArtist = track.artists?.[0]?.name;
    if (track.name && firstArtist) {
        try {
            const term = encodeURIComponent(`${track.name} ${firstArtist}`);
            const { results = [] } = await fetchJson(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=5`);
            if (mine !== attempt) return;
            const matched = pickItunesMatch(results, track);
            const urls = [];
            addUnique(urls, matched, tried);
            if (urls.length && await runStep(urls)) return;
        } catch {
            if (mine !== attempt) return;
            hadError = true;
        }
    }

    if (mine !== attempt) return;
    stop(false);
    if (!hadError) {
        previewCache.set(key, []);
        action.disabled = true;
        action.title = 'Preview unavailable';
        action.setAttribute('aria-label', 'Preview unavailable for ' + track.name);
    } else {
        action.title = 'Preview unavailable right now — try again';
    }
}

function makeBadge(markup) {
    const badge = document.createElement('span');
    badge.className = 'cover-badge';
    badge.setAttribute?.('aria-hidden', 'true');
    badge.innerHTML = markup;
    return badge;
}

export function coverAction(track) {
    const key = trackKey(track);
    const cached = previewCache.get(key);
    const spotifyId = track.externalIds?.spotify?.[0];
    const hasInline = inlineUrls(track).length > 0;
    const canLookup = track.id != null || Boolean(track.externalIds?.appleMusic?.length) || Boolean(track.name && track.artists?.length);
    const unavailable = Array.isArray(cached) && cached.length === 0;

    if ((!hasInline && !canLookup) || (unavailable && spotifyId)) {
        if (!spotifyId) return null;
        const link = document.createElement('a');
        link.className = 'cover-action';
        const label = 'Open ' + track.name + ' on Spotify';
        link.title = label;
        link.setAttribute('aria-label', label);
        link.href = 'https://open.spotify.com/track/' + encodeURIComponent(spotifyId);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.append?.(makeBadge(LINK_BADGE));
        return link;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cover-action';
    button.append?.(makeBadge(BUTTON_BADGE));
    if (unavailable) {
        button.disabled = true;
        button.title = 'Preview unavailable';
        button.setAttribute('aria-label', 'Preview unavailable for ' + track.name);
        return button;
    }

    const label = 'Preview ' + track.name;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => {
        const same = active === button;
        if (same) {
            if (activePaused) void resumeActive();
            else if (button.getAttribute('aria-busy') === 'true') stop(true);
            else pauseActive();
            return;
        }
        stop(false, Boolean(dock?.classList.contains('open')));
        const mine = attempt;
        active = button;
        button.setAttribute('aria-busy', 'true');
        showDock(track, 'loading');
        playWithFallback(track, button, mine).catch(() => {
            if (mine === attempt) stop();
        });
    };
    return button;
}

export function stopPreviewWithin(container) {
    if (active && container.contains(active)) stop(true);
}
