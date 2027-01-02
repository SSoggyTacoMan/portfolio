// Curated from the public GitHub repos: featured projects and their duplicate
// components, empty placeholders, identical mirrors, and unchanged forks are omitted.
// This module is imported only when the homepage archive is first opened.
export const archiveProjects = [
    {
        repo: 'devin-hackatime',
        created: '2026-12-27',
        language: 'Python',
        description: 'A Devin plugin that sends local agent activity to Hackatime as AI coding heartbeats.',
    },
    {
        repo: 'freemilk-wakatime',
        created: '2026-12-27',
        language: 'Python',
        description: 'Sends Hackatime/WakaTime AI coding heartbeats for FreeMilk agent activity.',
    },
    {
        repo: 'safari-userscripts',
        created: '2026-12-26',
        language: 'JavaScript',
        description: 'Eight Firefox extensions ported to Userscripts for Safari.',
    },
    {
        repo: 'n8-lab',
        name: 'other',
        created: '2026-12-25',
        lastCommit: '2026-12-25',
        language: 'Python',
        description: 'A Nokia N8 research and build workspace with firmware audit tools and public CI builds.',
    },
    {
        repo: 'talking-beer-opener',
        created: '2026-12-16',
        language: 'Python',
        description: 'WIP talking beer opener 3D model packs.',
        tags: ['WIP'],
    },
    {
        repo: 'chatframe',
        created: '2026-11-30',
        language: 'JavaScript',
        description: 'Paste a raw chat export and get a clean, read-only chat page with AI reconstruction and password-protected Vercel share links.',
        homepage: 'https://chatframe.ssoggy.com',
    },
    {
        repo: 'ssoggy-status',
        created: '2026-11-28',
        language: 'JavaScript',
        description: 'A status page you host yourself on a Cloudflare Worker.',
    },
    {
        repo: 'pixl',
        created: '2026-09-10',
        description: 'A fork with my changes to the story-driven 2D world where real projects earn Pixels and unlock prizes.',
        homepage: 'https://pixl.hackclub.com',
        fork: true,
    },
    {
        repo: 'ssoggy-alarm',
        created: '2026-06-27',
        description: 'An alarm clock made for Hack Club BLARE!',
    },
    {
        repo: 'MiniMusicLab',
        created: '2026-06-25',
        language: 'TypeScript',
        description: 'A browser-based 16-step beat sequencer with kits, audio imports, and WAV export.',
        homepage: 'https://minimusiclab.ssoggy.me/',
    },
    {
        repo: 'PteroPocket',
        created: '2026-06-23',
        language: 'Dart',
        description: 'A Flutter app for managing Pterodactyl and Hydrodactyl game servers from Android and iPhone.',
    },
    {
        repo: 'TaalSwipe',
        created: '2026-06-09',
        language: 'TypeScript',
        description: 'A swipe game for Dutch spelling, slang, grammar, and word knowledge, built with React Native and Expo.',
        homepage: 'https://ssoggytacoman.github.io/TaalSwipe/',
    },
    {
        repo: 'SlackStatusBot',
        created: '2026-06-03',
        language: 'JavaScript',
        description: 'Syncs Spotify, Last.fm, Steam, Hackatime, or Trakt activity to a Slack status, with an App Home settings UI.',
    },
    {
        repo: 'ssoggy-sprig',
        created: '2026-05-18',
        language: 'JavaScript',
        description: '🍃 My fork of Sprig, a JavaScript web-based game editor for learning to code by making games.',
        homepage: 'https://sprig.hackclub.com',
        fork: true,
    },
    {
        repo: 'Verlanglijst.online-Rekenmachine',
        created: '2025-05-30',
        language: 'JavaScript',
        description: 'Geeft de totaal som voor alle producten in je lijstje op https://verlanglijst.online/',
    },
    {
        repo: 'Character-Counter',
        created: '2025-01-10',
        language: 'Python',
        description: 'My first Python script: a small character counter.',
    },
    {
        repo: 'AgeGuessingApp',
        created: '2025-01-10',
        language: 'Python',
        description: 'A joke age-guessing app.',
    },
];

// AI CODE START
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const githubUrl = 'https://github.com/SSoggyTacoMan?tab=repositories';

function element(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function link(doc, href, text, className = '') {
    const node = element(doc, 'a', className, text);
    node.setAttribute('href', href);
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
    return node;
}

function formatDate(date) {
    const [year, month] = date.split('-').map(Number);
    return `${months[month - 1]} ${year}`;
}

function projectTags(doc, project) {
    const labels = [...(project.tags || [])];
    if (project.fork) labels.push('fork');
    if (project.archived) labels.push('archived');
    if (!labels.length) return null;
    const tags = element(doc, 'span', 'repo-archive-tags');
    for (const label of labels) tags.append(element(doc, 'span', 'repo-archive-tag', label));
    return tags;
}

function projectItem(doc, project, index) {
    const item = element(doc, 'li', 'repo-archive-item');
    item.style.setProperty?.('--i', index);
    const heading = element(doc, 'div', 'repo-archive-heading');
    const displayName = project.name || project.repo;
    const name = link(doc, `https://github.com/SSoggyTacoMan/${project.repo}`, displayName, 'repo-archive-name');
    if (project.name) name.setAttribute('title', project.repo);
    heading.append(name);

    const tags = projectTags(doc, project);
    if (tags) heading.append(tags);

    const description = element(doc, 'p', 'repo-archive-description', project.description);
    const meta = element(doc, 'div', 'repo-archive-meta');
    const dateValue = project.lastCommit || project.created;
    const date = element(doc, 'time', '', formatDate(dateValue));
    date.setAttribute('datetime', dateValue);
    meta.append(date);
    if (project.language) meta.append(element(doc, 'span', '', project.language));
    if (project.homepage) {
        const visit = link(doc, project.homepage, 'visit', 'repo-archive-visit');
        visit.setAttribute('aria-label', `visit ${displayName}`);
        meta.append(visit);
    }
    item.append(heading, description, meta);
    return item;
}

export function renderProjectArchive(details, doc = document) {
    const content = details.querySelector('.repo-archive-content');
    const fallback = details.querySelector('.repo-archive-fallback');
    const loading = details.querySelector('.repo-archive-loading');
    if (!content) return;

    const list = element(doc, 'ol', 'repo-archive-list');
    list.setAttribute('aria-label', 'Older public repositories');
    for (const [index, project] of archiveProjects.entries()) {
        list.append(projectItem(doc, project, index));
    }

    const more = element(doc, 'p', 'repo-archive-github');
    more.append(link(doc, githubUrl, 'all public repos on GitHub'));
    content.replaceChildren(list, more);
    content.hidden = false;
    if (fallback) fallback.hidden = true;
    if (loading) loading.hidden = true;
    details.setAttribute('aria-busy', 'false');
}
// AI CODE END
