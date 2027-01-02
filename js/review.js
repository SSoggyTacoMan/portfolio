import { calm, el, rollTo } from './shared.js';
import { fetchWithTimeout } from './timeout.js?v=2';
import { cleanStrokes, strokePath, noteStyle, INKS, WIDTH, HEIGHT } from './doodle.js';
import { coverAction, stopPreviewWithin } from './previews.js?v=45';

const UNDO_MS = 5000;
const KINDS = ['doodles', 'songs'];
const SHOWN_SONGS = 12; // the same number as in api/songs.mjs

/* Plain logic, tested in tests/review.test.mjs */

const monthDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
export function timeAgo(when, now = Date.now()) {
    const time = new Date(when).getTime();
    if (!Number.isFinite(time)) return '';
    const minutes = Math.floor((now - time) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return minutes + 'm ago';
    if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago';
    if (minutes < 10080) return Math.floor(minutes / 1440) + 'd ago';
    return monthDay.format(time).toLowerCase();
}

// What the lists look like once every unfinished action has gone through.
export function applyActions(items, actions) {
    const result = new Map(items.map(item => [item.id, item]));
    for (const { id, type } of actions) {
        if (!result.has(id)) continue;
        if (type === 'delete') result.delete(id);
        else result.set(id, { ...result.get(id), status: type === 'approve' ? 'approved' : 'pending' });
    }
    const newest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);
    const list = [...result.values()].sort(newest);
    return {
        waiting: list.filter(item => item.status !== 'approved'),
        live: list.filter(item => item.status === 'approved')
    };
}

// A refresh only brings the newest live items. Older ones that were already
// loaded stay, together with the place where the next page starts.
export function keepOlder(old, fresh, oldNext, freshNext) {
    if (!freshNext) return { items: fresh, next: null };
    const time = item => Date.parse(item.createdAt);
    const oldest = Math.min(...fresh.filter(item => item.status === 'approved').map(time));
    const known = new Set(fresh.map(item => item.id));
    const older = old.filter(item => item.status === 'approved' && !known.has(item.id) && time(item) <= oldest);
    return older.length ? { items: [...fresh, ...older], next: oldNext } : { items: fresh, next: freshNext };
}

// The item an arrow key lands on. Boxes are in page order.
export function neighbour(boxes, index, key) {
    if (!boxes.length) return -1;
    if (index < 0) return 0;
    if (key === 'ArrowLeft') return Math.max(0, index - 1);
    if (key === 'ArrowRight') return Math.min(boxes.length - 1, index + 1);
    const from = boxes[index];
    const down = key === 'ArrowDown';
    let best = index;
    let score = Infinity;
    boxes.forEach((box, i) => {
        const gap = down ? box.top - from.top : from.top - box.top;
        if (gap < 4) return;
        // The nearest row always wins, then the closest column in it.
        const distance = gap * 1000 + Math.abs(box.left + box.width / 2 - from.left - from.width / 2);
        if (distance < score) [best, score] = [i, distance];
    });
    return best;
}

const REASONS = {
    wrong_password: "nope, that's not it",
    limit: 'too many tries, give it a bit',
    offline: "you're offline right now",
    signed_out: 'you got signed out, sign in again',
    missing: 'that one is already gone'
};
export const reason = code => REASONS[code] || "the guestbook isn't answering, try again in a sec";

// Actions show up right away and are sent in the background. Deletes wait a
// little first so they can be undone. Only one request runs per item at a time.
export function createActions({ send, done, failed, wait = UNDO_MS }) {
    let list = [];
    let version = 0;
    let busy = 0;

    const drop = action => {
        clearTimeout(action.timer);
        list = list.filter(other => other !== action);
        action.finish();
    };

    async function start(action) {
        if (action.sent || !list.includes(action)) return;
        action.sent = true;
        clearTimeout(action.timer);
        busy++;
        version++;
        const code = await send(action);
        busy--;
        version++;
        // Signing out clears the list, and its answers no longer matter.
        if (!list.includes(action)) return;
        drop(action);
        // Deleting something that is already gone is fine.
        if (code && !(code === 'missing' && action.type === 'delete')) failed(action, code);
        else done(action);
    }

    return {
        get list() { return list; },
        get busy() { return busy; },
        get version() { return version; },
        get undoable() { return list.filter(action => action.type === 'delete' && !action.sent); },
        add(id, type, extra) {
            const before = list.findLast(action => action.id === id);
            const action = { ...extra, id, type, sent: false };
            action.finished = new Promise(resolve => { action.finish = resolve; });
            list = [...list, action];
            const go = () => before ? before.finished.then(() => start(action)) : start(action);
            if (type === 'delete') {
                action.until = Date.now() + wait;
                action.timer = setTimeout(go, wait);
            } else {
                go();
            }
            return action;
        },
        undo() {
            const action = this.undoable.at(-1);
            if (action) drop(action);
            return action;
        },
        // Sends everything now, for when the page is about to go away.
        flush() {
            const all = list;
            all.forEach(start);
            return Promise.all(all.map(action => action.finished));
        },
        clear() {
            list.forEach(drop);
        }
    };
}

/* Requests */

async function request(body, query = '') {
    try {
        const res = await fetchWithTimeout('/api/review' + query, body ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            // Lets the request finish when the page is closed.
            keepalive: true
        } : { cache: 'no-store' }, 15000);
        const data = await res.json().catch(() => null);
        if (res.ok && data) return { data };
        return { code: data?.error || (res.status === 401 ? 'signed_out' : 'unavailable') };
    } catch {
        return { code: navigator.onLine === false ? 'offline' : 'unavailable' };
    }
}

/* Pieces of the page */

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...children) {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    node.append(...children);
    return node;
}

const ICONS = {
    approve: 'M5 12.5l4.5 4.5L19 7.5',
    delete: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5',
    hide: 'M4 4l16 16M9.5 5.8A9.6 9.6 0 0 1 12 5.5c5.5 0 9 6.5 9 6.5a16 16 0 0 1-2.6 3.3M6.3 7.3A15.6 15.6 0 0 0 3 12s3.5 6.5 9 6.5a9 9 0 0 0 4.6-1.3M10 10a2.9 2.9 0 0 0 4 4',
    like: 'M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.5-8 10.2-8 10.2z'
};
const icon = name => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));

const nameOf = item => item.name || 'someone';
const titleOf = (kind, item) => kind === 'songs' ? item.title : nameOf(item) + "'s doodle";

function sheet(strokes, paper, label) {
    const art = svg('svg', label ? { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', 'aria-label': label } : { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, 'aria-hidden': 'true' });
    for (const { c, p } of strokes) art.append(svg('path', { d: strokePath(p), stroke: INKS[c][1] }));
    const note = el('div', 'review-paper', art);
    note.style.background = paper;
    return note;
}

function whenLine(item) {
    const time = el('time');
    const date = new Date(item.createdAt);
    if (Number.isFinite(date.getTime())) {
        time.dateTime = date.toISOString();
        time.title = date.toLocaleString();
    }
    return time;
}

function actButton(type, text, label, press) {
    const shape = text === 'like' ? 'like' : type;
    const button = el('button', 'review-act is-' + type, icon(shape), el('span', '', text));
    button.type = 'button';
    button.title = text;
    button.setAttribute('aria-label', label);
    button.onclick = event => press(type, event);
    return button;
}

function actions(kind, item, live, press) {
    const title = titleOf(kind, item);
    const first = live
        ? actButton('hide', 'hide', `hide ${title}`, press)
        : actButton('approve', kind === 'songs' ? 'like' : 'approve', `${kind === 'songs' ? 'like' : 'approve'} ${title}`, press);
    return el('div', 'review-acts', first, actButton('delete', 'delete', `delete ${title}`, press));
}

function doodleCard(item, live, press) {
    const { paper, tilt } = noteStyle(item.id);
    const note = sheet(cleanStrokes(item.strokes) || [], paper, titleOf('doodles', item));
    note.style.setProperty('--tilt', (live ? tilt / 2 : tilt * 0.6).toFixed(2) + 'deg');
    const who = el('p', 'review-who', el('b', '', nameOf(item)), whenLine(item));
    return el('li', 'review-card review-doodle' + (live ? ' is-live' : ''), note, who, actions('doodles', item, live, press));
}

const smallCover = url => String(url || '').replace('600x600bb', '200x200bb');
function songCard(item, live, press) {
    // The same shape stats.fm uses, without its id, so the player asks Apple instead.
    const track = {
        name: item.title,
        artists: [{ name: item.artist }],
        albums: [{ image: smallCover(item.artwork) }],
        appleMusicPreview: item.previewUrl,
        externalIds: { appleMusic: item.trackId ? [String(item.trackId)] : [] }
    };
    const cover = coverAction(track) || el('span', 'cover-action');
    cover.classList.add('review-cover');
    if (item.artwork) {
        const img = el('img');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => img.remove();
        img.src = smallCover(item.artwork);
        cover.append(img);
    }
    const info = el('div', 'review-song-info',
        el('b', '', item.title), el('span', '', item.artist),
        el('p', 'review-who', el('span', '', 'from ' + nameOf(item)), whenLine(item)));
    const card = el('li', 'review-card review-song' + (live ? ' is-live' : ''), cover, info);
    if (item.note) card.append(el('p', 'review-said', item.note));
    card.append(actions('songs', item, live, press));
    return card;
}

const SMILE = [
    { c: 0, p: [150, 105, 150, 132] },
    { c: 0, p: [250, 105, 250, 132] },
    { c: 0, p: [118, 172, 138, 205, 170, 226, 204, 231, 240, 222, 268, 200, 284, 168] }
];
function emptyState(kind) {
    const note = sheet(SMILE, kind === 'songs' ? '#dcecff' : '#fff0b8');
    note.style.setProperty('--tilt', '-3deg');
    return el('div', 'review-empty', note,
        el('p', '', el('b', '', 'all caught up'), kind === 'songs' ? 'no new songs to listen to' : 'no new doodles to look at'));
}

/* The page */

function startPage() {
    const find = selector => document.querySelector(selector);
    const heading = find('.review-head h1');
    const signOut = find('#sign-out');
    const login = find('.review-login');
    const password = find('#password');
    const loginMessage = find('#login-message');
    const loginButton = login.querySelector('button');
    const status = find('#review-status');
    const undoToast = find('#undo');
    const oopsToast = find('#oops');
    const EASE = 'cubic-bezier(.22, 1, .36, 1)';
    const SPRING = 'cubic-bezier(.22, 1.32, .36, 1)';

    let data = null;
    let current = 'doodles';
    let more = {}; // kind -> whether more is waiting than was loaded
    let next = {}; // kind -> where the next page of live items starts
    let again = false;
    let loading = false;
    let failures = 0;
    let session = 0;
    let oopsTimer;
    const cards = new Map(); // 'waiting:id' -> { node, kind, item }
    const panels = {};

    for (const kind of KINDS) {
        const section = find('#panel-' + kind);
        const waiting = el('ul', 'review-list for-' + kind);
        const live = el('ul', 'review-list for-' + kind + ' is-live');
        const title = el('h2', '', kind === 'songs' ? 'liked ' : 'on the site ');
        const count = el('span', 'review-count');
        title.append(count);
        const empty = emptyState(kind);
        const hint = el('p', 'review-hint', `the ${SHOWN_SONGS} newest likes are on the site`);
        const older = el('button', 'review-older', 'load more');
        older.type = 'button';
        older.onclick = () => loadOlder(kind);
        section.append(empty, waiting, title, hint, live, older);
        panels[kind] = { section, empty, waiting, live, title, count, hint, older, tab: find('#tab-' + kind) };
    }

    /* Motion */

    const moving = new Set();
    function move(node, frames, options) {
        if (calm.matches || document.hidden || !node.animate) return null;
        const animation = node.animate(frames, { easing: EASE, ...options });
        moving.add(animation);
        animation.finished.catch(() => {}).then(() => moving.delete(animation));
        return animation;
    }
    calm.addEventListener('change', () => {
        if (calm.matches) for (const animation of moving) animation.finish();
    });

    const inView = box => box.bottom > -200 && box.top < innerHeight + 200;
    const pieces = () => {
        const { empty, title, hint, waiting, live, older } = panels[current];
        return [empty, title, hint, older, ...waiting.children, ...live.children].filter(node => node.offsetParent);
    };

    // Changes the lists, then lets everything glide from where it was.
    const glides = new WeakMap();
    const movedAt = new WeakMap();
    function change(mutate) {
        const before = new Map();
        for (const node of pieces()) before.set(node, node.getBoundingClientRect());
        mutate();
        render();
        for (const node of pieces()) {
            glides.get(node)?.cancel();
            glides.delete(node);
        }
        const moves = [];
        for (const node of pieces()) {
            const to = node.getBoundingClientRect();
            const from = before.get(node);
            if (!inView(to) && !(from && inView(from))) continue;
            if (!from) moves.push([node, [{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: SPRING, delay: 90, fill: 'backwards' }]);
            else if (Math.abs(from.left - to.left) + Math.abs(from.top - to.top) > 1) {
                moves.push([node, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 460 }]);
            }
        }
        for (const [node, frames, options] of moves) {
            movedAt.set(node, performance.now());
            const animation = move(node, frames, options);
            if (animation) glides.set(node, animation);
        }
    }
    // Something that only just moved under a thumb was not what it aimed for.
    // This goes by time, because with reduced motion nothing slides.
    const sliding = node => performance.now() - (movedAt.get(node) ?? -Infinity) < 280;

    // The removed card keeps moving as a copy, so the list can close up right away.
    function wave(card, type) {
        if (calm.matches || document.hidden) return;
        const box = card.getBoundingClientRect();
        if (!inView(box) || !box.width) return;
        const ghost = card.cloneNode(true);
        ghost.classList.add('review-ghost');
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        Object.assign(ghost.style, { left: box.left + scrollX + 'px', top: box.top + scrollY + 'px', width: box.width + 'px', height: box.height + 'px' });
        document.body.append(ghost);
        let animation;
        if (type === 'approve') {
            const tick = el('span', 'review-tick', icon('approve'));
            ghost.append(tick);
            move(tick, [{ transform: 'scale(0) rotate(-30deg)' }, { transform: 'none' }], { duration: 300, easing: SPRING });
            animation = move(ghost, [
                { opacity: 1, transform: 'none' },
                { opacity: 1, transform: 'translateY(-14px) scale(1.02)', offset: 0.3 },
                { opacity: 0, transform: 'translateY(-130px) scale(.92) rotate(2deg)' }
            ], { duration: 680, easing: 'cubic-bezier(.4, 0, .3, 1)', fill: 'forwards' });
        } else if (type === 'delete') {
            animation = move(ghost, [
                { opacity: 1, transform: 'none', easing: 'ease-in' },
                { opacity: 1, transform: 'scale(.86, .7) rotate(-4deg) skewX(7deg)', offset: 0.3 },
                { opacity: 0.9, transform: 'scale(.46, .4) rotate(7deg) skewX(-9deg)', offset: 0.62 },
                { opacity: 0, transform: 'translateY(40px) scale(.1) rotate(-14deg)' }
            ], { duration: 420, easing: 'linear', fill: 'forwards' });
        } else {
            animation = move(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], { duration: 220, fill: 'forwards' });
        }
        if (animation) animation.finished.catch(() => {}).then(() => ghost.remove());
        else ghost.remove();
    }

    /* Lists */

    const say = text => { status.textContent = text; };

    function fill(kind, section, items, live, seen) {
        items.forEach((item, index) => {
            const key = section + ':' + item.id;
            seen.add(key);
            let card = cards.get(key);
            if (!card) {
                const press = (type, event) => act(key, type, event);
                const node = (kind === 'songs' ? songCard : doodleCard)(item, live, press);
                node.tabIndex = -1;
                card = { node, kind, item };
                cards.set(key, card);
            }
            card.item = item;
            card.node.querySelector('time').textContent = timeAgo(item.createdAt);
            const list = panels[kind][section];
            if (list.children[index] !== card.node) list.insertBefore(card.node, list.children[index] || null);
        });
    }

    function render(animate = true) {
        const seen = new Set();
        const views = {};
        for (const kind of KINDS) {
            const view = views[kind] = applyActions(data?.[kind] || [], queue.list);
            // Drop the old ones first, so the rest are not moved around for nothing.
            for (const [key, card] of cards) {
                if (card.kind !== kind) continue;
                const [section, id] = [key.slice(0, key.indexOf(':')), card.item.id];
                if (view[section].some(item => item.id === id)) continue;
                stopPreviewWithin(card.node);
                card.node.remove();
                cards.delete(key);
            }
            fill(kind, 'waiting', view.waiting, false, seen);
            fill(kind, 'live', view.live, true, seen);
            const { empty, waiting, live, title, count, hint, older, tab } = panels[kind];
            empty.hidden = view.waiting.length > 0 || Boolean(more[kind]);
            waiting.hidden = !view.waiting.length;
            title.hidden = live.hidden = !view.live.length;
            count.textContent = view.live.length + (next[kind] ? '+' : '');
            hint.hidden = kind !== 'songs' || (view.live.length <= SHOWN_SONGS && !next[kind]);
            older.hidden = !next[kind];
            const badge = tab.querySelector('.review-count');
            if (badge.dataset.value !== String(view.waiting.length)) rollTo(badge, view.waiting.length, undefined, animate);
            badge.classList.toggle('is-zero', !view.waiting.length);
        }
        return views;
    }

    function act(key, type, event) {
        const card = cards.get(key);
        if (!card || sliding(card.node)) return;
        const { node, kind, item } = card;
        const focused = node.contains(document.activeElement);
        const next = node.nextElementSibling || node.previousElementSibling;
        stopPreviewWithin(node);
        wave(node, type);
        change(() => queue.add(item.id, type, { kind, title: titleOf(kind, item) }));
        if (focused) {
            const target = next?.isConnected ? next : panels[kind].tab;
            // A mouse or finger stays where it is, only the keyboard needs to follow along.
            target.focus({ preventScroll: event?.detail > 0 });
        }
        const left = panels[kind].waiting.children.length;
        if (type === 'delete') say(`deleted ${titleOf(kind, item)}, undo with z`);
        else if (type === 'hide') say('hidden again');
        else say(`${kind === 'songs' ? 'liked' : 'approved'}, ${left} left`);
        showUndo();
    }

    const queue = createActions({
        async send({ id, type }) {
            const mine = session;
            // Too late to undo this one.
            showUndo();
            const { code } = await request({ action: type, id });
            if (code === 'signed_out' && mine === session) signedOut(reason(code));
            return code;
        },
        done({ id, type, kind }) {
            const list = data[kind];
            if (type === 'delete') data[kind] = list.filter(item => item.id !== id);
            else data[kind] = list.map(item => item.id === id ? { ...item, status: type === 'approve' ? 'approved' : 'pending' } : item);
            settle();
        },
        failed({ id, title, kind }, code) {
            failures++;
            change(() => {
                if (code === 'missing') data[kind] = data[kind].filter(item => item.id !== id);
            });
            const text = code === 'missing' ? reason(code) : `${title} didn't save. ${reason(code)}`;
            oops(text);
            const card = cards.get('waiting:' + id) || cards.get('live:' + id);
            if (card) {
                glides.get(card.node)?.finish();
                move(card.node, shakeFrames(5), { duration: 420, delay: 60, easing: 'ease-in-out' });
            }
            settle();
        }
    });
    const shakeFrames = by => [0, -by, by, -by * 0.6, by * 0.6, 0].map(x => ({ transform: `translateX(${x}px)` }));

    /* Toasts */

    let undoShown = null;
    let undoBar = null;
    function showUndo() {
        const waiting = queue.undoable;
        const latest = waiting.at(-1);
        // Keep the button from vanishing under the keyboard focus.
        if (!latest && undoToast.contains(document.activeElement)) panels[current].tab.focus({ preventScroll: true });
        undoToast.hidden = !latest;
        if (!latest) {
            undoShown = null;
            return;
        }
        const more = waiting.length - 1;
        undoToast.firstElementChild.textContent = `deleted ${latest.title}` + (more ? ` +${more} more` : '');
        if (latest === undoShown) return;
        undoShown = latest;
        undoBar?.cancel();
        const left = Math.max(0, latest.until - Date.now());
        undoBar = move(undoToast.querySelector('i'), [{ transform: `scaleX(${left / UNDO_MS})` }, { transform: 'scaleX(0)' }], { duration: left, easing: 'linear', fill: 'forwards' });
    }
    function undo() {
        let back;
        change(() => { back = queue.undo(); });
        if (!back) return;
        say(`${back.title} is back`);
        const card = cards.get('waiting:' + back.id) || cards.get('live:' + back.id);
        const fromKeyboard = undoToast.contains(document.activeElement) && undoToast.querySelector(':focus-visible');
        showUndo();
        if (fromKeyboard && card && !undoShown) card.node.focus();
    }
    undoToast.querySelector('button').onclick = undo;

    function oops(text) {
        oopsToast.firstElementChild.textContent = text;
        oopsToast.hidden = false;
        say(text);
        clearTimeout(oopsTimer);
        oopsTimer = setTimeout(() => { oopsToast.hidden = true; }, 6000);
    }

    /* Signing in and out */

    function show(view) {
        if (document.body.dataset.view === view) return;
        document.body.dataset.view = view;
        for (const part of document.querySelectorAll('[data-for]')) {
            part.hidden = part.dataset.for !== view;
            if (!part.hidden) move(part, [{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
        }
        signOut.hidden = view !== 'desk';
    }

    function signedOut(message = '') {
        session++;
        queue.clear();
        data = null;
        more = {};
        next = {};
        again = false;
        render(false);
        for (const ghost of document.querySelectorAll('.review-ghost')) ghost.remove();
        showUndo();
        oopsToast.hidden = true;
        show('login');
        loginMessage.textContent = message;
        password.focus({ preventScroll: true });
    }

    async function load() {
        // Without data this is a new sign in, which old requests should not hold up.
        if (loading || (data && queue.busy)) {
            again = true;
            return;
        }
        loading = true;
        again = false;
        const mine = session;
        const { version } = queue;
        const { data: fresh, code } = await request();
        loading = false;
        if (mine !== session) {
            if (again) load();
            return;
        }
        if (code === 'signed_out') {
            signedOut(data ? reason(code) : '');
            return;
        }
        if (code) {
            if (data) oops(`couldn't refresh. ${reason(code)}`);
            else {
                find('#down-message').textContent = reason(code);
                show('down');
            }
            return;
        }
        // Something was saved while this was on its way, so it may be out of date.
        if (data && version !== queue.version) {
            again = true;
            settle();
            return;
        }
        const items = {};
        const places = {};
        for (const kind of KINDS) {
            const kept = keepOlder(data?.[kind] || [], fresh[kind] || [], next[kind], fresh.next?.[kind]);
            items[kind] = kept.items;
            places[kind] = kept.next;
        }
        const apply = () => {
            data = items;
            next = places;
            more = fresh.more || {};
        };
        if (data) {
            change(apply);
            return;
        }
        apply();
        const views = render(false);
        pick(!views.doodles.waiting.length && views.songs.waiting.length ? 'songs' : 'doodles', false);
        show('desk');
        heading.focus({ preventScroll: true });
    }
    async function loadOlder(kind) {
        const { older, live } = panels[kind];
        if (older.ariaDisabled === 'true') return;
        older.ariaDisabled = 'true';
        const mine = session;
        const before = next[kind];
        const { data: page, code } = await request(null, `?kind=${kind}&before=${encodeURIComponent(before)}`);
        older.ariaDisabled = null;
        if (mine !== session) return;
        if (code === 'signed_out') return signedOut(reason(code));
        if (code) return oops(`couldn't load more. ${reason(code)}`);
        // A refresh got here first and knows better where to continue.
        if (next[kind] !== before) return;
        const known = new Set(data[kind].map(item => item.id));
        const added = page.items.filter(item => !known.has(item.id));
        const focused = document.activeElement === older;
        data[kind] = [...data[kind], ...added];
        next[kind] = page.next;
        render();
        say(`${added.length} more loaded`);
        if (focused && older.hidden) (cards.get('live:' + added[0]?.id)?.node || live.lastElementChild || panels[kind].tab).focus({ preventScroll: true });
    }

    // Runs after every saved action.
    function settle() {
        // Everything that was loaded is done, so get the ones that did not fit.
        if (data && KINDS.some(kind => more[kind] && !applyActions(data[kind], queue.list).waiting.length)) again = true;
        if (again && !queue.busy && data) load();
    }

    let signingIn = false;
    login.onsubmit = async event => {
        event.preventDefault();
        if (signingIn) return;
        signingIn = true;
        loginMessage.textContent = '';
        password.removeAttribute('aria-invalid');
        loginButton.textContent = 'checking';
        login.setAttribute('aria-busy', 'true');
        const { code } = await request({ action: 'login', password: password.value });
        if (!code) {
            session++;
            password.value = '';
            await load();
        } else {
            loginMessage.textContent = reason(code);
            if (code === 'wrong_password') {
                password.setAttribute('aria-invalid', 'true');
                password.select();
                move(password.parentElement, shakeFrames(9), { duration: 420, easing: 'ease-in-out' });
            }
        }
        signingIn = false;
        loginButton.textContent = 'let me in';
        login.removeAttribute('aria-busy');
    };
    password.oninput = () => {
        password.removeAttribute('aria-invalid');
        loginMessage.textContent = '';
    };

    signOut.onclick = async () => {
        if (signOut.disabled) return;
        signOut.disabled = true;
        const mine = session;
        const before = failures;
        const sent = queue.flush();
        showUndo();
        await sent;
        // A failed delete should be seen, not hidden behind the password form.
        if (mine === session && failures > before) {
            signOut.disabled = false;
            return;
        }
        const { code } = mine === session ? await request({ action: 'logout' }) : {};
        signOut.disabled = false;
        if (mine !== session) return;
        if (code && code !== 'signed_out') oops(`still signed in. ${reason(code)}`);
        else signedOut();
    };
    find('#try-again').onclick = async event => {
        const button = event.currentTarget;
        button.disabled = true;
        await load();
        button.disabled = false;
    };

    /* Tabs */

    function pick(kind, focus = true) {
        const from = KINDS.indexOf(current);
        const to = KINDS.indexOf(kind);
        current = kind;
        find('#key-approve').textContent = kind === 'songs' ? 'like' : 'approve';
        for (const name of KINDS) {
            const { section, tab } = panels[name];
            const active = name === kind;
            section.hidden = !active;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
        }
        if (focus) panels[kind].tab.focus({ preventScroll: true });
        if (from === to) return;
        stopPreviewWithin(panels[KINDS[from]].section);
        scrollTo({ top: 0, behavior: 'instant' });
        move(panels[kind].section, [{ opacity: 0, transform: `translateX(${(to - from) * 24}px)` }, { opacity: 1, transform: 'none' }], { duration: 320 });
    }
    for (const kind of KINDS) {
        panels[kind].tab.onclick = () => pick(kind);
        panels[kind].tab.onkeydown = event => {
            const index = { ArrowLeft: 0, Home: 0, ArrowRight: 1, End: 1 }[event.key];
            if (index === undefined) return;
            event.preventDefault();
            pick(KINDS[index]);
        };
    }

    /* Keyboard */

    document.addEventListener('keydown', event => {
        if (!data || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const { target, key } = event;
        if (target.closest?.('input, textarea, select, [contenteditable], [role=tablist], .preview-dock')) return;
        const { waiting, live } = panels[current];
        const nodes = [...waiting.children, ...live.children];
        const index = nodes.findIndex(node => node.contains(document.activeElement));
        if (key.startsWith('Arrow') && nodes.length) {
            event.preventDefault();
            const boxes = nodes.map(node => ({ left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth }));
            const node = nodes[neighbour(boxes, index, key)];
            node.focus({ preventScroll: true });
            node.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'instant' : 'smooth' });
            return;
        }
        // Holding a key down should never clear the whole list.
        if (event.repeat) return;
        if (key === 'z') undo();
        if (key !== 'a' && key !== 'd') return;
        if (index < 0) {
            // Show what it would do first, the next press does it.
            nodes[0]?.focus();
            return;
        }
        const found = [...cards].find(([, card]) => card.node === nodes[index]);
        if (key === 'a' && found[0].startsWith('live:')) return;
        act(found[0], key === 'a' ? 'approve' : 'delete');
    });

    /* Coming and going */

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && data) load();
    });
    addEventListener('pagehide', () => {
        queue.flush();
        showUndo();
    });
    addEventListener('pageshow', event => {
        if (event.persisted && data) load();
    });
    load();
}

if (document.querySelector('.review-desk')) startPage();
