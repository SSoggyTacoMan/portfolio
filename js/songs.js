import { coverAction, smallArtwork, stopPreviewWithin } from './previews.js?v=45';
import { calm, el } from './shared.js';
import { cleanText } from './doodle.js';
import { fetchWithTimeout } from './timeout.js?v=2';

const MIN_LETTERS = 2;
const CACHE_SIZE = 40;
// Apple allows about 20 searches a minute, so stop just before that.
const CALLS = 18;
const MINUTE = 60000;

const httpsUrl = url => typeof url === 'string' && url.startsWith('https://') ? url : null;
const artworkAt = (url, size) => url.replace(/\/\d+x\d+bb(?=[.-])/, `/${size}x${size}bb`);

// Apple's search results, reduced to the same fields our own API returns.
export function toSongs(data) {
    if (!Array.isArray(data?.results)) throw new Error('Unexpected search answer');
    const songs = new Map();
    for (const item of data.results) {
        if (item?.kind !== 'song' || !Number.isSafeInteger(item.trackId) || !item.trackName || !item.artistName) continue;
        const artwork = httpsUrl(item.artworkUrl100);
        if (songs.has(item.trackId)) continue;
        songs.set(item.trackId, {
            trackId: item.trackId,
            title: String(item.trackName),
            artist: String(item.artistName),
            artwork: artwork && artworkAt(artwork, 600),
            previewUrl: httpsUrl(item.previewUrl),
            url: httpsUrl(item.trackViewUrl)
        });
    }
    return [...songs.values()];
}

// The shape the shared preview player expects. There is no `id` on purpose:
// the player would look an Apple id up on stats.fm and play some other song.
export function previewTrack(song) {
    return {
        name: song.title,
        artists: [{ name: song.artist }],
        // The player only knows how to shrink 768px artwork for its dock.
        albums: [{ image: song.artwork ? artworkAt(song.artwork, 768) : '' }],
        appleMusicPreview: song.previewUrl,
        externalIds: { appleMusic: [String(song.trackId)] }
    };
}

async function loadJson(url, signal) {
    const res = await fetchWithTimeout(url, { signal }, 8000);
    if (!res.ok) throw Object.assign(new Error('Search failed'), { status: res.status });
    return res.json();
}

// Only the newest search may answer. An older one resolves as { stale: true }.
export function createSearch({ load = loadJson, now = Date.now, online = () => navigator.onLine !== false } = {}) {
    const cache = new Map();
    let calls = [];
    let current = null;
    let blockedUntil = 0;
    let strikes = 0;

    function waitTime() {
        const time = now();
        calls = calls.filter(call => time - call < MINUTE);
        const full = calls.length >= CALLS ? calls[0] + MINUTE - time : 0;
        return Math.max(0, full, blockedUntil - time);
    }
    function cancel() {
        current?.abort();
        current = null;
    }
    async function find(term) {
        cancel();
        const key = term.toLowerCase();
        if (cache.has(key)) return { songs: cache.get(key) };
        const wait = waitTime();
        if (wait) return { error: 'busy', wait };

        const mine = current = new AbortController();
        calls.push(now());
        try {
            // Adding media=music makes Apple send iPhones to the Music app instead.
            const query = new URLSearchParams({ term, entity: 'song', limit: 6 });
            const songs = toSongs(await load(`https://itunes.apple.com/search?${query}`, mine.signal));
            if (mine !== current) return { stale: true };
            strikes = 0;
            cache.set(key, songs);
            if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
            return { songs };
        } catch (err) {
            if (mine !== current) return { stale: true };
            if (err?.status === 403 || err?.status === 429) {
                const pause = Math.min(MINUTE, 10000 * 2 ** strikes++);
                blockedUntil = now() + pause;
                return { error: 'busy', wait: pause };
            }
            return { error: online() ? 'down' : 'offline' };
        }
    }
    return { find, cancel };
}

const SEARCH_ERRORS = {
    busy: 'apple needs a breather, trying again in a few seconds',
    offline: "you're offline rn, try again when you're back",
    down: "apple didn't answer, wanna try again?"
};

export function sendError(status, online = true) {
    if (!online) return "you're offline rn. your song is still here, try again in a bit";
    if (status === 429) return "that's enough songs for today, come back tomorrow :)";
    if (status === 502) return "couldn't check that song with apple, try again in a bit";
    if (status === 503) return "suggestions are taking a nap rn, try again later";
    if (status === 400 || status === 404) return "that song didn't work, maybe pick another one?";
    return "that didn't send, try again?";
}

function coverImage(song, lazy = false) {
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    if (lazy) img.loading = 'lazy';
    // The box behind it has a music note for covers that are missing.
    img.onerror = () => { img.hidden = true; };
    if (song.artwork) img.src = smallArtwork(artworkAt(song.artwork, 768));
    else img.hidden = true;
    return img;
}

// Play button when there is a preview, otherwise a link to the song.
function coverButton(song, lazy) {
    let action = song.previewUrl ? coverAction(previewTrack(song)) : null;
    if (!action) {
        action = el(song.url ? 'a' : 'span', 'cover-action');
        if (song.url) {
            action.href = song.url;
            action.target = '_blank';
            action.rel = 'noopener noreferrer';
            action.title = `Open ${song.title} on Apple Music`;
            action.setAttribute('aria-label', action.title);
            const badge = el('span', 'cover-badge');
            badge.setAttribute('aria-hidden', 'true');
            badge.innerHTML = '<svg class="icon-link" viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg>';
            action.append(badge);
        }
    }
    action.prepend(coverImage(song, lazy));
    return action;
}

const SPRING = 'cubic-bezier(.22, 1, .36, 1)';
const running = new Set();
function play(node, frames, options) {
    if (calm.matches) return Promise.resolve();
    const anim = node.animate(frames, { duration: 320, easing: SPRING, fill: 'backwards', ...options });
    running.add(anim);
    return anim.finished.catch(() => {}).finally(() => running.delete(anim));
}

function setup(box) {
    const $ = id => document.getElementById(id);
    const stage = $('song-stage');
    const searchView = $('song-search');
    const title = $('songs-title');
    const field = $('song-field');
    const input = $('song-query');
    const clear = $('song-clear');
    const pop = $('song-pop');
    const glow = $('song-glow');
    const list = $('song-results');
    const shimmer = $('song-shimmer');
    const note = $('song-note');
    const form = $('song-pick');
    const coverBox = $('song-cover');
    const sendButton = $('song-send');
    const sendFill = sendButton.querySelector('.song-send-fill');
    const sendLabel = sendButton.querySelector('span');
    const change = $('song-change');
    const errorLine = $('song-error');
    const sentView = $('song-sent');
    const status = $('song-status');
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)');

    calm.addEventListener('change', () => {
        if (calm.matches) for (const anim of [...running]) anim.finish();
    });

    // ---- the three views that share one spot ----

    let view = searchView;
    let heightAnim = null;
    const leaving = new Map();

    // Glides to the new height; everything below the stage follows along.
    function resize(mutate) {
        const from = stage.getBoundingClientRect().height;
        heightAnim?.cancel();
        mutate();
        const to = stage.getBoundingClientRect().height;
        if (calm.matches || Math.abs(from - to) < 1) return;
        heightAnim = stage.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 380, easing: SPRING });
        running.add(heightAnim);
        const mine = heightAnim;
        mine.onfinish = mine.oncancel = () => running.delete(mine);
    }

    function show(next) {
        if (next === view) return;
        const old = view;
        view = next;
        leaving.get(next)?.();
        resize(() => {
            old.classList.add('is-leaving');
            old.inert = true;
            next.hidden = false;
        });
        let fade = null;
        const done = () => {
            leaving.delete(old);
            running.delete(fade);
            if (fade) fade.onfinish = null;
            fade?.cancel();
            old.classList.remove('is-leaving');
            old.inert = false;
            old.hidden = view !== old;
        };
        if (calm.matches) return done();
        fade = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' });
        fade.onfinish = done;
        running.add(fade);
        leaving.set(old, done);
    }

    // ---- searching ----

    const search = createSearch();
    let songs = [];
    let active = -1;
    let typing = 0;
    let retry = 0;
    let popAnim = null;
    let asked = '';
    const term = () => cleanText(input.value, 100);
    const isLoading = () => field.classList.contains('is-loading');
    const isOpen = () => !pop.hidden && !pop.inert;

    function fitPop() {
        if (pop.hidden) return;
        // Stay above the phone keyboard, which the layout viewport ignores.
        const seen = window.visualViewport;
        // The player sits on top of the page too. offsetTop ignores its slide in.
        const dock = document.querySelector('.preview-dock.open');
        const bottom = Math.min(seen ? seen.offsetTop + seen.height : innerHeight, dock ? dock.offsetTop : Infinity);
        const room = bottom - field.getBoundingClientRect().bottom - 20;
        pop.style.setProperty('--room', Math.max(190, room) + 'px');
    }

    function openPop() {
        input.setAttribute('aria-expanded', String(!list.hidden && songs.length > 0));
        if (isOpen()) return;
        popAnim?.cancel();
        pop.hidden = false;
        pop.inert = false;
        box.classList.add('is-searching');
        fitPop();
        void play(pop, [
            { opacity: 0, transform: 'translateY(-8px) scale(.98)' },
            { opacity: 1, transform: 'none' }
        ], { duration: 240 });
    }

    function closePop() {
        clearTimeout(retry);
        setActive(-1);
        input.setAttribute('aria-expanded', 'false');
        if (!isOpen()) return;
        pop.inert = true;
        const done = () => {
            popAnim = null;
            pop.hidden = true;
            box.classList.remove('is-searching');
        };
        if (calm.matches) return done();
        popAnim = pop.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 130, easing: 'ease-in' });
        popAnim.onfinish = done;
    }

    function setActive(index, scroll = false) {
        const before = active;
        list.children[active]?.setAttribute('aria-selected', 'false');
        active = index;
        const row = list.children[index];
        glow.classList.toggle('on', Boolean(row));
        if (!row) {
            input.removeAttribute('aria-activedescendant');
            return;
        }
        row.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', row.id);
        // The highlight glides between rows, but shows up in place.
        if (before < 0) glow.style.transition = 'none';
        glow.style.transform = `translateY(${row.offsetTop}px)`;
        if (before < 0) {
            void glow.offsetWidth;
            glow.style.transition = '';
        }
        if (scroll) row.scrollIntoView({ block: 'nearest' });
    }

    function showList(found) {
        songs = found;
        list.replaceChildren(...songs.map((song, i) => {
            const cover = el('span', 'song-thumb', coverImage(song));
            const row = el('li', '', cover, el('span', 'song-text', el('b', '', song.title), el('span', '', song.artist)));
            row.id = 'song-option-' + i;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', 'false');
            row.addEventListener('pointermove', e => {
                if (e.pointerType === 'mouse' && active !== i) setActive(i);
            });
            row.addEventListener('click', () => pick(song, cover));
            return row;
        }));
        pop.scrollTop = 0;
        [...list.children].forEach((row, i) => {
            void play(row, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: i * 32 });
        });
    }

    // Exactly one of: results, shimmer or a message.
    function showPart(part) {
        list.hidden = part !== list;
        shimmer.hidden = part !== shimmer;
        note.hidden = part !== note;
        openPop();
    }

    function showNote(text, canRetry) {
        songs = [];
        list.replaceChildren();
        note.querySelector('p').textContent = text;
        note.querySelector('button').hidden = !canRetry;
        showPart(note);
        status.textContent = text;
    }

    function forget() {
        clearTimeout(typing);
        clearTimeout(retry);
        search.cancel();
        asked = '';
        songs = [];
        field.classList.remove('is-loading');
    }

    async function run() {
        clearTimeout(typing);
        clearTimeout(retry);
        const wanted = term();
        if ([...wanted].length < MIN_LETTERS) return;
        asked = wanted;
        field.classList.add('is-loading');
        setActive(-1);
        // Old results stay, dimmed, until the new ones are here.
        if (!songs.length) showPart(shimmer);
        const result = await search.find(wanted);
        if (result.stale || asked !== wanted) return;
        field.classList.remove('is-loading');
        if (view !== searchView) return;
        if (result.error) {
            asked = '';
            showNote(SEARCH_ERRORS[result.error], result.error !== 'busy');
            if (result.error === 'busy') retry = setTimeout(run, result.wait + 250);
        } else if (!result.songs.length) {
            showNote(`couldn't find "${wanted}", try the artist too?`, false);
        } else {
            setActive(-1);
            showList(result.songs);
            showPart(list);
            status.textContent = `${songs.length} ${songs.length === 1 ? 'song' : 'songs'} found`;
        }
    }

    function reset() {
        input.value = '';
        clear.hidden = true;
        forget();
        closePop();
        status.textContent = '';
    }

    input.addEventListener('input', () => {
        clear.hidden = !input.value;
        clearTimeout(typing);
        clearTimeout(retry);
        setActive(-1);
        const wanted = term();
        if ([...wanted].length < MIN_LETTERS) {
            forget();
            closePop();
            return;
        }
        if (wanted === asked) {
            // Typed back to the same words, e.g. after a trailing space.
            if (!isLoading()) openPop();
            return;
        }
        // Whatever is still on its way is for older words.
        search.cancel();
        asked = '';
        field.classList.add('is-loading');
        typing = setTimeout(run, 250);
    });

    function reopen() {
        if (view !== searchView || isOpen() || [...term()].length < MIN_LETTERS) return;
        if (songs.length && asked === term()) {
            showList(songs);
            showPart(list);
        }
        else void run();
    }
    input.addEventListener('click', reopen);

    input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen()) return reopen();
            if (!songs.length) return;
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive(active < 0 ? (step > 0 ? 0 : songs.length - 1) : (active + step + songs.length) % songs.length, true);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (isOpen() && active >= 0) return pick(songs[active], list.children[active].querySelector('.song-thumb'));
            if (isOpen() && songs.length && asked === term() && !isLoading()) return setActive(0, true);
            if (!isOpen() || asked !== term()) void run();
        } else if (e.key === 'Escape') {
            if (!isOpen() && !input.value) return;
            // Handled here, so the preview player stays open.
            e.preventDefault();
            if (isOpen()) {
                forgetPending();
                closePop();
            } else reset();
        }
    });
    function forgetPending() {
        if (isLoading()) forget();
    }

    // Clicking in the popover must not take focus (and the keyboard) away.
    pop.addEventListener('mousedown', e => e.preventDefault());
    list.addEventListener('pointerleave', () => setActive(-1));
    note.querySelector('button').addEventListener('click', () => {
        input.focus({ preventScroll: true });
        void run();
    });
    clear.addEventListener('click', () => {
        reset();
        input.focus({ preventScroll: true });
    });
    field.addEventListener('focusout', e => {
        // A null target is the window losing focus or a tap on empty space.
        if (e.relatedTarget && !field.contains(e.relatedTarget)) leaveSearch();
    });
    document.addEventListener('pointerdown', e => {
        if (isOpen() && !field.contains(e.target)) leaveSearch();
    });
    function leaveSearch() {
        forgetPending();
        closePop();
    }
    window.visualViewport?.addEventListener('resize', fitPop);
    addEventListener('resize', fitPop);

    // ---- the picked song ----

    let picked = null;
    let sending = false;
    let back = 0;

    function pick(song, thumb) {
        const from = thumb?.getBoundingClientRect();
        clearTimeout(typing);
        search.cancel();
        // Picked from the older results while newer ones were loading.
        if (isLoading()) asked = '';
        field.classList.remove('is-loading');
        picked = song;
        $('song-name').textContent = song.title;
        $('song-artist').textContent = song.artist;
        form.setAttribute('aria-label', `Send ${song.title} by ${song.artist}`);
        errorLine.textContent = '';
        const disc = el('span', 'song-disc', coverImage(song));
        disc.setAttribute('aria-hidden', 'true');
        coverBox.replaceChildren(coverButton(song), disc);
        status.textContent = `Picked ${song.title} by ${song.artist}`;

        if (thumb) thumb.style.visibility = 'hidden';
        closePop();
        show(form);
        // On a phone the keyboard would cover the card, so leave the fields alone.
        (finePointer.matches ? form.elements.name : form).focus({ preventScroll: true });

        if (from?.width) {
            const to = coverBox.getBoundingClientRect();
            void play(coverBox, [
                { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
                { transform: 'none' }
            ], { duration: 520, easing: 'cubic-bezier(.3, 1.12, .4, 1)' });
        }
        [form.querySelector('.song-about'), change, ...form.querySelectorAll('.song-input'), sendButton].forEach((part, i) => {
            void play(part, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 90 + i * 35 });
        });
    }

    function backToSearch() {
        stopPreviewWithin(coverBox);
        picked = null;
        show(searchView);
    }

    change.addEventListener('click', () => {
        if (sending) return;
        backToSearch();
        input.focus({ preventScroll: true });
        reopen();
    });
    form.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented || sending || e.isComposing) return;
        e.preventDefault();
        change.click();
    });

    let fillAnim = null;
    function setSending(on) {
        sending = on;
        form.classList.toggle('is-sending', on);
        form.setAttribute('aria-busy', String(on));
        // aria-disabled keeps the focus where it is, unlike disabled.
        for (const button of [sendButton, change]) button.setAttribute('aria-disabled', String(on));
        for (const name of ['name', 'note']) form.elements[name].readOnly = on;
        sendLabel.textContent = on ? 'sending' : 'send it';
        fillAnim?.cancel();
        // Nobody knows how long it takes: run most of the way, then wait.
        fillAnim = on && !calm.matches ? sendFill.animate(
            [{ transform: 'scaleX(0)' }, { transform: 'scaleX(.55)', offset: .12 }, { transform: 'scaleX(.9)' }],
            { duration: 7000, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'both' }
        ) : null;
    }

    async function post() {
        let status = 0;
        try {
            const res = await fetchWithTimeout('/api/songs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    trackId: picked.trackId,
                    name: cleanText(form.elements.name.value, 24),
                    note: cleanText(form.elements.note.value, 140),
                    website: form.elements.website.value
                })
            }, 15000);
            if (res.ok) return '';
            status = res.status;
        } catch {}
        return sendError(status, navigator.onLine !== false);
    }

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (sending || !picked) return;
        stopPreviewWithin(coverBox);
        if (errorLine.textContent) resize(() => { errorLine.textContent = ''; });
        setSending(true);
        status.textContent = 'Sending';
        const problem = await post();
        if (problem) {
            setSending(false);
            status.textContent = '';
            resize(() => { errorLine.textContent = problem; });
            void play(sendButton, [0, -5, 4, -2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 300, easing: 'ease-out' });
            return;
        }
        await celebrate();
    });

    // The cover turns into a record, spins up and rolls out of the card.
    async function celebrate() {
        if (!calm.matches) {
            fillAnim?.cancel();
            fillAnim = sendFill.animate([{ transform: 'scaleX(.9)' }, { transform: 'scaleX(1)' }], { duration: 140, fill: 'both' });
            const [cover, disc] = coverBox.children;
            const away = Math.min(340, form.clientWidth - coverBox.clientWidth);
            const keep = { fill: 'both' };
            void play(cover, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, ...keep });
            void play(form.querySelector('.song-about'), [{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 260, ...keep });
            void play(form.querySelector('.song-inputs'), [{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 300, ...keep });
            void play(change, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, ...keep });
            await play(disc, [
                { opacity: 0, transform: 'translateX(0) rotate(0)', easing: 'ease-out' },
                { opacity: 1, transform: 'translateX(0) rotate(40deg)', offset: .2, easing: 'cubic-bezier(.5, 0, .7, .4)' },
                { opacity: 1, transform: `translateX(${away * .6}px) rotate(430deg)`, offset: .8, easing: 'linear' },
                { opacity: 0, transform: `translateX(${away}px) rotate(600deg)` }
            ], { duration: 980, easing: 'linear', ...keep });
        }
        show(sentView);
        sentView.focus({ preventScroll: true });
        status.textContent = "Sent! Thanks, i'll give it a listen.";
        setSending(false);
        form.elements.note.value = '';
        picked = null;
        reset();
        status.textContent = "Sent! Thanks, i'll give it a listen.";
        // Undo the filled animations once the form is out of sight.
        setTimeout(() => { for (const anim of form.getAnimations?.({ subtree: true }) ?? []) anim.cancel(); }, 200);

        const [tick, words] = sentView.children;
        void play(tick, [{ opacity: 0, transform: 'scale(.5) rotate(-20deg)' }, { opacity: 1, transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.22, 1.32, .36, 1)' });
        void play(tick.querySelector('path'), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 340, delay: 160 });
        void play(words, [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 80 });
        clearTimeout(back);
        back = setTimeout(() => {
            const hadFocus = sentView.contains(document.activeElement);
            show(searchView);
            void play(searchView, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 340 });
            // Only follow with the focus if nobody moved it in the meantime.
            if (hadFocus) title.focus({ preventScroll: true });
        }, 3600);
    }

    // ---- what maaren liked ----

    const liked = $('song-liked');
    const row = $('song-row');
    const empty = $('song-empty');
    const again = empty.querySelector('button');
    const nudges = $('song-nudges');
    let visible = false;

    function paintEdges() {
        const max = row.scrollWidth - row.clientWidth;
        const atStart = row.scrollLeft < 4;
        const atEnd = row.scrollLeft > max - 4;
        row.classList.toggle('more-before', !atStart);
        row.classList.toggle('more-after', !atEnd);
        nudges.hidden = max < 4 || row.getAttribute('aria-busy') === 'true';
        nudges.children[0].disabled = atStart;
        nudges.children[1].disabled = atEnd;
    }

    function slideIn() {
        row.classList.remove('is-waiting');
        [...row.children].slice(0, 6).forEach((tile, i) => {
            void play(tile, [{ opacity: 0, transform: 'translateX(44px)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: i * 65 });
        });
    }

    function showEmpty(text, canRetry) {
        row.hidden = true;
        empty.hidden = false;
        empty.querySelector('p').textContent = text;
        again.hidden = !canRetry;
        void play(empty, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    }

    async function loadLiked() {
        try {
            const res = await fetchWithTimeout('/api/songs', {}, 10000);
            if (!res.ok) throw new Error(String(res.status));
            const data = await res.json();
            const items = data.songs.filter(song => song?.title && song.artist);
            row.setAttribute('aria-busy', 'false');
            if (!items.length) return showEmpty('nothing here yet. send me something good and it might end up here', false);
            row.replaceChildren(...items.map(song => {
                const words = el('span', 'song-text', el('b', '', song.title), el('span', '', song.artist));
                words.title = `${song.title} by ${song.artist}`;
                if (song.name) words.append(el('small', '', `from ${song.name}`));
                const safe = { ...song, artwork: httpsUrl(song.artwork), previewUrl: httpsUrl(song.previewUrl), url: httpsUrl(song.url) };
                return el('li', 'song-tile', el('span', 'song-cover', coverButton(safe, true)), words);
            }));
            paintEdges();
            // Save the entrance for when someone is there to see it.
            if (visible || calm.matches) slideIn();
            else row.classList.add('is-waiting');
        } catch {
            showEmpty("couldn't load these rn", true);
        }
    }

    again.addEventListener('click', async () => {
        const focused = document.activeElement === again;
        again.hidden = true;
        empty.hidden = true;
        row.hidden = false;
        status.textContent = 'looking again...';
        await loadLiked();
        status.textContent = empty.hidden ? '' : empty.querySelector('p').textContent;
        // The button was hidden, so the focus has to go somewhere close by.
        // Safari can still call it focused until the next frame.
        if (!focused || ![document.body, again].includes(document.activeElement)) return;
        const target = empty.hidden ? row.querySelector('.cover-action') : again.hidden ? title : again;
        target?.focus({ preventScroll: true });
    });
    row.addEventListener('scroll', paintEdges, { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(paintEdges).observe(row);
    [...nudges.children].forEach((button, i) => button.addEventListener('click', () => {
        row.scrollBy({ left: (i ? 1 : -1) * row.clientWidth * .8, behavior: calm.matches ? 'auto' : 'smooth' });
    }));

    if (typeof IntersectionObserver === 'undefined') {
        visible = true;
        void loadLiked();
        return;
    }
    const near = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        near.disconnect();
        void loadLiked();
    }, { rootMargin: '300px 0px' });
    near.observe(liked);
    const seen = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        seen.disconnect();
        visible = true;
        if (row.classList.contains('is-waiting')) slideIn();
    }, { threshold: .3 });
    seen.observe(liked);
}

const songBox = document.getElementById('songs');
if (songBox) setup(songBox);
