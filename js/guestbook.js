import { calm, el } from './shared.js';
import { fetchWithTimeout } from './timeout.js?v=2';
import { HEIGHT, INKS, MAX_NAME, MAX_NUMBERS, WIDTH, cleanText, noteStyle, strokePath } from './doodle.js';
import {
    addPending, addPoint, cleanDoodles, countNumbers, dateText, hasRoom, loadError, mergePending,
    readDraft, readPending, saveDraft, savePending, sendError, simplify
} from './guestbook-logic.js?v=1';

const SVG = 'http://www.w3.org/2000/svg';
const LINE = 5;
const DRAW_TIME = 900;
const MAX_DRAWN = 40; // strokes that each get their own animation
const SPRING = 'cubic-bezier(.22, 1.32, .36, 1)';
const EASE = 'cubic-bezier(.22, 1, .36, 1)';
// Passed as functions, because just touching blocked storage already throws.
const local = () => localStorage;
const session = () => sessionStorage;

function svgEl(tag, attributes) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
}
const settled = animation => animation.finished.catch(() => {});

/* ---------- Notes ---------- */

function doodleSvg(strokes) {
    const svg = svgEl('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, 'aria-hidden': 'true' });
    for (const { c, p } of strokes) svg.append(svgEl('path', { d: strokePath(p), stroke: INKS[c][1], pathLength: 1 }));
    return svg;
}

// Draws every stroke in order, as if someone is drawing it right now.
function playDoodle(svg, strokes, delay = 0) {
    if (calm.matches) return;
    const paths = [...svg.children];
    for (const path of paths) path.getAnimations().forEach(animation => animation.cancel());
    if (paths.length > MAX_DRAWN) {
        // Too many lines to trace one by one, so they show up in small groups.
        paths.forEach((path, i) => path.animate({ opacity: [0, 1] }, {
            duration: 60, delay: delay + Math.floor(i / paths.length * MAX_DRAWN) * (DRAW_TIME / MAX_DRAWN), fill: 'backwards'
        }));
        return;
    }
    // Long lines take longer, but a dot still needs a moment to be seen.
    const weights = strokes.map(({ p }) => {
        let length = 30;
        for (let i = 2; i < p.length; i += 2) length += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        return length;
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let before = 0;
    paths.forEach((path, i) => {
        const timing = { duration: weights[i] / total * DRAW_TIME, delay: delay + before / total * DRAW_TIME, fill: 'backwards' };
        before += weights[i];
        if (strokes[i].p.length < 4) return path.animate({ opacity: [0, 1] }, timing);
        // Just over 1, or the round cap leaves a dot where the line will start.
        path.animate({ strokeDasharray: ['1 2', '1 2'], strokeDashoffset: [1.03, 0] }, { ...timing, easing: 'ease-in-out' });
    });
}

const byline = item => item.name || 'someone';

function noteCard(item, tag) {
    const { tilt } = noteStyle(item.id);
    const card = el(tag, 'note-card',
        doodleSvg(item.strokes),
        el('span', 'note-name', item.name),
        el('span', Math.abs(Math.round(tilt * 10)) % 3 ? 'note-tape' : 'note-pin')
    );
    if (item.name.length > 13) card.classList.add('long-name');
    if (item.pending) card.append(el('span', 'note-tag', 'waiting for maaren'));
    return card;
}
function dress(note, item) {
    const { paper, tilt } = noteStyle(item.id);
    note.style.setProperty('--paper', paper);
    note.style.setProperty('--tilt', tilt + 'deg');
    return note;
}

/* ---------- The sheet you draw on ---------- */

function createPad(form, stick) {
    const sheet = form.querySelector('.sheet');
    // Finished lines stay on the bottom canvas, so only the moving ones are redrawn.
    const [dry, wet] = sheet.querySelectorAll('canvas');
    const dryInk = dry.getContext('2d'), wetInk = wet.getContext('2d');
    const nameInput = form.elements.name;
    const inks = [...form.elements.ink];
    const undoButton = form.querySelector('.pad-undo');
    const clearButton = form.querySelector('.pad-clear');
    const button = form.querySelector('.stick');
    const label = button.querySelector('span');
    const status = form.querySelector('.pad-status');
    const ruler = svgEl('path', {});

    const draft = readDraft(session);
    let strokes = draft.strokes;
    let ink = draft.ink;
    // What undo takes back: null for a stroke, or the strokes a clear removed.
    let history = strokes.map(() => null);
    let active = null, used = 0, leaving = [], frame = 0;
    let sending = false, penUsed = -Infinity, returning = null;

    function say(text, kind = '') {
        status.textContent = text;
        status.dataset.kind = kind;
    }
    function trace(context, stroke, shown = 1, length = 0) {
        context.strokeStyle = INKS[stroke.c][1];
        context.setLineDash(shown < 1 ? [length * shown, length * 2] : []);
        context.stroke(new Path2D(strokePath(stroke.p)));
    }
    function paintDry() {
        dryInk.clearRect(0, 0, WIDTH, HEIGHT);
        for (const stroke of strokes) trace(dryInk, stroke);
    }
    function paintWet(now) {
        frame = 0;
        wetInk.clearRect(0, 0, WIDTH, HEIGHT);
        leaving = leaving.filter(({ stroke, length, began, lasts }) => {
            const t = (now - began) / lasts;
            if (t >= 1) return false;
            trace(wetInk, stroke, 1 - Math.max(0, t) ** 0.8, length);
            return true;
        });
        if (active) trace(wetInk, active.stroke);
        if (leaving.length) wake();
    }
    function wake() {
        if (!frame) frame = requestAnimationFrame(paintWet);
    }

    function resize() {
        const box = wet.getBoundingClientRect();
        if (!box.width) return;
        const scale = Math.min(devicePixelRatio || 1, 3);
        for (const [canvas, context] of [[dry, dryInk], [wet, wetInk]]) {
            canvas.width = Math.round(wet.offsetWidth * scale);
            canvas.height = Math.round(wet.offsetHeight * scale);
            context.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
            context.lineWidth = LINE;
            context.lineCap = context.lineJoin = 'round';
        }
        paintDry();
        // Resizing wipes the canvas, so put the moving lines back in the same frame.
        cancelAnimationFrame(frame);
        paintWet(performance.now());
    }

    function update(save = true) {
        used = countNumbers(strokes);
        const empty = !strokes.length;
        form.classList.toggle('drawn', !empty || !!active);
        // Not really disabled: that would drop the keyboard focus after the last undo.
        undoButton.setAttribute('aria-disabled', String(!history.length));
        clearButton.setAttribute('aria-disabled', String(empty));
        wet.setAttribute('aria-label', empty ? 'sheet to draw on, empty' : `sheet to draw on, ${strokes.length} ${strokes.length === 1 ? 'line' : 'lines'}`);
        if (save) saveDraft(session, { strokes, name: cleanText(nameInput.value, MAX_NAME), ink });
    }
    function setInk(next) {
        ink = next;
        inks[ink].checked = true;
        const dot = `<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><circle cx='10' cy='10' r='4.5' fill='${INKS[ink][1]}' stroke='white' stroke-width='1.5'/></svg>`;
        wet.style.cursor = `url("data:image/svg+xml,${encodeURIComponent(dot)}") 10 10, crosshair`;
    }

    function startStroke(e) {
        if (sending || !e.isPrimary || e.button !== 0) return;
        if (active) {
            // A palm often lands just before the pen does.
            if (e.pointerType !== 'pen' || active.type !== 'touch') return;
            active = null;
        }
        if (e.pointerType === 'pen') penUsed = e.timeStamp;
        else if (e.pointerType === 'touch' && e.timeStamp - penUsed < 2500) return;
        if (returning) returning.finish();
        if (!hasRoom(strokes)) return say('this sheet is full! stick it up or undo a bit', 'error');
        if (status.textContent) say('');
        // Also closes the phone keyboard when the name was being typed.
        wet.focus({ preventScroll: true });
        try { wet.setPointerCapture(e.pointerId); } catch {}
        active = { id: e.pointerId, type: e.pointerType, stroke: { c: ink, p: [] } };
        extend(e);
        form.classList.add('drawn');
    }
    function extend(e) {
        const box = wet.getBoundingClientRect();
        const coalesced = e.getCoalescedEvents?.() ?? [];
        for (const { clientX, clientY } of coalesced.length ? coalesced : [e]) {
            addPoint(active.stroke.p, (clientX - box.left) / box.width * WIDTH, (clientY - box.top) / box.height * HEIGHT);
        }
        wake();
    }
    function moveStroke(e) {
        if (e.pointerId !== active?.id) return;
        if (active.type === 'pen') penUsed = e.timeStamp;
        extend(e);
        if (used + active.stroke.p.length < MAX_NUMBERS - 2) return;
        // Squeeze out what isn't needed first, and only stop when that isn't enough.
        active.stroke.p = simplify(active.stroke.p);
        if (hasRoom(strokes, active.stroke.p.length)) return;
        endStroke(e);
        say('that’s all the ink this sheet can hold!', 'error');
    }
    function endStroke(e) {
        if (e.pointerId !== active?.id) return;
        const { c, p } = active.stroke;
        active = null;
        const stroke = { c, p: simplify(p).slice(0, MAX_NUMBERS - used) };
        strokes.push(stroke);
        history.push(null);
        trace(dryInk, stroke);
        cancelAnimationFrame(frame);
        paintWet(performance.now());
        update();
    }

    // A copy of the paper that can be pulled off while the real one stays put.
    function copyPage(content) {
        const ink = el('canvas', 'ink');
        ink.width = dry.width;
        ink.height = dry.height;
        ink.getContext('2d').drawImage(content, 0, 0);
        const page = el('div', 'sheet-page', ink, el('span', 'note-name', nameInput.value));
        page.setAttribute('aria-hidden', 'true');
        sheet.append(page);
        return page;
    }
    const PULLED = [
        { transform: 'none', opacity: 1 },
        { transform: 'translate(-9%, -3%) rotate(-3deg)', opacity: 1, offset: 0.25 },
        { transform: 'translate(-82%, -16%) rotate(-17deg)', opacity: 0 }
    ];

    function clear() {
        if (active || sending || !strokes.length) return;
        returning?.finish();
        if (!calm.matches) {
            const page = copyPage(dry);
            settled(page.animate(PULLED, { duration: 460, easing: 'cubic-bezier(.45, .05, .5, 1)', fill: 'forwards' })).then(() => page.remove());
        }
        history.push(strokes);
        strokes = [];
        leaving = [];
        paintDry();
        wake();
        update();
        say('fresh sheet. undo brings the old one back');
    }
    function undo() {
        if (active || sending || !history.length) return;
        returning?.finish();
        const cleared = history.pop();
        say('');
        if (cleared) {
            strokes = cleared;
            paintDry();
            if (!calm.matches) {
                const page = copyPage(dry);
                dry.style.visibility = 'hidden';
                const animation = returning = page.animate(PULLED, { duration: 420, direction: 'reverse', easing: 'cubic-bezier(.4, 0, .3, 1)', fill: 'both' });
                // finish() settles its promise later, and the page has to be ready right away.
                const done = () => {
                    page.remove();
                    dry.style.visibility = '';
                    if (returning === animation) returning = null;
                };
                animation.finish = () => { Animation.prototype.finish.call(animation); done(); };
                animation.onfinish = animation.oncancel = done;
            }
        } else {
            const stroke = strokes.pop();
            paintDry();
            if (!calm.matches) {
                ruler.setAttribute('d', strokePath(stroke.p));
                const length = ruler.getTotalLength();
                leaving.push({ stroke, length, began: performance.now(), lasts: Math.min(360, 150 + length * 0.25) });
                wake();
            }
        }
        update();
    }

    function nudge(target) {
        if (calm.matches) return;
        target.animate({ transform: ['none', 'translateX(-6px) rotate(-.6deg)', 'translateX(5px) rotate(.5deg)', 'translateX(-3px)', 'none'] }, { duration: 340, easing: 'ease-out' });
    }
    function setSending(on) {
        sending = on;
        form.classList.toggle('sending', on);
        button.setAttribute('aria-disabled', String(on));
        nameInput.readOnly = on;
        if (on) label.textContent = 'sticking it up...';
    }

    async function send() {
        if (sending) return;
        returning?.finish();
        if (active) endStroke({ pointerId: active.id });
        if (!strokes.length) {
            say('draw something first :)', 'error');
            return nudge(sheet);
        }
        setSending(true);
        say('');
        const name = cleanText(nameInput.value, MAX_NAME);
        let code = 0, id;
        try {
            const response = await fetchWithTimeout('/api/guestbook', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ strokes, name, website: form.elements.website.value })
            }, 15000);
            code = response.status;
            if (!response.ok) throw new Error(String(code));
            id = (await response.json()).id;
            if (id == null) throw new Error('no id');
        } catch {
            setSending(false);
            label.textContent = 'try again';
            say(sendError(code, navigator.onLine !== false), 'error');
            return nudge(button);
        }
        stick({ id: String(id), name, strokes, createdAt: Date.now() }, sheet);
        setSending(false);
        label.textContent = 'stick it on the wall';
        strokes = [];
        history = [];
        leaving = [];
        nameInput.value = '';
        paintDry();
        wake();
        update();
        say('it’s up! maaren has a look before everyone else sees it', 'done');
        if (calm.matches) return;
        sheet.animate([
            { opacity: 0, transform: 'translate(-34px, 20px) rotate(-5deg)' },
            { opacity: 1, offset: 0.4 },
            { opacity: 1, transform: 'none' }
        ], { duration: 620, delay: 240, easing: EASE, fill: 'backwards' });
    }

    wet.addEventListener('pointerdown', startStroke);
    wet.addEventListener('pointermove', moveStroke);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) wet.addEventListener(type, endStroke);
    // Stops the magnifier and double tap zoom that iOS shows while drawing.
    wet.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    wet.addEventListener('contextmenu', e => { if (active) e.preventDefault(); });
    undoButton.addEventListener('click', undo);
    clearButton.addEventListener('click', clear);
    form.addEventListener('submit', e => {
        e.preventDefault();
        void send();
    });
    form.addEventListener('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
        // Typing keeps its own undo.
        if (e.target === nameInput) return;
        e.preventDefault();
        undo();
    });
    for (const input of inks) {
        input.addEventListener('change', () => {
            setInk(Number(input.value));
            update();
        });
    }
    nameInput.addEventListener('input', () => update());
    new ResizeObserver(resize).observe(wet);

    if (draft.name) nameInput.value = draft.name;
    setInk(ink);
    update(false);
}

/* ---------- The wall ---------- */

function createWall(section) {
    const wall = section.querySelector('.wall');
    const message = section.querySelector('.wall-message');
    const messageText = message.querySelector('p');
    const retry = message.querySelector('button');
    const seeAll = section.querySelector('.see-all');
    const more = section.querySelector('.load-more');
    const home = !!seeAll;
    const limit = home ? 12 : 24;
    const nodes = new Map();
    let doodles = [], mine = readPending(local), next = null, loading = false, loaded = false;

    function shown() {
        const { notes } = mergePending(mine, doodles, !!next);
        return home ? notes.slice(0, limit) : notes;
    }
    const blanks = () => [...wall.children].filter(note => note.classList.contains('blank'));
    function addBlanks(count) {
        for (let i = 0; i < count; i++) {
            const note = el('li', 'note blank');
            note.setAttribute('aria-hidden', 'true');
            wall.append(note);
        }
    }

    // Notes drop onto the wall one after the other as they scroll into view.
    const watcher = new IntersectionObserver(entries => {
        entries.filter(entry => entry.isIntersecting).forEach(({ target }, i) => {
            watcher.unobserve(target);
            target.classList.remove('waiting');
            if (calm.matches) return;
            const item = find(target);
            const card = target.querySelector('.note-card');
            const lean = (i % 2 ? 1 : -1) * 7;
            const delay = Math.min(i, 11) * 55;
            card.animate([
                { opacity: 0, transform: `translateY(-30px) rotate(${lean}deg) scale(1.1)`, easing: 'cubic-bezier(.4, 0, .5, 1)' },
                { opacity: 1, transform: 'translateY(2px) rotate(0deg) scale(.98)', offset: 0.55, easing: 'ease-out' },
                { opacity: 1, transform: 'none' }
            ], { duration: 460, delay, fill: 'backwards' });
            if (item) playDoodle(card.querySelector('svg'), item.strokes, delay + 240);
        });
    }, { rootMargin: '0px 0px -40px' });

    const find = note => shown().find(item => nodes.get(item.id) === note);
    function noteFor(item) {
        let note = nodes.get(item.id);
        if (!note) {
            // Fill an empty spot, so the wall keeps its size.
            note = blanks()[0] || el('li');
            note.className = 'note waiting';
            note.removeAttribute('aria-hidden');
            const card = noteCard(item, 'button');
            card.type = 'button';
            card.setAttribute('aria-label', `open the doodle by ${byline(item)}${item.pending ? ', waiting for maaren' : ''}`);
            note.append(card);
            dress(note, item);
            nodes.set(item.id, note);
            watcher.observe(note);
        } else if (!item.pending && note.querySelector('.note-tag')) {
            note.querySelector('.note-tag').remove();
            note.querySelector('.note-card').setAttribute('aria-label', `open the doodle by ${byline(item)}`);
        }
        return note;
    }
    function render() {
        const list = shown();
        const keep = new Set(list.map(noteFor));
        for (const [id, note] of nodes) {
            if (keep.has(note)) continue;
            watcher.unobserve(note);
            note.remove();
            nodes.delete(id);
        }
        // Only move what is out of place: moving a note drops its focus.
        let i = 0;
        for (const note of keep) {
            if (wall.children[i] !== note) wall.insertBefore(note, wall.children[i] || null);
            i++;
        }
        if (home) while (wall.children.length > limit) wall.lastElementChild.remove();
        wall.hidden = !wall.children.length;
    }
    function tell(text, canRetry) {
        message.hidden = !text;
        messageText.textContent = text;
        retry.hidden = !canRetry;
    }

    async function load() {
        if (loading || (loaded && !next)) return;
        loading = true;
        wall.setAttribute('aria-busy', 'true');
        tell('');
        // Your own doodles don't have to wait for the server.
        if (!loaded) render();
        if (loaded || !wall.children.length) addBlanks(loaded ? 4 : limit);
        wall.hidden = false;
        more?.setAttribute('aria-disabled', 'true');
        try {
            const response = await fetchWithTimeout(`/api/guestbook?limit=${limit}${next ? '&before=' + encodeURIComponent(next) : ''}`, {}, 12000);
            if (!response.ok) throw new Error(String(response.status));
            const data = await response.json();
            if (!Array.isArray(data.doodles)) throw new Error('odd answer');
            doodles = [...doodles, ...cleanDoodles(data.doodles)];
            next = data.next || null;
            loaded = true;
            const merged = mergePending(mine, doodles, !!next);
            if (merged.pending.length !== mine.length) savePending(local, mine = merged.pending);
            render();
            blanks().forEach(note => note.remove());
            wall.hidden = !wall.children.length;
            if (!shown().length) tell('nothing here yet. you could be the first one on the wall :D');
            if (seeAll) seeAll.hidden = !next && mergePending(mine, doodles, !!next).notes.length <= limit;
            if (more) more.hidden = !next;
        } catch {
            blanks().forEach(note => note.remove());
            wall.hidden = !wall.children.length;
            if (more) more.hidden = true;
            tell(loadError(navigator.onLine !== false), true);
        }
        loading = false;
        wall.removeAttribute('aria-busy');
        more?.removeAttribute('aria-disabled');
        // Look again, in case the new notes didn't fill the screen.
        if (more && !more.hidden) {
            bottom.unobserve(more);
            bottom.observe(more);
        }
    }
    const bottom = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) void load(); }, { rootMargin: '600px 0px' });
    more?.addEventListener('click', () => void load());
    retry.addEventListener('click', () => {
        void load();
        // The button is gone now, so keep the focus close by.
        wall.focus({ preventScroll: true });
    });

    const near = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        void load();
    }, { rootMargin: '600px 0px' });
    near.observe(section);

    const view = createViewer(section, {
        list: shown,
        note: id => nodes.get(id),
        nearEnd: () => { if (!home && loaded && next) void load(); }
    });
    wall.addEventListener('click', e => {
        const note = e.target.closest('.note');
        const item = e.target.closest('.note-card') && find(note);
        if (item) view(item);
    });

    return function stick(item, sheet) {
        const from = sheet.getBoundingClientRect();
        const before = new Map([...wall.children].map(note => [note, note.getBoundingClientRect()]));
        savePending(local, mine = addPending(mine, item));
        // Leave a failed load alone, its retry button is still needed.
        if (retry.hidden) tell('');
        render();
        const note = nodes.get(item.id);
        watcher.unobserve(note);
        note.classList.remove('waiting');
        if (calm.matches) return;
        for (const [other, old] of before) {
            if (other === note || !other.isConnected) continue;
            const now = other.getBoundingClientRect();
            const x = old.left - now.left, y = old.top - now.top;
            if ((!x && !y) || now.top > innerHeight + 400 || now.bottom < -400) continue;
            other.animate({ transform: [`translate(${x}px, ${y}px)`, 'none'] }, { duration: 620, delay: 160, easing: EASE, fill: 'backwards' });
        }
        fly(section, note, item, from);
    };
}

// The sheet itself lifts off, swings over to its place and gets pressed down.
function fly(section, note, item, from) {
    const to = note.getBoundingClientRect();
    const base = section.getBoundingClientRect();
    const card = noteCard({ ...item, pending: false }, 'div');
    const flying = dress(el('div', 'note', card), item);
    const path = el('div', 'flight', flying);
    path.setAttribute('aria-hidden', 'true');
    // Starts out in the color of the sheet and changes into its own on the way.
    const blank = el('span', 'note-blank');
    card.prepend(blank);
    path.style.cssText = `left: ${from.left - base.left}px; top: ${from.top - base.top}px; width: ${from.width}px`;
    section.append(path);
    note.classList.add('landing');

    const x = to.left + to.width / 2 - from.left - from.width / 2;
    const y = to.top + to.height / 2 - from.top - from.height / 2;
    const scale = to.width / from.width;
    const { tilt } = noteStyle(item.id);
    const duration = 880;
    path.animate([
        { transform: 'none' },
        { transform: 'none', offset: 0.16, easing: 'cubic-bezier(.5, 0, .25, 1)' },
        { transform: `translateX(${x}px)` }
    ], { duration, fill: 'forwards' });
    blank.animate({ opacity: [1, 1, 0] }, { duration: duration * 0.7, fill: 'forwards' });
    // The sheet says "from" before the name, the note doesn't.
    card.querySelector('.note-name').animate({ transform: ['translateX(12.5cqw)', 'none'] }, { duration: 300, easing: EASE, fill: 'backwards' });
    const flight = flying.animate([
        { transform: 'none', easing: 'cubic-bezier(.2, .8, .4, 1)' },
        { transform: 'translateY(-26px) rotate(-3deg) scale(1.05)', offset: 0.26, easing: 'cubic-bezier(.5, 0, .7, .7)' },
        { transform: `translateY(${y * 0.62 - 12}px) rotate(${tilt + 9}deg) scale(${(1.05 + scale) / 2})`, offset: 0.66, easing: 'cubic-bezier(.2, .5, .4, 1)' },
        { transform: `translateY(${y}px) rotate(${tilt}deg) scale(${scale * 1.05})` }
    ], { duration, fill: 'forwards' });

    // Follow it when the wall is further down.
    const margin = 24;
    const below = to.bottom + margin - innerHeight;
    if (below > 0) scrollBy({ top: Math.min(below, to.top - 80), behavior: 'smooth' });

    settled(flight).then(() => {
        path.remove();
        note.classList.remove('landing');
        if (calm.matches) return;
        const real = note.querySelector('.note-card');
        real.animate({ transform: ['scale(1.05)', 'scale(.94)', 'none'] }, { duration: 340, easing: 'cubic-bezier(.3, .7, .4, 1)' });
        real.querySelector('.note-tape, .note-pin').animate([
            { opacity: 0, scale: 1.7 }, { opacity: 1, scale: 1 }
        ], { duration: 200, delay: 60, easing: 'cubic-bezier(.5, 0, .7, 1)', fill: 'backwards' });
        real.querySelector('.note-tag')?.animate([
            { opacity: 0, transform: 'translateY(8px) scale(.6)' }, { opacity: 1, transform: 'none' }
        ], { duration: 380, delay: 220, easing: SPRING, fill: 'backwards' });
    });
}

/* ---------- One doodle, up close ---------- */

function createViewer(section, { list, note, nearEnd }) {
    let dialog, stage, info, shade, controls, current = null, big = null, closing = false, swipe = null, swiped = false;

    function build() {
        shade = el('div', 'doodle-shade');
        stage = el('div', 'doodle-stage');
        info = el('p', 'doodle-info');
        info.setAttribute('aria-live', 'polite');
        controls = el('div', 'viewer-controls');
        for (const [label, symbol, run] of [['previous', '‹', () => step(-1)], ['next', '›', () => step(1)], ['close', '×', close]]) {
            const button = el('button', '', symbol);
            button.type = 'button';
            button.setAttribute('aria-label', label);
            button.addEventListener('click', run);
            controls.append(button);
        }
        dialog = el('dialog', 'doodle-view', shade, stage, info, controls);
        dialog.setAttribute('aria-label', 'doodle');
        dialog.addEventListener('cancel', e => {
            e.preventDefault();
            close();
        });
        // Some browsers close on a second Escape no matter what.
        dialog.addEventListener('close', tidy);
        dialog.addEventListener('click', e => {
            if (swiped) swiped = false;
            else if (!e.target.closest('.note-card, .viewer-controls')) close();
        });
        dialog.addEventListener('keydown', e => {
            const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!by) return;
            e.preventDefault();
            step(by);
        });
        dialog.addEventListener('pointerdown', e => {
            swiped = false;
            swipe = e.pointerType === 'touch' && e.isPrimary ? e : null;
        });
        dialog.addEventListener('pointerup', e => {
            if (!swipe || e.pointerId !== swipe.pointerId) return;
            const x = e.clientX - swipe.clientX, y = e.clientY - swipe.clientY;
            swipe = null;
            if (Math.abs(x) < 45 || Math.abs(x) < Math.abs(y) * 1.5) return;
            swiped = true;
            step(x < 0 ? 1 : -1);
        });
        dialog.addEventListener('pointercancel', () => { swipe = null; });
        section.append(dialog);
    }

    function put(item) {
        note(current?.id)?.classList.remove('lent');
        current = item;
        big = dress(el('div', 'note', noteCard(item, 'div')), item);
        stage.replaceChildren(big);
        const date = dateText(item.createdAt);
        info.replaceChildren(el('b', '', byline(item)), date ? ' · ' + date : '');
        note(item.id)?.classList.add('lent');
        controls.hidden = false;
        const alone = list().length < 2;
        controls.children[0].hidden = controls.children[1].hidden = alone;
    }
    // Where the big note has to be to cover the small one exactly.
    function place(small) {
        const a = small.getBoundingClientRect(), b = stage.getBoundingClientRect();
        const lean = getComputedStyle(small.querySelector('.note-card')).rotate;
        return `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) ` +
            `scale(${a.width / b.width}) rotate(${lean === 'none' ? '0deg' : lean})`;
    }

    function open(item) {
        if (!dialog) build();
        if (dialog.open) return;
        closing = false;
        const small = note(item.id);
        put(item);
        dialog.showModal();
        controls.lastElementChild.focus({ preventScroll: true, focusVisible: false });
        if (calm.matches || !small) return;
        big.animate({ transform: [place(small), 'none'] }, { duration: 480, easing: 'cubic-bezier(.2, 1.12, .32, 1)' });
        shade.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
        for (const part of [info, controls]) {
            part.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 160, easing: EASE, fill: 'backwards' });
        }
        playDoodle(big.querySelector('svg'), item.strokes, 200);
    }

    function step(by) {
        const items = list();
        const at = items.findIndex(({ id }) => id === current?.id);
        if (closing || at < 0 || items.length < 2) return;
        const old = big;
        const item = items[(at + by + items.length) % items.length];
        put(item);
        if (at + by > items.length - 5) nearEnd();
        if (calm.matches) return;
        old.classList.add('leaving');
        stage.append(old);
        const away = old.animate({ transform: ['none', `translateX(${by * -55}%) rotate(${by * -9}deg) scale(.9)`], opacity: [1, 0] }, { duration: 260, easing: 'cubic-bezier(.4, 0, .8, .6)', fill: 'forwards' });
        settled(away).then(() => old.remove());
        big.animate([
            { transform: `translateX(${by * 45}%) rotate(${by * 8}deg) scale(.9)`, opacity: 0 },
            { opacity: 1, offset: 0.4 },
            { transform: 'none', opacity: 1 }
        ], { duration: 440, easing: 'cubic-bezier(.2, 1.1, .32, 1)' });
        playDoodle(big.querySelector('svg'), item.strokes, 160);
    }

    function close() {
        if (closing || !dialog.open) return;
        const small = note(current?.id);
        if (small) {
            const box = small.getBoundingClientRect();
            if (box.bottom < 60 || box.top > innerHeight - 60) small.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
        if (calm.matches || !small) return dialog.close();
        closing = true;
        // Carry on from wherever it is, in case it was still opening.
        const from = getComputedStyle(big).transform;
        const dim = getComputedStyle(shade).opacity;
        big.getAnimations().forEach(animation => animation.cancel());
        stage.querySelectorAll('.leaving').forEach(old => old.remove());
        shade.animate({ opacity: [dim, 0] }, { duration: 300, easing: 'ease-out', fill: 'forwards' });
        for (const part of [info, controls]) part.animate({ opacity: [1, 0] }, { duration: 120, fill: 'forwards' });
        settled(big.animate({ transform: [from, place(small)] }, { duration: 340, easing: 'cubic-bezier(.3, .9, .3, 1)', fill: 'forwards' }))
            .then(() => { if (closing) dialog.close(); });
    }
    function tidy() {
        closing = false;
        const small = note(current?.id);
        small?.classList.remove('lent');
        current = null;
        big = null;
        stage.replaceChildren();
        for (const part of [shade, info, controls]) part.getAnimations().forEach(animation => animation.cancel());
        small?.querySelector('.note-card').focus({ preventScroll: true });
    }
    return open;
}

const section = document.querySelector('.guestbook');
if (section) {
    createPad(section.querySelector('.doodle-pad'), createWall(section));
    // Turning on reduced motion halfway jumps straight to where things end up.
    calm.addEventListener('change', () => {
        if (!calm.matches) return;
        for (const animation of section.getAnimations({ subtree: true })) {
            try { animation.finish(); } catch {}
        }
    });
}
