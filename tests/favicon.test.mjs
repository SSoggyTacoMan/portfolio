import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { El } from './dom.mjs';

const head = new El('head');
globalThis.document = { head, createElement: tag => new El(tag) };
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
    vm.runInContext(poll, context);
    const stream = isPlaying => ({
        ok: true, text: async () => JSON.stringify({ item: { track: { id: 1 }, isPlaying } })
    });
    const icons = () => head.children.map(link => link.href);

    response = stream(true);
    await context.updateNowPlaying();
    assert.deepEqual(icons(), ['images/icons/listening.svg']);
    updateFavicon({ coding: true });
    assert.deepEqual(icons(), ['images/icons/coding-listening.svg']);
    response = stream(false);
    await context.updateNowPlaying();
    assert.deepEqual(icons(), ['images/icons/coding.svg?v=2']);
    response = stream(true);
    await context.updateNowPlaying();
    assert.deepEqual(icons(), ['images/icons/coding-listening.svg']);
    updateFavicon({ coding: false });
    assert.deepEqual(icons(), ['images/icons/listening.svg']);
    response = { ok: false, status: 503 };
    await context.updateNowPlaying();
    assert.deepEqual(icons(), []);
    assert.equal(requests.length, 4);
    assert.ok(requests.every(url => url.endsWith('/streams/current')));
});
