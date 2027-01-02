// AI CODE START
import { readFileSync } from 'node:fs';
import { landscapes } from '../js/photos.js';

// Keep the full page intact. Only the preview image and its caption change.
const home = readFileSync('index.html', 'utf8');
const blog = readFileSync('blog/index.html', 'utf8');
const photos = readFileSync('photos/index.html', 'utf8');
const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

// Each warm function instance uses every landscape once before refilling.
const remaining = [];

export function GET(request) {
    const section = new URL(request.url).searchParams.get('section');
    const page = section === 'blog' ? blog : section === 'photos' ? photos : home;
    if (!remaining.length) remaining.push(...landscapes);
    const index = Math.floor(Math.random() * remaining.length);
    const [id, caption] = remaining.splice(index, 1)[0];
    const image = `https://images.unsplash.com/${id}?w=1200&amp;h=630&amp;fit=crop&amp;fm=jpg&amp;q=80`;
    const alt = caption.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    const html = page
        .replace(/(property="og:image" content=")[^"]*/, (_, prefix) => prefix + image)
        .replace(/(property="og:image:alt" content=")[^"]*/, (_, prefix) => prefix + alt);

    return new Response(html, { headers });
}

export function HEAD() {
    return new Response(null, { headers });
}
// AI CODE END