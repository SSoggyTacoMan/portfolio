// AI CODE START
import { readdir, readFile, writeFile } from 'node:fs/promises';
import MarkdownIt from '../../js/vendor/markdown-it/markdown-it.esm.min.mjs';

const blog = 'https://maarenaurich.com/blog/';
const md = new MarkdownIt({ html: false });
const normalize = md.normalizeLink;
md.normalizeLink = href => {
    try {
        return new URL(normalize(href), blog).href;
    } catch {
        return normalize(href);
    }
};
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const files = (await readdir('blog/posts'))
    .filter(name => /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.test(name))
    .sort().reverse();

const items = [];
for (const file of files) {
    const day = file.slice(0, 10);
    const date = new Date(day + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
        throw new Error('Invalid date in ' + file);
    }
    const source = (await readFile('blog/posts/' + file, 'utf8')).trim();
    const heading = source.match(/^#\s+([^\n]+)/);
    const title = heading ? heading[1].trim() : file.slice(11, -3).replaceAll('-', ' ');
    const body = heading ? source.slice(heading[0].length).trim() : source;
    const link = blog + '#' + file.slice(0, -3);
    items.push(`    <item>
      <title>${escape(title)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <pubDate>${date.toUTCString()}</pubDate>
      <description>${escape(md.render(body).trim())}</description>
    </item>`);
}

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Maaren Aurich</title>
    <link>${blog}</link>
    <atom:link href="${blog}feed.xml" rel="self" type="application/rss+xml"/>
    <description>my blog :D</description>
    <language>en</language>
${items.join('\n')}
  </channel>
</rss>
`;
await writeFile('blog/feed.xml', feed);
await writeFile('blog/posts/index.json', JSON.stringify(files, null, 4) + '\n');
// AI CODE END
