import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { installPhotoDom } from './dom.mjs';

installPhotoDom();
const player = { paused: true, volume: 1, addEventListener() {}, play: async () => {}, pause() {} };
globalThis.Audio = class { constructor() { return player; } };
globalThis.fetch = () => assert.fail('tests must not use the network');

const songsSource = readFileSync(new URL('../js/songs.js', import.meta.url), 'utf8');
const musicSource = readFileSync(new URL('../js/music.js', import.meta.url), 'utf8');
const previewsUrl = source => source.match(/from '(\.\/previews\.js[^']*)'/)[1];

const { createSearch, previewTrack, sendError, toSongs } = await import('../js/songs.js');
const { coverAction, smallArtwork } = await import('../js/' + previewsUrl(songsSource).slice(2));

const ART = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/a/b.jpg/';
const found = (trackId, extra = {}) => ({
    kind: 'song', trackId, trackName: 'Song ' + trackId, artistName: 'Someone',
    artworkUrl100: ART + '100x100bb.jpg', previewUrl: 'https://audio.example/p.m4a',
    trackViewUrl: 'https://music.apple.com/song/' + trackId, ...extra
});
const failing = status => async () => { throw Object.assign(new Error('no'), { status }); };

test('uses the same player module as the music card', () => {
    assert.equal(previewsUrl(songsSource), previewsUrl(musicSource));
});

test('maps search results to songs', () => {
    assert.deepEqual(toSongs({ results: [found(7)] }), [{
        trackId: 7, title: 'Song 7', artist: 'Someone', artwork: ART + '600x600bb.jpg',
        previewUrl: 'https://audio.example/p.m4a', url: 'https://music.apple.com/song/7'
    }]);
});

test('skips videos, duplicates and broken results', () => {
    const songs = toSongs({ results: [
        found(1), found(1), found(2, { kind: 'music-video' }), found('3'), found(4, { trackName: '' }), null, found(5, { artistName: undefined })
    ] });
    assert.deepEqual(songs.map(song => song.trackId), [1]);
    assert.throws(() => toSongs({}));
    assert.throws(() => toSongs(null));
});

test('only keeps https links', () => {
    const [song] = toSongs({ results: [found(1, { previewUrl: 'http://a', artworkUrl100: undefined, trackViewUrl: 'javascript:alert(1)' })] });
    assert.deepEqual([song.previewUrl, song.artwork, song.url], [null, null, null]);
});

test('hands the preview player a track it understands', () => {
    const [song] = toSongs({ results: [found(7)] });
    const track = previewTrack(song);
    assert.equal(track.name, 'Song 7');
    assert.deepEqual(track.artists, [{ name: 'Someone' }]);
    assert.equal(track.appleMusicPreview, song.previewUrl);
    assert.deepEqual(track.externalIds, { appleMusic: ['7'] });
    // An id would be looked up on stats.fm, where it is another song.
    assert.equal('id' in track, false);
    assert.equal(smallArtwork(track.albums[0].image), ART + '200x200bb.jpg');
    const button = coverAction(track);
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.getAttribute('aria-label'), 'Preview Song 7');
    assert.equal(previewTrack({ ...song, artwork: null }).albums[0].image, '');
});

test('asks Apple for six songs and remembers the answer', async () => {
    const urls = [];
    const search = createSearch({ load: async url => { urls.push(new URL(url)); return { results: [found(1)] }; } });
    const first = await search.find('Daft Punk & co');
    assert.deepEqual(await search.find('daft punk & CO'), first);
    assert.equal(urls.length, 1);
    assert.equal(urls[0].origin + urls[0].pathname, 'https://itunes.apple.com/search');
    assert.deepEqual(Object.fromEntries(urls[0].searchParams), { term: 'Daft Punk & co', entity: 'song', limit: '6' });
});

test('an older search is aborted and can not answer anymore', async () => {
    const waiting = [];
    const search = createSearch({ load: (url, signal) => new Promise(resolve => waiting.push({ resolve, signal })) });
    const old = search.find('old');
    const fresh = search.find('fresh');
    assert.equal(waiting[0].signal.aborted, true);
    assert.equal(waiting[1].signal.aborted, false);
    waiting[1].resolve({ results: [found(2)] });
    waiting[0].resolve({ results: [found(1)] });
    assert.deepEqual(await old, { stale: true });
    assert.equal((await fresh).songs[0].trackId, 2);
});

test('cancelling makes the running search stale, even when it fails', async () => {
    let fail;
    const search = createSearch({ load: () => new Promise((resolve, reject) => { fail = reject; }) });
    const result = search.find('gone');
    search.cancel();
    fail(new Error('aborted'));
    assert.deepEqual(await result, { stale: true });
});

test('a cached answer also replaces a running search', async () => {
    let release;
    let slow = false;
    const search = createSearch({ load: () => slow ? new Promise(resolve => { release = resolve; }) : { results: [found(1)] } });
    await search.find('known');
    slow = true;
    const running = search.find('other');
    assert.equal((await search.find('known')).songs.length, 1);
    release({ results: [] });
    assert.deepEqual(await running, { stale: true });
});

for (const status of [403, 429]) {
    test(`backs off a bit longer each time Apple says ${status}`, async () => {
        let time = 0;
        let calls = 0;
        const search = createSearch({ now: () => time, load: () => { calls++; return failing(status)(); } });
        assert.deepEqual(await search.find('aa'), { error: 'busy', wait: 10000 });
        time = 4000;
        assert.deepEqual(await search.find('bb'), { error: 'busy', wait: 6000 });
        assert.equal(calls, 1);
        time = 10000;
        assert.deepEqual(await search.find('aa'), { error: 'busy', wait: 20000 });
        assert.equal(calls, 2);
    });
}

test('stays under the limit of searches per minute', async () => {
    let time = 0;
    let calls = 0;
    const search = createSearch({ now: () => time, load: async () => { calls++; return { results: [] }; } });
    for (let i = 0; i < 18; i++) await search.find('term ' + i);
    time = 20000;
    assert.deepEqual(await search.find('one more'), { error: 'busy', wait: 40000 });
    assert.deepEqual(await search.find('term 3'), { songs: [] });
    time = 60000;
    assert.deepEqual(await search.find('one more'), { songs: [] });
    assert.equal(calls, 19);
});

test('failed searches are not remembered', async () => {
    let broken = true;
    const search = createSearch({ online: () => true, load: async () => { if (broken) throw new Error('down'); return { results: [found(1)] }; } });
    assert.deepEqual(await search.find('song'), { error: 'down' });
    broken = false;
    assert.equal((await search.find('song')).songs.length, 1);
    const offline = createSearch({ online: () => false, load: failing() });
    assert.deepEqual(await offline.find('song'), { error: 'offline' });
});

test('every sending problem has its own friendly line', () => {
    const lines = [sendError(0, false), sendError(429), sendError(502), sendError(503), sendError(400), sendError(0)];
    assert.equal(new Set(lines).size, lines.length);
    assert.match(sendError(429), /tomorrow/);
    assert.match(sendError(429, false), /offline/);
    assert.equal(sendError(404), sendError(400));
    assert.equal(sendError(500), sendError(0));
});
