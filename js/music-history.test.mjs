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
    vm.runInContext(source.slice(start, end), context);
    const partial = await context.loadStats('days');
    assert.ok(context.hasCoreStats(partial));
    assert.equal(partial.genres.length, 0);
    assert.equal(context.hasCoreStats({ ...partial, artists: [] }), false);
    const complete = await context.loadStats('days');
    assert.equal(complete.genres[0].genre.tag, 'rock');
    assert.equal(await context.loadStats('days'), complete);
    assert.equal(attempts, 2);
});
