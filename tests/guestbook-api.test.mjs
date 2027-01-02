import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { schema } from '../.github/scripts/guestbook-schema.mjs';
import * as guestbook from '../api/guestbook.mjs';
import * as review from '../api/review.mjs';
import * as songs from '../api/songs.mjs';
import { visitorAddress } from '../api/_lib/auth.mjs';
import { memoryStore, postgresStore, useStore } from '../api/_lib/store.mjs';

const site = 'https://example.com';
const strokes = [{ c: 1, p: [10, 20, 30, 40] }];
const apple = {
    wrapperType: 'track', kind: 'song', trackId: 42, trackName: 'Kids', artistName: 'MGMT',
    artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/cover.jpg/100x100bb.jpg',
    previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
    trackViewUrl: 'https://music.apple.com/us/album/kids/1?i=42'
};

let store;
let lookups;
// What the fake Apple answers. Nothing here ever reaches the network.
let answer;

beforeEach(() => {
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL;
    delete process.env.GUESTBOOK_DATABASE_URL;
    process.env.GUESTBOOK_PASSWORD = 'correct horse';
    store = memoryStore();
    useStore(store);
    lookups = [];
    answer = () => Response.json({ results: [apple] });
    globalThis.fetch = async url => {
        lookups.push(String(url));
        return answer();
    };
    console.error = () => {};
});

function post(api, body, { ip = '203.0.113.1', headers = {}, url = site + '/api/x' } = {}) {
    return api.POST(new Request(url, {
        method: 'POST',
        headers: { origin: new URL(url).origin, 'content-type': 'application/json', 'x-real-ip': ip, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body)
    }));
}
const get = (api, query = '', headers = {}) => api.GET(new Request(site + '/api/x' + query, { headers }));

async function fails(response, status, error) {
    response = await response;
    assert.deepEqual([response.status, await response.json()], [status, { error }]);
    assert.equal(response.headers.get('cache-control'), 'no-store');
}
async function succeeds(response, status = 200) {
    response = await response;
    assert.equal(response.status, status);
    return response.json();
}
async function login(options) {
    const response = await post(review, { action: 'login', password: 'correct horse' }, options);
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie');
}
const act = (action, id, cookie) => post(review, { action, id }, { headers: { cookie } });
const seed = (id, extra = {}) => store.insert(extra.scope ?? 'preview', {
    id, kind: 'doodle', name: '', data: { strokes }, status: 'approved', at: '2027-01-02T10:00:00.123456Z', ...extra
});

test('a doodle stays private until it is approved, and can be hidden and deleted again', async () => {
    const { id } = await succeeds(post(guestbook, { strokes, name: '  a\u202e\n b ' }), 201);
    assert.deepEqual(await succeeds(get(guestbook)), { doodles: [], next: null });

    const cookie = await login();
    const queue = await succeeds(get(review, '', { cookie }));
    assert.equal(queue.doodles[0].status, 'pending');

    await succeeds(act('approve', id, cookie));
    const response = await get(guestbook);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, s-maxage=30');
    const { doodles } = await response.json();
    assert.deepEqual(Object.keys(doodles[0]), ['id', 'name', 'strokes', 'createdAt']);
    assert.deepEqual([doodles[0].id, doodles[0].name, doodles[0].strokes], [id, 'a b', strokes]);
    assert.match(doodles[0].createdAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

    await succeeds(act('hide', id, cookie));
    assert.equal((await succeeds(get(guestbook))).doodles.length, 0);
    await succeeds(act('delete', id, cookie));
    await fails(act('delete', id, cookie), 404, 'missing');
    await fails(act('approve', id, cookie), 404, 'missing');
});

test('bad doodles are refused without using up the limit', async () => {
    for (const bad of [undefined, [], 'x', [{ c: 9, p: [1, 1] }], [{ c: 0, p: [1] }], [{ c: 0, p: [401, 1] }]]) {
        await fails(post(guestbook, { strokes: bad }), 400, 'invalid');
    }
    for (const body of ['{', 'null', '[]', '"text"', '']) await fails(post(guestbook, body), 400, 'invalid');
    assert.equal(store.counters(), 0);
});

test('three doodles per visitor per day, also when they arrive together', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-02T12:00:00Z') });
    const sent = await Promise.all(Array.from({ length: 6 }, () => post(guestbook, { strokes })));
    assert.deepEqual(sent.map(response => response.status).sort(), [201, 201, 201, 429, 429, 429]);
    await fails(post(guestbook, { strokes }), 429, 'limit');
    await succeeds(post(guestbook, { strokes }, { ip: '203.0.113.2' }), 201);
    t.mock.timers.tick(24 * 3600 * 1000);
    await succeeds(post(guestbook, { strokes }), 201);
});

test('everyone together can only add 500 entries a day', async () => {
    const day = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < 499; i++) await store.hit('preview', 'everyone', day, 500);
    await succeeds(post(guestbook, { strokes }), 201);
    await fails(post(guestbook, { strokes }, { ip: '203.0.113.9' }), 429, 'limit');
    await fails(post(songs, { trackId: 42 }, { ip: '203.0.113.9' }), 429, 'limit');
});

test('old visitor hashes are removed', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-02T12:00:00Z') });
    await post(guestbook, { strokes });
    assert.equal(store.counters(), 2);
    t.mock.timers.tick(25 * 3600 * 1000);
    await get(guestbook);
    assert.equal(store.counters(), 0);
});

test('visitor addresses are only stored as a keyed hash', async () => {
    const keys = [];
    const hit = store.hit;
    store.hit = (scope, key, ...rest) => (keys.push(key), hit(scope, key, ...rest));
    await post(guestbook, { strokes });
    process.env.GUESTBOOK_PASSWORD = 'another';
    await post(guestbook, { strokes });
    assert.match(keys[0], /^[\w-]{43}$/);
    assert.notEqual(keys[0], keys[2]);
});

test('addresses come from the proxy and IPv6 counts per /64', () => {
    const from = headers => visitorAddress(new Request(site, { headers }));
    assert.equal(from({ 'x-real-ip': '198.51.100.7', 'x-forwarded-for': '1.1.1.1' }), '198.51.100.7');
    assert.equal(from({ 'x-forwarded-for': '198.51.100.7, 10.0.0.1' }), '198.51.100.7');
    assert.equal(from({ 'x-real-ip': '2001:db8:0:1::5' }), from({ 'x-real-ip': '2001:0DB8:0000:0001:ffff:1:2:3' }));
    assert.notEqual(from({ 'x-real-ip': '2001:db8:0:1::5' }), from({ 'x-real-ip': '2001:db8:0:2::5' }));
    assert.equal(from({ 'x-real-ip': '::ffff:198.51.100.7' }), '198.51.100.7');
    assert.equal(from({ 'x-real-ip': '::1' }), '0:0:0:0::/64');
    assert.equal(from({ 'x-real-ip': 'nonsense' }), 'unknown');
    assert.equal(from({}), 'unknown');
});

test('a filled in honeypot looks like success but stores nothing', async () => {
    for (const [api, body] of [[guestbook, { strokes }], [songs, { trackId: 42 }], [guestbook, {}]]) {
        const { id } = await succeeds(post(api, { ...body, website: 'https://spam.example' }), 201);
        assert.match(id, /^[\da-f-]{36}$/);
    }
    assert.equal(store.counters(), 0);
    assert.equal(lookups.length, 0);
    assert.equal((await store.pending('preview', 'doodle', 200)).length, 0);
});

test('every POST checks the origin, the type and the real size', async () => {
    const padded = JSON.stringify({ strokes, name: 'x'.repeat(65 * 1024) });
    for (const api of [guestbook, songs, review]) {
        for (const origin of ['https://evil.example', 'null', '', site + ':444', 'https://example.com.evil.example']) {
            await fails(post(api, {}, { headers: { origin } }), 403, 'wrong_origin');
        }
        const plain = new Request(site, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        await fails(api.POST(plain), 403, 'wrong_origin');
        for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'text/plain; application/json']) {
            await fails(post(api, {}, { headers: { 'content-type': type } }), 415, 'wrong_type');
        }
        await fails(post(api, padded), 413, 'too_big');
        await fails(post(api, padded, { headers: { 'content-length': '10' } }), 413, 'too_big');
    }
    await succeeds(post(guestbook, { strokes }, { headers: { 'content-type': 'Application/JSON; charset=utf-8' } }), 201);
    // The host header is what the browser asked for, whatever the internal URL says.
    await succeeds(post(guestbook, { strokes }, { headers: { host: 'maaren.test', origin: 'https://maaren.test' } }), 201);
});

test('an oversized body is not read to the end', async () => {
    let chunks = 0;
    const body = new ReadableStream({
        pull(controller) {
            chunks++;
            controller.enqueue(new Uint8Array(16 * 1024));
        }
    });
    const headers = { origin: site, 'content-type': 'application/json' };
    await fails(guestbook.POST(new Request(site, { method: 'POST', headers, body, duplex: 'half' })), 413, 'too_big');
    assert.ok(chunks < 10);
});

test('pages keep their order when doodles share a timestamp', async () => {
    for (const id of ['c', 'a', 'e', 'b', 'd']) await seed(id);
    // One microsecond apart, which a JS date cannot tell apart.
    await seed('newer', { at: '2027-01-02T10:00:00.123457Z' });
    await seed('older', { at: '2027-01-02T10:00:00.123455Z' });
    const seen = [];
    let query = '?limit=2';
    for (let pages = 0; pages < 10; pages++) {
        const { doodles, next } = await succeeds(get(guestbook, query));
        seen.push(...doodles.map(doodle => doodle.id));
        if (!next) break;
        query = '?limit=2&before=' + next;
    }
    assert.deepEqual(seen, ['newer', 'e', 'd', 'c', 'b', 'a', 'older']);
    assert.equal((await succeeds(get(guestbook, '?limit=7'))).next, null);
});

test('limits and cursors are checked', async () => {
    const cursor = text => '?before=' + Buffer.from(text).toString('base64url');
    for (const query of ['?limit=0', '?limit=49', '?limit=-1', '?limit=1.5', '?limit=', '?limit=x', '?before=', '?before=abc',
        cursor("2027-01-02T10:00:00.123456Z x' or 1=1"), cursor('2027-02-31T10:00:00.123456Z a'), cursor('2027-01-02T24:00:00.000000Z a'),
        cursor('2027-01-02T10:00:00.123456Z'), cursor('2027-01-02T10:00:00.123456Z ' + 'a'.repeat(300))]) {
        await fails(get(guestbook, query), 400, 'invalid');
    }
    for (let i = 0; i < 50; i++) await seed('d' + i);
    assert.equal((await succeeds(get(guestbook))).doodles.length, 12);
    assert.equal((await succeeds(get(guestbook, '?limit=48'))).doodles.length, 48);
});

test('songs are built from what Apple says and never show the note', async () => {
    const { id } = await succeeds(post(songs, {
        trackId: 42, name: 'mila', note: 'secret ' + 'n'.repeat(200), title: 'fake', url: 'https://evil.example', previewUrl: 'x'
    }), 201);
    assert.deepEqual(lookups, ['https://itunes.apple.com/lookup?id=42&entity=song']);
    assert.deepEqual(await succeeds(get(songs)), { songs: [] });

    const cookie = await login();
    const [waiting] = (await succeeds(get(review, '', { cookie }))).songs;
    assert.equal(waiting.note.length, 140);
    assert.equal(waiting.status, 'pending');
    await succeeds(act('approve', id, cookie));

    const response = await get(songs);
    assert.match(response.headers.get('cache-control'), /s-maxage=30/);
    const text = await response.text();
    assert.doesNotMatch(text, /secret|note/);
    assert.deepEqual(JSON.parse(text).songs, [{
        id, trackId: 42, title: 'Kids', artist: 'MGMT',
        artwork: 'https://is1-ssl.mzstatic.com/image/thumb/a/cover.jpg/600x600bb.jpg',
        previewUrl: apple.previewUrl, url: apple.trackViewUrl, name: 'mila'
    }]);
});

test('only real songs with trusted links get in', async () => {
    for (const trackId of [undefined, '42', 0, -1, 1.5, 1e300, null, '42&entity=album']) {
        await fails(post(songs, { trackId }), 400, 'invalid');
    }
    assert.equal(lookups.length, 0);

    const give = track => answer = () => Response.json({ results: [{ ...apple, ...track }] });
    for (const track of [{ kind: 'podcast' }, { wrapperType: 'collection' }, { trackId: 43 }]) {
        give(track);
        await fails(post(songs, { trackId: 42 }), 404, 'missing');
    }
    answer = () => Response.json({ results: [] });
    await fails(post(songs, { trackId: 42 }), 404, 'missing');

    for (const track of [
        { trackViewUrl: 'https://evil.example/' }, { trackViewUrl: 'https://music.apple.com.evil.example/' },
        { trackViewUrl: 'https://evilapple.com/' }, { trackViewUrl: 'http://music.apple.com/' }, { trackViewUrl: 'javascript:alert(1)' },
        { trackViewUrl: 'https://music.apple.com@evil.example/' }, { artworkUrl100: 'https://evil.example/100x100bb.jpg' },
        { artworkUrl100: undefined }, { trackName: '' }
    ]) {
        give(track);
        await fails(post(songs, { trackId: 42 }), 502, 'lookup_failed');
    }
    give({ previewUrl: 'https://evil.example/a.m4a' });
    await succeeds(post(songs, { trackId: 42 }), 201);
    assert.equal((await store.pending('preview', 'song', 200))[0].data.previewUrl, null);
});

test('a failing lookup is reported and does not use up a song', async () => {
    for (const broken of [
        () => { throw new Error('timeout'); }, () => new Response('no', { status: 403 }),
        () => new Response('<html>'), () => Response.json({})
    ]) {
        answer = broken;
        await fails(post(songs, { trackId: 42 }), 502, 'lookup_failed');
    }
    answer = () => Response.json({ results: [apple] });
    for (let i = 0; i < 5; i++) await succeeds(post(songs, { trackId: 42 }), 201);
    await fails(post(songs, { trackId: 42 }), 429, 'limit');
});

test('one visitor cannot use the server to hammer Apple', async () => {
    answer = () => Response.json({ results: [] });
    for (let i = 0; i < 30; i++) await fails(post(songs, { trackId: 42 }), 404, 'missing');
    await fails(post(songs, { trackId: 42 }), 429, 'limit');
    assert.equal(lookups.length, 30);
});

test('only the newest 12 liked songs are public', async () => {
    for (let i = 10; i < 24; i++) {
        await seed('s' + i, { kind: 'song', data: { trackId: i, note: 'x' }, at: `2027-01-02T10:00:${i}.000000Z` });
    }
    await seed('waiting', { kind: 'song', data: { trackId: 1, note: 'x' }, status: 'pending' });
    const list = (await succeeds(get(songs))).songs.map(song => song.id);
    assert.deepEqual([list.length, list[0], list.at(-1)], [12, 's23', 's12']);
});

test('liking an older song puts it first', async () => {
    for (let i = 10; i < 24; i++) {
        await seed('s' + i, { kind: 'song', data: { trackId: i }, at: `2027-01-02T10:00:${i}.000000Z` });
    }
    await seed('old', { kind: 'song', data: { trackId: 1 }, status: 'pending', at: '2026-01-01T00:00:00.000000Z' });
    const cookie = await login();
    await succeeds(act('approve', 'old', cookie));
    assert.equal((await succeeds(get(songs))).songs[0].id, 'old');
    await succeeds(act('hide', 'old', cookie));
    assert.ok((await succeeds(get(songs))).songs.every(song => song.id !== 'old'));
});

test('every live entry can be reached from the review page', async () => {
    for (let i = 100; i < 330; i++) await seed('d' + i, { at: `2027-01-02T10:00:00.000${i}Z` });
    for (let i = 100; i < 305; i++) await seed('p' + i, { status: 'pending', kind: 'song', data: { trackId: i } });
    const cookie = await login();
    const first = await succeeds(get(review, '', { cookie }));
    assert.deepEqual(first.more, { doodles: false, songs: true });
    assert.equal(first.songs.length, 200);
    const ids = first.doodles.map(doodle => doodle.id);
    for (let next = first.next.doodles; next;) {
        const page = await succeeds(get(review, `?kind=doodles&before=${next}`, { cookie }));
        ids.push(...page.items.map(doodle => doodle.id));
        next = page.next;
    }
    assert.deepEqual([ids.length, new Set(ids).size], [230, 230]);
    await fails(get(review, '?kind=doodles&before=x', { cookie }), 400, 'invalid');
    await fails(get(review, '?kind=constructor&before=x', { cookie }), 400, 'invalid');
    await fails(get(review, `?kind=doodles&before=${first.next.doodles}`), 401, 'signed_out');
});

test('the review page needs a valid session', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-02T12:00:00Z') });
    await fails(get(review), 401, 'signed_out');
    for (const action of ['approve', 'hide', 'delete']) await fails(act(action, 'a', ''), 401, 'signed_out');

    const header = await login();
    assert.match(header, /; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict; Secure$/);
    const cookie = header.split(';')[0];
    const [name, value] = cookie.split('=');
    const [expires, signature] = value.split('.');
    await succeeds(get(review, '', { cookie: 'other=1; ' + cookie }));
    for (const forged of [
        `${Number(expires) + 1}.${signature}`, `${expires}.${'A'.repeat(43)}`, `${expires}.`, expires, '', `${expires}.${signature}x`
    ]) {
        await fails(get(review, '', { cookie: `${name}=${forged}` }), 401, 'signed_out');
    }
    t.mock.timers.tick(30 * 24 * 3600 * 1000 - 1000);
    await succeeds(get(review, '', { cookie }));
    t.mock.timers.tick(1000);
    await fails(get(review, '', { cookie }), 401, 'signed_out');
});

test('a new password ends old sessions', async () => {
    const cookie = await login();
    process.env.GUESTBOOK_PASSWORD = 'new one';
    await fails(get(review, '', { cookie }), 401, 'signed_out');
});

test('signing out clears the cookie, and only plain localhost skips Secure', async () => {
    const response = await post(review, { action: 'logout' });
    assert.deepEqual(await response.json(), { ok: true });
    assert.match(response.headers.get('set-cookie'), /^guestbook_session=; Path=\/; Max-Age=0; HttpOnly; SameSite=Strict; Secure$/);
    assert.doesNotMatch(await login({ url: 'http://localhost:8123/api/review' }), /Secure/);
    assert.match(await login({ url: 'http://example.com/api/review' }), /Secure/);
    assert.match(await login({ url: 'https://localhost/api/review' }), /Secure/);
});

test('ten sign in attempts per visitor per day', async () => {
    for (const password of [undefined, '', 5, ['correct horse']]) {
        await fails(post(review, { action: 'login', password }), 400, 'invalid');
    }
    const tries = await Promise.all(Array.from({ length: 12 }, () => post(review, { action: 'login', password: 'nope' })));
    assert.equal(tries.filter(response => response.status === 401).length, 10);
    assert.equal(tries.filter(response => response.status === 429).length, 2);
    assert.ok(tries.every(response => !response.headers.has('set-cookie')));
    await fails(post(review, { action: 'login', password: 'correct horse' }), 429, 'limit');
    await login({ ip: '203.0.113.2' });
    await fails(post(review, { action: 'login', password: 'nope' }, { ip: '203.0.113.3' }), 401, 'wrong_password');
});

test('review actions are checked', async () => {
    const cookie = await login();
    await fails(act('explode', 'a', cookie), 400, 'invalid');
    await fails(act(undefined, 'a', cookie), 400, 'invalid');
    for (const id of [undefined, 5, '', "a' or 1=1", 'a'.repeat(65)]) await fails(act('delete', id, cookie), 400, 'invalid');
    await fails(act('approve', 'unknown', cookie), 404, 'missing');
});

test('the review list puts pending first and always fits in one response', async () => {
    await seed('old-pending', { status: 'pending', at: '2027-01-01T00:00:00.000000Z' });
    await seed('approved');
    await seed('new-pending', { status: 'pending' });
    const cookie = await login();
    const response = await get(review, '', { cookie });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await response.json()).doodles.map(doodle => doodle.id), ['new-pending', 'old-pending', 'approved']);

    const huge = [{ c: 1, p: Array(8000).fill(300) }];
    for (let i = 0; i < 130; i++) await seed('huge' + i, { status: 'pending', data: { strokes: huge } });
    const text = await (await get(review, '', { cookie })).text();
    assert.ok(text.length < 4_000_000);
    assert.ok(JSON.parse(text).doodles.length > 50);
});

test('previews and production never see each other', async () => {
    const { id } = await succeeds(post(guestbook, { strokes }), 201);
    const cookie = await login();
    await succeeds(act('approve', id, cookie));
    for (let i = 0; i < 3; i++) await post(guestbook, { strokes });

    process.env.VERCEL_ENV = 'production';
    assert.equal((await succeeds(get(guestbook))).doodles.length, 0);
    assert.equal((await succeeds(get(review, '', { cookie }))).doodles.length, 0);
    for (const action of ['approve', 'hide', 'delete']) await fails(act(action, id, cookie), 404, 'missing');
    await succeeds(post(guestbook, { strokes }), 201);

    process.env.VERCEL_ENV = 'preview';
    assert.equal((await succeeds(get(guestbook))).doodles.length, 1);
});

test('without a database or password the answer is 503, never memory', async () => {
    useStore(undefined);
    for (const api of [guestbook, songs]) await fails(get(api), 503, 'unavailable');
    await fails(post(guestbook, { strokes }), 503, 'unavailable');
    await fails(post(songs, { trackId: 42 }), 503, 'unavailable');
    await fails(post(review, { action: 'login', password: 'correct horse' }), 503, 'unavailable');

    useStore(store);
    delete process.env.GUESTBOOK_PASSWORD;
    await fails(get(review), 503, 'unavailable');
    await fails(post(review, { action: 'login', password: 'x' }), 503, 'unavailable');
    await fails(act('approve', 'a', ''), 503, 'unavailable');
    await fails(post(guestbook, { strokes }), 503, 'unavailable');

    process.env.VERCEL_ENV = 'production';
    assert.throws(() => useStore(memoryStore()), /local/);
});

test('a broken database gives 503 without details', async () => {
    store.approved = async () => { throw new Error('password authentication failed'); };
    await fails(get(guestbook), 503, 'unavailable');
    store.sweep = async () => { throw new Error('locked'); };
    useStore(store);
    await succeeds(post(guestbook, { strokes }), 201);
});

test('SQL only ever gets visitor data as parameters, and always the scope', async () => {
    const calls = [];
    const sql = postgresStore(async (text, params) => {
        calls.push({ text, params });
        return [];
    });
    const evil = "'; drop table entries; --";
    await sql.hit('preview', evil, '2027-01-02', 3);
    await sql.sweep('preview');
    await sql.insert('preview', { id: evil, kind: 'doodle', name: evil, data: { note: evil } });
    await sql.approved('preview', 'doodle', 13, { at: evil, id: evil });
    await sql.approved('preview', 'doodle', 13);
    await sql.pending('preview', 'song', 200);
    await sql.liked('preview', 12);
    await sql.setStatus('preview', evil, 'approved');
    await sql.remove('preview', evil);
    assert.equal(calls.length, 9);
    for (const { text, params } of calls) {
        assert.doesNotMatch(text, /drop table/);
        assert.match(text, /scope/);
        assert.ok(params.includes('preview'));
        const used = new Set(text.match(/\$\d+/g));
        assert.equal(used.size, params.length);
    }
    assert.match(calls[0].text, /on conflict .* do update set count = limits\.count \+ 1\s+where limits\.count < \$4/);
});

test('the real client sends text and parameters separately', async () => {
    useStore(undefined);
    process.env.GUESTBOOK_DATABASE_URL = 'postgresql://user:pass@ep-test.eu-central-1.aws.neon.tech/db';
    const sent = [];
    globalThis.fetch = async (url, options) => {
        sent.push({ url: String(url), ...JSON.parse(options.body) });
        assert.ok(options.signal instanceof AbortSignal);
        const columns = [['id', 25], ['name', 25], ['data', 3802], ['at', 25]];
        return Response.json({
            command: 'SELECT', rowCount: 1, fields: columns.map(([name, dataTypeID]) => ({ name, dataTypeID })),
            rows: sent.length === 1 ? [] : [['one', '', JSON.stringify({ strokes }), '2027-01-02T10:00:00.123456Z']]
        });
    };
    const { doodles } = await succeeds(get(guestbook));
    assert.deepEqual(doodles, [{ id: 'one', name: '', strokes, createdAt: '2027-01-02T10:00:00.123Z' }]);
    assert.ok(sent.every(call => new URL(call.url).hostname.endsWith('.neon.tech')));
    assert.match(sent[0].query, /^delete from limits/);
    assert.deepEqual(sent[1].params.slice(0, 2), ['preview', 'doodle']);
});

test('the schema can run twice and deployments stay in Frankfurt', () => {
    for (const statement of schema) assert.match(statement, /^(create (table|index)|alter table entries add column) if not exists/);
    const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
    assert.deepEqual(config.regions, ['fra1']);
});
