import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./music.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

class Element {
    constructor(...children) {
        this.children = children;
        for (const child of children) if (typeof child === 'object') child.parent = this;
        this.dataset = {};
        this.style = { setProperty() {} };
        this.attributes = {};
        const classes = new Set();
        this.classList = {
            contains: name => classes.has(name),
            toggle(name, value) { if (value) classes.add(name); else classes.delete(name); },
        };
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    get lastElementChild() { return this.children.at(-1); }
    append(child) { this.children.push(child); child.parent = this; }
    insertBefore(child, before) {
        child.remove();
        const i = before ? this.children.indexOf(before) : this.children.length;
        this.children.splice(i, 0, child);
        child.parent = this;
    }
    remove() {
        if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
        this.parent = null;
    }
}

function setup() {
    const historyPanel = new Element();
    const historyList = new Element();
    const historyToggle = new Element();
    const section = new Element();
    const stopped = [];
    const context = vm.createContext({
        historyPanel, historyList, historyToggle,
        document: { getElementById: () => section },
        el: (tag, cls, ...children) => new Element(...children),
        coverAction: () => new Element(),
        small: x => x,
        picture: () => new Element(),
        ago: () => '1m ago',
        stopPreviewWithin: row => stopped.push(row),
    });
    const render = source.slice(source.indexOf('function renderHistory()'), source.indexOf('historyToggle.onclick'));
    const show = source.slice(source.indexOf('function showHistory(items)'), source.indexOf('const statsCache'));
    vm.runInContext('let plays = [];\n' + render + '\n' + show, context);
    return { context, historyPanel, historyList, historyToggle, section, stopped };
}

const items = Array.from({ length: 5 }, (_, i) => ({
    track: { id: i, name: `Song ${i}`, artists: [{ name: 'Artist' }], albums: [] },
    endTime: new Date(1798710000000 - i * 60000).toISOString(),
}));

test('recent history belongs to the first carousel slide only', () => {
    const firstSlide = html.slice(html.indexOf('id="now-playing"'), html.indexOf('id="weeks"'));
    assert.match(firstSlide, /id="history-panel"/);
    assert.match(firstSlide, /id="history-toggle"/);
    assert.equal((html.match(/id="history-list"/g) || []).length, 1);
    assert.doesNotMatch(html, /id="recent"/);
});

test('inline history starts compact, expands and preserves existing rows', () => {
    const { context, historyList, historyToggle, section, stopped } = setup();
    context.showHistory(items);
    assert.equal(section.hidden, false);
    assert.equal(historyList.children.length, 3);
    assert.equal(historyToggle.hidden, false);
    const first = historyList.children[0];
    context.setHistoryOpen(true);
    assert.equal(historyList.children.length, 5);
    assert.equal(historyList.children[0], first);
    assert.equal(historyToggle.textContent, 'show less');
    context.setHistoryOpen(false);
    assert.equal(historyList.children.length, 3);
    assert.equal(stopped.length, 2);
    assert.equal(historyToggle.attributes['aria-expanded'], 'false');
});

test('empty and invalid history leaves no empty panel or toggle', () => {
    const { context, historyList, historyToggle, section } = setup();
    context.showHistory(items);
    context.showHistory([{ track: {}, endTime: 'bad' }]);
    assert.equal(historyList.children.length, 0);
    assert.equal(section.hidden, true);
    assert.equal(historyToggle.hidden, true);
});

test('period changes tolerate a failed genre request and retry it later', async () => {
    const start = source.indexOf('const statsCache');
    const end = source.indexOf('function renderStats', start);
    let attempts = 0;
    const artist = { id: 1, name: 'Artist' };
    const context = vm.createContext({
        AbortSignal,
        fetch: async url => {
            let items;
            if (url.includes('/top/genres')) {
                if (++attempts === 1) return { ok: false, status: 503 };
                items = [{ genre: { tag: 'rock' }, previewArtists: [{ artist }], streams: 4 }];
            } else if (url.includes('/top/tracks')) items = [{ track: { name: 'Song', artists: [artist] } }];
            else if (url.includes('/top/artists')) items = [{ artist }];
            else items = { count: 10 };
            return { ok: true, json: async () => ({ items }) };
        },
    });
    context.fetchWithTimeout = context.fetch;
    vm.runInContext(source.slice(start, end), context);
    const partial = await context.loadStats('days');
    assert.ok(context.hasCoreStats(partial));
    assert.equal(partial.genresFailed, true);
    assert.equal(partial.genres.length, 0);
    assert.equal(context.hasCoreStats({ ...partial, artists: [] }), false);
    const complete = await context.loadStats('days');
    assert.equal(complete.genresFailed, false);
    assert.equal(complete.genres[0].genre.tag, 'rock');
    assert.equal(await context.loadStats('days'), complete);
    assert.equal(attempts, 2);
});

function statsContext(fetch) {
    const sections = new Map();
    const section = id => {
        if (!sections.has(id)) {
            const element = new Element();
            element.id = id;
            sections.set(id, element);
        }
        return sections.get(id);
    };
    const slides = {
        attributes: new Set(),
        setAttribute(name) { this.attributes.add(name); },
        removeAttribute(name) { this.attributes.delete(name); },
        hasAttribute(name) { return this.attributes.has(name); },
    };
    const shown = [];
    const periodStatus = new Element();
    const context = vm.createContext({
        AbortSignal,
        fetch,
        el: () => new Element(),
        periods: { days: 'last 7 days', weeks: 'last 4 weeks' },
        periodStatus,
        slides,
        closeGenreMenu() {},
        renderStats() {},
        showSlide(slide, visible) { shown.push([slide, visible]); },
        rollTo() {},
        topList: () => new Element(),
        genreExplorer: () => new Element(),
        mixArtists() {},
        document: {
            getElementById: id => section(id),
            querySelectorAll: () => [],
        },
    });
    const loadStart = source.indexOf('const statsCache');
    const loadEnd = source.indexOf('function renderStats', loadStart);
    const changeStart = source.indexOf('async function changePeriod', loadEnd);
    const changeEnd = source.indexOf("music.classList.add('loading')", changeStart);
    context.fetchWithTimeout = context.fetch;
    vm.runInContext(
        'let selected = "weeks";\n' +
        source.slice(loadStart, loadEnd) + '\n' +
        source.slice(changeStart, changeEnd),
        context
    );
    return { context, slides, periodStatus, shown, section };
}

test('non-initial genre failures keep the previous period and show the retry message', async () => {
    const state = { failGenres: true, genreAttempts: 0 };
    const artist = { id: 1, name: 'Artist' };
    const { context, periodStatus, slides, shown } = statsContext(async url => {
        let items;
        if (url.includes('/top/genres')) {
            state.genreAttempts++;
            if (state.failGenres) return { ok: false, status: 503 };
            items = [{ genre: { tag: 'rock' }, previewArtists: [{ artist }], streams: 4 }];
        } else if (url.includes('/top/tracks')) items = [{ track: { name: 'Song', artists: [artist] } }];
        else if (url.includes('/top/artists')) items = [{ artist }];
        else items = { count: 10 };
        return { ok: true, json: async () => ({ items }) };
    });

    await context.changePeriod('days');
    assert.equal(vm.runInContext('selected', context), 'weeks');
    assert.equal(periodStatus.textContent, 'couldn’t load last 7 days, try again');
    assert.equal(slides.hasAttribute('aria-busy'), false);
    assert.equal(shown.length, 0);

    state.failGenres = false;
    await context.changePeriod('days');
    assert.equal(vm.runInContext('selected', context), 'days');
    assert.equal(periodStatus.textContent, '');
    assert.equal(state.genreAttempts, 2);
});

test('initial genre failures are tolerated', async () => {
    const artist = { id: 1, name: 'Artist' };
    const { context, periodStatus, slides, shown, section } = statsContext(async url => {
        let items;
        if (url.includes('/top/genres')) return { ok: false, status: 503 };
        if (url.includes('/top/tracks')) items = [{ track: { name: 'Song', artists: [artist] } }];
        else if (url.includes('/top/artists')) items = [{ artist }];
        else items = { count: 10 };
        return { ok: true, json: async () => ({ items }) };
    });

    await context.changePeriod('days', true);
    assert.equal(vm.runInContext('selected', context), 'days');
    assert.equal(periodStatus.textContent, '');
    assert.equal(slides.hasAttribute('aria-busy'), false);
    assert.deepEqual(shown, [[section('genres'), false]]);
});

test('a stale period response cannot overwrite a newer selection', async () => {
    const pending = { days: [], weeks: [] };
    const { context, periodStatus, slides, shown } = statsContext(url => {
        const range = url.includes('range=days') ? 'days' : 'weeks';
        return new Promise(resolve => {
            pending[range].push(() => {
                const items = url.includes('/streams/stats') ? { count: range === 'days' ? 1 : 2 } : [];
                resolve({ ok: true, json: async () => ({ items }) });
            });
        });
    });

    const older = context.changePeriod('days');
    const newer = context.changePeriod('weeks');
    assert.equal(pending.days.length, 4);
    assert.equal(pending.weeks.length, 4);

    // Finish the newer request first, then release the stale one.
    pending.weeks.forEach(resolve => resolve());
    await newer;
    pending.days.forEach(resolve => resolve());
    await older;

    assert.equal(vm.runInContext('selected', context), 'weeks');
    assert.equal(periodStatus.textContent, '');
    assert.equal(shown.length, 3, 'the stale response renders nothing');
    assert.equal(slides.hasAttribute('aria-busy'), false);
});

test('now playing keeps its artwork when its slide is synced again', async () => {
    const painted = [];
    const np = new Element();
    np.classList = { remove() {}, toggle() {}, add() {} };
    const npBg = new Element();
    npBg.getContext = () => ({ clearRect() { painted.push('cleared'); } });
    np.querySelector = () => npBg;
    const art = { dataset: { track: '1' } };
    const context = vm.createContext({
        np, npBg, song: '', turn: 0,
        npCover: { parentElement: art }, npDisc: { style: {} }, npLabel: {}, npSong: {}, npArtist: {},
        calm: { matches: false }, document: { hidden: false },
        small: url => url, setProgress() {}, setArtwork() {},
        paintBackground(canvas, url) { painted.push(url); },
    });
    const show = source.slice(source.indexOf('async function showTrack'), source.indexOf("npArtist.textContent = track.artists"));
    const sync = source.slice(source.indexOf('function syncArtwork'), source.indexOf('function enter(slide)'));
    vm.runInContext(show + '}\n' + sync, context);
    await context.showTrack({ id: 1, name: 'song', albums: [{ image: 'cover.jpg' }], artists: [] }, 'label', true);
    context.syncArtwork(np);
    assert.deepEqual(painted, ['cover.jpg', 'cover.jpg']);
});

test('wrapping between two slides keeps moving in the requested direction', () => {
    const start = source.indexOf('function goTo(');
    const end = source.indexOf('function stopSliding(', start);
    const width = 300;
    const slides = {
        scrollLeft: 0,
        style: {},
        classList: { add() {}, remove() {} },
        getBoundingClientRect: () => ({ left: 0, width }),
    };
    const list = [0, 1].map(i => ({
        offsetLeft: i * (width + 14),
        getBoundingClientRect() { return { left: this.offsetLeft - slides.scrollLeft }; },
        animate(frames) { this.frames = frames; return { finished: new Promise(() => {}), cancel() {} }; },
    }));
    const context = vm.createContext({ slides, list, calm: { matches: false }, shown: () => list, enter() {} });
    vm.runInContext('let moved = false, sliding = [], active;\nfunction markActive(s) { active = s; }\n' + source.slice(start, end), context);
    const enterFrom = (from, to, direction) => {
        slides.scrollLeft = from.offsetLeft;
        context.markActive(from);
        context.goTo(to, direction);
        return Number(to.frames[0].transform.match(/-?[\d.]+/)[0]);
    };

    assert.equal(enterFrom(list[1], list[0], 1), width + 14, 'next enters from the right');
    assert.equal(enterFrom(list[0], list[1], -1), -(width + 14), 'previous enters from the left');
    assert.equal(enterFrom(list[0], list[1], 1), width + 14);
});
