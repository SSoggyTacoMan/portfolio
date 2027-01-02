// AI CODE START
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../.github/scripts/blog.mjs', import.meta.url));

async function fixture(t, posts) {
    const cwd = await mkdtemp(join(tmpdir(), 'blog-test-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await mkdir(join(cwd, 'blog/posts'), { recursive: true });
    for (const [name, source] of Object.entries(posts)) {
        await writeFile(join(cwd, 'blog/posts', name), source);
    }
    return cwd;
}

function runBlog(cwd) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script], {
            cwd,
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', chunk => { stderr += chunk; });
        child.on('error', reject);
        child.on('close', code => resolve({ code, stderr }));
    });
}

test('writes posts newest first and ignores non-post filenames', async t => {
    const cwd = await fixture(t, {
        '2024-01-02-oldest.md': '# Oldest\n\nOld body.',
        '2026-01-01-newest.md': '# Newest\n\nNew body.',
        '2025-05-06-middle.md': '# Middle\n\nMiddle body.',
        'notes.md': '# Ignored',
    });
    const result = await runBlog(cwd);
    assert.equal(result.code, 0, result.stderr);

    const files = JSON.parse(await readFile(join(cwd, 'blog/posts/index.json'), 'utf8'));
    assert.deepEqual(files, [
        '2026-01-01-newest.md',
        '2025-05-06-middle.md',
        '2024-01-02-oldest.md',
    ]);

    const feed = await readFile(join(cwd, 'blog/feed.xml'), 'utf8');
    const positions = ['Newest', 'Middle', 'Oldest'].map(title =>
        feed.indexOf(`<title>${title}</title>`));
    assert.ok(positions.every(position => position >= 0));
    assert.ok(positions[0] < positions[1] && positions[1] < positions[2]);
});

test('escapes titles and rendered Markdown for XML', async t => {
    const cwd = await fixture(t, {
        '2026-01-02-escaping.md': '# A & <B> > C\n\nHello & <world>',
    });
    const result = await runBlog(cwd);
    assert.equal(result.code, 0, result.stderr);

    const feed = await readFile(join(cwd, 'blog/feed.xml'), 'utf8');
    assert.ok(feed.includes('<title>A &amp; &lt;B&gt; &gt; C</title>'));
    assert.ok(feed.includes(
        '<description>&lt;p&gt;Hello &amp;amp; &amp;lt;world&amp;gt;&lt;/p&gt;</description>'));
});

for (const file of [
    '2023-02-29-not-a-leap-year.md',
    '2024-02-30-not-a-real-day.md',
    '2024-13-01-not-a-real-month.md',
]) {
    test(`rejects invalid date in ${file} without writing outputs`, async t => {
        const cwd = await fixture(t, { [file]: '# Invalid' });
        const result = await runBlog(cwd);
        assert.notEqual(result.code, 0);
        assert.ok(result.stderr.includes(`Invalid date in ${file}`), result.stderr);
        await Promise.all(['blog/feed.xml', 'blog/posts/index.json'].map(path =>
            assert.rejects(access(join(cwd, path)), { code: 'ENOENT' })));
    });
}
// AI CODE END
