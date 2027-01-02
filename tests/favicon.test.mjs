import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { El } from './dom.mjs';

const head = new El('head');
const taco = new El('img');
const guide = new El('div');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const rows = html.split('<div id="taco-guide" popover>')[1].split('</div>')[0];
for (const [, src] of rows.matchAll(/<img src="([^"]+)"/g)) {
    const row = new El('li');
    const image = new El('img');
    image.setAttribute('src', src);
    row.append(image);
    guide.append(row);
}
globalThis.document = {
    head, createElement: tag => new El(tag),
    getElementById: id => ({ 'taco-icon': taco, 'taco-guide': guide })[id]
};
const { updateFavicon } = await import('../js/favicon.js');

test('only current playback adds a note, independently of live coding', async () => {
    const source = await readFile(new URL('../js/music.js', import.meta.url), 'utf8');
    const poll = source.slice(source.indexOf('async function updateNowPlaying()'), source.indexOf('const music ='));
    let response;
    const requests = [];
    const context = vm.createContext({
        document: { hidden: true }, updateFavicon, AbortSignal,
        refreshing: false, refreshTimer: null, clearTimeout() {}, setTimeout() {},
        fetch: async url => {
            requests.push(url);
            return response;
        }
    });
    context.fetchWithTimeout = context.fetch;
    vm.runInContext(poll, context);
    const stream = isPlaying => ({
        ok: true, text: async () => JSON.stringify({ item: { track: { id: 1 }, isPlaying } })
    });
    function checkIcon(href) {
        assert.deepEqual(head.children.map(link => link.href), href ? [href] : []);
        const current = guide.children.filter(row => row.getAttribute('aria-current') === 'true');
        const expected = href ?? 'images/icons/favicon.svg';
        assert.equal(taco.getAttribute('src'), expected);
        assert.deepEqual(current.map(row => row.querySelector('img').getAttribute('src')), [expected]);
    }

    response = stream(true);
    await context.updateNowPlaying();
    checkIcon('images/icons/listening.svg');
    updateFavicon({ coding: true });
    checkIcon('images/icons/coding-listening.svg');
    response = stream(false);
    await context.updateNowPlaying();
    checkIcon('images/icons/coding.svg?v=2');
    response = stream(true);
    await context.updateNowPlaying();
    checkIcon('images/icons/coding-listening.svg');
    updateFavicon({ coding: false });
    checkIcon('images/icons/listening.svg');
    response = { ok: false, status: 503 };
    await context.updateNowPlaying();
    checkIcon();
    assert.equal(requests.length, 4);
    assert.ok(requests.every(url => url.endsWith('/streams/current')));
});
