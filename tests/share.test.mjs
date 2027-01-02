import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GET, HEAD } from '../api/share.mjs';
import { landscapes } from '../js/photos.js';

const route = JSON.parse(readFileSync('vercel.json', 'utf8')).routes.find(r => r.dest?.startsWith('/api/share'));
const path = new RegExp(route.src);
const agent = new RegExp(route.has.find(h => h.key === 'user-agent').value);

test('only chat crawlers on site pages use the preview function', () => {
    for (const ua of ['Mozilla/5.0 (compatible; Discordbot/2.0)', 'Slackbot-LinkExpanding 1.0', 'WhatsApp/2.0']) {
        assert.match(ua, agent);
    }
    assert.doesNotMatch('Mozilla/5.0 AppleWebKit/605.1.15 Safari/605.1.15', agent);
    for (const url of ['/blog/feed.xml', '/blog/posts/index.json', '/photos.js', '/api/share', '/404.html']) {
        assert.doesNotMatch(url, path);
    }
});

test('previews keep each page intact and cycle through photos with matching alt text', async () => {
    const pages = [
        ['/', 'index.html'], ['/index.html', 'index.html'],
        ['/photos/', 'photos/index.html'], ['/photos', 'photos/index.html'],
        ['/blog/', 'blog/index.html'], ['/blog/index.html', 'blog/index.html'],
    ];
    const seen = new Map();
    const withoutImage = html => html.replace(/<meta property="og:image(?::alt)?" [^>]+>/g, '');
    assert.equal(HEAD().body, null);
    for (let i = 0; i < landscapes.length; i++) {
        const [page, file] = pages[i % pages.length];
        const dest = page.replace(path, route.dest);
        const response = GET(new Request(new URL(dest, 'https://maarenaurich.com')));
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const html = await response.text();
        const original = readFileSync(file, 'utf8');
        assert.equal(withoutImage(html), withoutImage(original));
        const image = new URL(html.match(/property="og:image" content="([^"]+)"/)[1].replaceAll('&amp;', '&'));
        assert.equal(image.origin, 'https://images.unsplash.com');
        assert.equal(image.searchParams.get('w'), '1200');
        assert.equal(image.searchParams.get('h'), '630');
        const id = image.pathname.slice(1);
        const alt = html.match(/property="og:image:alt" content="([^"]+)"/)[1];
        seen.set(id, alt);
    }
    assert.deepEqual(seen, new Map(landscapes));
    assert.equal(GET(new Request('https://maarenaurich.com/')).status, 200);
});

test('unknown section names fall back to the homepage', async () => {
    for (const section of ['constructor', 'toString', 'nope']) {
        const response = GET(new Request('https://example.com/api/share?section=' + section));
        assert.match(await response.text(), /id="music"/);
    }
});
