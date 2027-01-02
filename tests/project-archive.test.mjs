// AI CODE START
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { El } from './dom.mjs';
import { archiveProjects, renderProjectArchive } from '../js/project-archive.js';

const doc = { createElement: tag => new El(tag) };

function fixture() {
    const details = new El('details');
    const fallback = new El('p');
    fallback.className = 'repo-archive-fallback';
    const loading = new El('p');
    loading.className = 'repo-archive-loading';
    loading.hidden = true;
    const content = new El('div');
    content.className = 'repo-archive-content';
    content.hidden = true;
    details.append(fallback, loading, content);
    return { details, fallback, loading, content };
}

test('archive data is curated, unique, and newest first', () => {
    assert.equal(archiveProjects.length, 17);
    assert.equal(new Set(archiveProjects.map(project => project.repo)).size, archiveProjects.length);
    for (let i = 1; i < archiveProjects.length; i++) {
        assert.ok(archiveProjects[i - 1].created >= archiveProjects[i].created);
    }
    const excluded = new Set([
        'BetterZermelo', 'register', 'pixl-1', 'spicylyrics-mobile', 'spicy-lyrics',
        'adrafinil', 'slick', 'orchard', 'librespot', 'SSoggyTacoMan_dino_boi',
        'Tiktok-Revanced', 'WatchWaterEjector', 'spicy-remote',
        'symbslack', 'belle-chat', 'symspot', 'symbiscord', 'jolly-homepage', 'gemairo',
    ]);
    for (const project of archiveProjects) {
        assert.ok(!excluded.has(project.repo), project.repo);
        assert.match(project.description, /\S/);
        assert.match(project.created, /^\d{4}-\d{2}-\d{2}$/);
    }
    assert.deepEqual(archiveProjects.filter(project => project.fork).map(project => project.repo).sort(), [
        'pixl', 'ssoggy-sprig',
    ]);
    assert.deepEqual(archiveProjects.filter(project => project.archived), []);
    const other = archiveProjects.find(project => project.repo === 'n8-lab');
    assert.equal(other.name, 'other');
    assert.equal(other.lastCommit, '2026-12-25');
});

test('archive renders only when asked and keeps fallback out of the way', () => {
    const { details, fallback, loading, content } = fixture();
    assert.equal(content.hidden, true);
    assert.equal(content.children.length, 0);

    renderProjectArchive(details, doc);

    assert.equal(content.hidden, false);
    assert.equal(fallback.hidden, true);
    assert.equal(loading.hidden, true);
    assert.equal(details.getAttribute('aria-busy'), 'false');
    const items = content.querySelectorAll('.repo-archive-item');
    assert.equal(items.length, archiveProjects.length);
    assert.equal(content.querySelectorAll('.repo-archive-list').length, 1);
    assert.equal(content.querySelector('.repo-archive-list').tagName, 'OL');
    assert.ok(items.every(item => item.tagName === 'LI'));
    assert.equal(content.querySelector('.repo-archive-github').querySelectorAll('a').length, 1);

    for (const anchor of content.querySelectorAll('a')) {
        assert.equal(anchor.getAttribute('target'), '_blank');
        assert.equal(anchor.getAttribute('rel'), 'noopener noreferrer');
        assert.match(anchor.getAttribute('href'), /^https:\/\//);
    }
});

test('archive labels forks and optional project links', () => {
    const { details, content } = fixture();
    renderProjectArchive(details, doc);
    const items = content.querySelectorAll('.repo-archive-item');
    const byName = name => items.find(item => item.querySelector('.repo-archive-name').textContent === name);

    assert.deepEqual(byName('pixl').querySelectorAll('.repo-archive-tag').map(tag => tag.textContent), ['fork']);
    assert.deepEqual(byName('talking-beer-opener').querySelectorAll('.repo-archive-tag').map(tag => tag.textContent), ['WIP']);
    assert.equal(byName('chatframe').querySelector('.repo-archive-visit').getAttribute('href'), 'https://chatframe.ssoggy.com');
    const other = byName('other');
    assert.equal(other.querySelector('.repo-archive-name').getAttribute('href'), 'https://github.com/SSoggyTacoMan/n8-lab');
    assert.equal(other.querySelector('.repo-archive-name').getAttribute('title'), 'n8-lab');
    assert.equal(other.querySelector('.repo-archive-visit'), null);
    assert.equal(other.querySelector('time').getAttribute('datetime'), '2026-12-25');
    assert.equal(other.querySelector('time').textContent, 'Dec 2026');
});

test('homepage keeps the requested project order and a lazy no-JS archive fallback', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const lists = [...html.matchAll(/<ul class="projects">([\s\S]*?)<\/ul>/g)].map(match =>
        [...match[1].matchAll(/<li\b[^>]*data-hackatime="([^"]+)"/g)].map(item => item[1].split('|')[0])
    );
    assert.deepEqual(lists, [
        ['yamper', 'spotifast', 'tidelight', 'tmx-mac', 'AI-Chat-Export'],
        ['SSoggyPvP-Manager', 'SSoggySouls-for-Hardcore', 'Symbian', 'spicy lyrics wearos', 'dashexcel', 'chicen-nugget-bot', 'branch', 'portfolio'],
    ]);
    assert.match(html, /show 8 more projects/);

    const more = html.indexOf('<details class="more-projects">');
    const archive = html.indexOf('<details class="repo-archive">');
    const status = html.indexOf('<p class="status">');
    assert.ok(more >= 0 && archive > more && status > archive);
    assert.match(html, /repo-archive-fallback[\s\S]*https:\/\/github\.com\/SSoggyTacoMan\?tab=repositories/);
    assert.match(html, /repo-archive-content" hidden/);
    assert.ok(!html.includes('js/project-archive.js'));
    assert.ok(!html.includes('devin-hackatime'));
    assert.ok(!html.includes('<details class="archive">'));
});
// AI CODE END
