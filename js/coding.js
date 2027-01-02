import { calm, countUp, el } from './shared.js';
import { fetchWithTimeout } from './timeout.js?v=2';
import { updateFavicon } from './favicon.js';

function whenSeen(target, run) {
    new IntersectionObserver(([e], watcher) => {
        if (!e.isIntersecting) return;
        watcher.disconnect();
        target.classList.add('seen');
        if (run) run();
    }, { rootMargin: '0px 0px -60px' }).observe(target);
}

const pageSettled = new Promise(resolve => {
    const settle = () => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(resolve, { timeout: 1500 });
        else setTimeout(resolve, 300);
    };
    if (document.readyState === 'complete') settle();
    else addEventListener('load', settle, { once: true });
});

// Below-the-fold stats should not compete with the hero and music requests, but
// waiting for the scroll alone would insert them while a nav link is scrolling
// past, and the page would stop short of its target.
// The fallback keeps this module usable on pages without the homepage landmarks.
function whenNear(target, run) {
    let started = false;
    const start = () => {
        if (started) return;
        started = true;
        Promise.resolve().then(run).catch(() => {});
    };
    if (!target || typeof IntersectionObserver === 'undefined') {
        start();
        return;
    }
    const watcher = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        watcher.disconnect();
        start();
    }, { rootMargin: '240px 0px' });
    watcher.observe(target);
    pageSettled.then(() => {
        watcher.disconnect();
        start();
    });
}

async function getJson(url) {
    const res = await fetchWithTimeout(url, {}, 10000);
    if (!res.ok) throw new Error();
    return res.json();
}

const hackatime = 'https://hackatime.hackclub.com/api/v1/users/4651';
// Match the latest session to a public card, never display raw Hackatime names.
let featured;
function projectLink(source) {
    const link = el('a', '', source.textContent.trim());
    link.href = source.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
}

function watchCoding() {
    const status = document.getElementById('coding-live');
    const recent = 3 * 60 * 1000;
    function setLive(live) {
        status.hidden = !live;
        updateFavicon({ coding: live });
    }
    const text = status.querySelector('.coding-text');
    let shown, checked;
    function render(source) {
        if (shown === source) return;
        shown = source;
        if (source) text.replaceChildren('coding on ', projectLink(source), ' rn');
        else text.textContent = 'coding right now';
    }

    let poll, expiry, request;

    async function check() {
        clearTimeout(poll);
        request?.abort();
        request = null;

        const controller = new AbortController();
        request = controller;
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            // Include the preceding session even if only its end falls in the live window.
            const start = new Date(Date.now() - recent - 120000).toISOString();
            const res = await fetch(hackatime + '/heartbeats/spans?start_date=' + start, {
                signal: controller.signal, cache: 'no-store'
            });
            if (!res.ok) throw new Error();
            const { spans } = await res.json();
            if (controller.signal.aborted) return;
            const last = Math.max(0, ...spans.map(span => span.end_time * 1000));
            const remaining = last + recent - Date.now();
            clearTimeout(expiry);
            setLive(remaining > 0 && remaining <= recent + 10000);
            if (status.hidden) return;
            // Hide at expiry, then recheck so newer activity can relight the icon.
            expiry = setTimeout(() => { setLive(false); check().catch(() => {}); }, remaining);
            // Project timestamps have second precision. Recheck each new session,
            // even when two sessions end within the same second.
            const second = Math.floor(last / 1000);
            if (checked !== last && (checked != null || featured?.second !== second)) {
                try {
                    await loadProjects();
                } catch {
                    if (!controller.signal.aborted) render(null);
                    return;
                }
                if (controller.signal.aborted) return;
            }
            checked = last;
            render(featured?.second === second ? featured.source : null);
        } catch {
            if (request === controller) {
                clearTimeout(expiry);
                setLive(false);
            }
        } finally {
            clearTimeout(timeout);
            if (request === controller) poll = setTimeout(check, 30000);
        }
    }

    // Keep polling for the favicon even when the header is offscreen or the tab is hidden.
    new IntersectionObserver(check, { rootMargin: '120px' }).observe(status.parentElement);
    document.addEventListener('visibilitychange', check);
}
watchCoding();

const day = 86400;
const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function duration(seconds) {
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (!minutes) return seconds ? '<1m' : '0m';
    return [hours && hours + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ');
}

async function drawTimeline(panel, names, last) {
    // End on the last active UTC date so older projects still show useful history.
    const end = (Math.floor(last / 1000 / day) + 1) * day;
    const start = end - 28 * day;
    const query = new URLSearchParams({
        filter_by_project: names.join(','),
        start_date: new Date(start * 1000).toISOString(),
        end_date: new Date(end * 1000).toISOString()
    });
    const { spans } = await getJson(hackatime + '/heartbeats/spans?' + query);
    const days = Array(28).fill(0);
    for (const { start_time, end_time } of spans) {
        let t = Math.max(start, start_time);
        while (t < Math.min(end, end_time)) {
            const i = Math.floor((t - start) / day);
            const next = Math.min(end_time, start + (i + 1) * day);
            days[i] += next - t;
            t = next;
        }
    }

    const peak = Math.max(...days);
    if (!peak) {
        panel.textContent = 'No recent sessions';
        return;
    }
    const label = i => dateLabel.format((start + i * day) * 1000);
    const count = days.filter(Boolean).length;
    const total = count + (count === 1 ? ' active day' : ' active days') + ' · 4 weeks';
    const title = el('div', '', total);
    const graph = el('div', 'timeline-bars');
    days.forEach((value, i) => {
        const bar = el('i');
        bar.style.setProperty('--height', value / peak * 100 + '%');
        if (value) bar.style.setProperty('--bar', '#77b6ff');
        bar.onpointerenter = () => title.textContent = label(i) + ' · ' + duration(value);
        graph.append(bar);
    });
    graph.onpointerleave = e => {
        if (e.pointerType === 'mouse') title.textContent = total;
    };
    panel.replaceChildren(title, graph, el('div', 'timeline-dates', el('span', '', label(0)), el('span', '', label(27))));
}

let active;
function addTimeline(card, names, last, time) {
    const button = el('button', 'project-time', time);
    button.type = 'button';
    button.setAttribute('aria-label', time + ' on Hackatime, show activity');
    button.setAttribute('aria-expanded', 'false');
    const panel = el('div', 'timeline', 'Loading activity…');
    panel.setAttribute('aria-live', 'polite');
    panel.onpointerdown = e => e.preventDefault();
    const wrap = el('div', 'project-activity', button, panel);
    const close = () => {
        wrap.classList.remove('open');
        button.setAttribute('aria-expanded', 'false');
        active = null;
    };
    let loaded = false;
    function open() {
        active?.close();
        active = { wrap, close };
        wrap.classList.add('open');
        button.setAttribute('aria-expanded', 'true');
        if (loaded) return;
        loaded = true;
        drawTimeline(panel, names, last).catch(() => {
            panel.textContent = 'Activity unavailable';
            loaded = false;
        });
    }
    wrap.onpointerenter = e => {
        if (e.pointerType === 'mouse') open();
    };
    wrap.onpointerleave = e => {
        if (e.pointerType === 'mouse' && active?.wrap === wrap) close();
    };
    button.onclick = e => {
        if (active?.wrap !== wrap) open();
        else if (e.pointerType !== 'mouse' || !e.detail) close();
    };
    button.onblur = () => { if (active?.wrap === wrap) close(); };
    wrap.dataset.last = last;
    card.append(wrap);
}

document.addEventListener('pointerdown', e => {
    if (active && !active.wrap.contains(e.target)) active.close();
});
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') active?.close();
});

let loadingProjects;
function loadProjects() {
    // Share the first request between the header and the project cards.
    loadingProjects ??= refreshProjects().finally(() => loadingProjects = null);
    return loadingProjects;
}

async function refreshProjects() {
    const cards = [...document.querySelectorAll('[data-hackatime]')];
    const aliases = cards.map(card => card.dataset.hackatime.split('|'));
    const query = new URLSearchParams({ projects: aliases.flat().join(',') });
    const { projects } = await getJson(hackatime + '/projects/details?' + query);
    let latest = 0;
    let current;
    cards.forEach((card, i) => {
        const matches = projects.filter(p => aliases[i].includes(p.name));
        const seconds = matches.reduce((sum, p) => sum + p.total_seconds, 0);
        const last = Math.max(...matches.map(p => Date.parse(p.last_heartbeat) || 0));
        const old = card.querySelector('.project-activity');
        if (old && old.dataset.last !== String(last)) {
            if (active?.wrap === old) active.close();
            old.remove();
        }
        if (!seconds || !last) return;
        if (!old?.isConnected) addTimeline(card, matches.map(p => p.name), last, duration(seconds));
        if (last > latest) {
            latest = last;
            current = card.querySelector(':scope > a');
        }
    });
    featured = current && { source: current, second: Math.floor(latest / 1000) };
    const building = document.getElementById('building');
    building.hidden = !current || Date.now() - latest > 7 * day * 1000;
    if (building.hidden || building.querySelector('a')?.href === current.href) return;
    building.replaceChildren('currently building ', projectLink(current));
}

async function loadHours() {
    const { data } = await getJson(hackatime + '/stats?features=languages');
    const icons = { 'JavaScript': 'javascript', 'Python': 'python', 'TypeScript': 'typescript', 'Rust': 'rust', 'CSS': 'css3', 'Java': 'openjdk', 'Kotlin': 'kotlin', 'QML': 'qt', 'HTML': 'html5', 'C++': 'cplusplus', 'C': 'c', 'Swift': 'swift', 'Astro': 'astro', 'OpenSCAD': 'openscad' };
    const total = Math.floor(data.total_seconds / 3600);
    if (!total) return;

    const hours = document.getElementById('hours');
    const number = el('b', '', total.toLocaleString('en'));
    number.dataset.count = total;
    hours.append(number, el('span', '', 'hours on hackatime'));
    hours.hidden = false;
    whenSeen(hours, () => countUp(number));

    const top = data.languages.filter(l => icons[l.name]).slice(0, 5);
    if (!top.length || !top[0].total_seconds) return;
    const bars = document.getElementById('bars');
    bars.append(...top.map(({ name, total_seconds, color }, i) => {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        use.setAttribute('href', 'images/icons/sprite.svg#' + icons[name]);
        icon.setAttribute('aria-hidden', true);
        icon.append(use);
        const bar = el('i');
        bar.style.setProperty('--color', color);
        bar.style.setProperty('--width', total_seconds / top[0].total_seconds * 100 + '%');
        bar.style.setProperty('--i', i);
        return el('li', '', icon, el('span', '', name), bar, el('span', '', Math.round(total_seconds / 3600) + 'h'));
    }));
    bars.hidden = false;
    whenSeen(bars);
}

async function loadCommits() {
    const { total, contributions: days } = await getJson('https://github-contributions-api.jogruber.de/v4/SSoggyTacoMan?y=last');
    if (!days.length) return;
    const nice = date => dateLabel.format(new Date(date));
    const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
    const counts = new Intl.NumberFormat('en');
    const cells = document.createDocumentFragment();
    const heat = document.getElementById('heat');
    const label = document.getElementById('commits-day');

    // levels by rank, so one crazy day doesn't make the rest look empty
    const busy = days.map(d => d.count).filter(Boolean).sort((a, b) => a - b);
    const level = count => count && 1 + [0.4, 0.7, 0.9].filter(q => count > busy[Math.floor(busy.length * q)]).length;

    const offset = (new Date(days[0].date).getUTCDay() + 6) % 7;
    const old = Math.max(0, Math.ceil((offset + days.length) / 7) - 26);
    heat.style.setProperty('--skip-phone', old);
    let month = days[0].date.slice(0, 7);
    days.forEach(({ date, count }, i) => {
        const col = Math.floor((offset + i) / 7) + 1;
        const place = (node, row) => {
            node.style.setProperty('--col', col);
            node.style.setProperty('--row', row);
            node.classList.toggle('old', col <= old);
            cells.append(node);
        };
        if (date.slice(0, 7) !== month) {
            month = date.slice(0, 7);
            place(el('span', days.length - i <= 14 ? 'edge' : '', monthLabel.format(new Date(date)).slice(0, 3)), 1);
        }
        const cell = el('i');
        cell.dataset.level = level(count);
        cell.dataset.day = counts.format(count) + ' on ' + nice(date);
        place(cell, (offset + i) % 7 + 2);
    });

    heat.append(cells);
    const best = days.reduce((a, b) => b.count > a.count ? b : a);
    const record = 'most in one day: ' + best.count.toLocaleString('en') + ' on ' + nice(best.date);
    label.textContent = record;
    heat.addEventListener('pointerover', e => label.textContent = e.target.dataset.day || record);
    heat.addEventListener('pointerleave', () => label.textContent = record);

    let ripple = [];
    const phone = matchMedia('(max-width: 640px)');
    heat.addEventListener('click', e => {
        if (!e.target.dataset.day || calm.matches) return;
        ripple.forEach(animation => animation.cancel());
        ripple = [];
        const at = cell => [+cell.style.getPropertyValue('--col'), +cell.style.getPropertyValue('--row')];
        const [x, y] = at(e.target);
        const visible = [...heat.querySelectorAll('i')].filter(cell => !phone.matches || !cell.classList.contains('old'));
        for (const cell of visible) {
            const [cx, cy] = at(cell);
            const distance = Math.hypot(cx - x, cy - y);
            if (distance > 5) continue;
            ripple.push(cell.animate([{}, { transform: 'scale(1.35)', opacity: 0.5 }, {}], { duration: 350, delay: distance * 28, easing: 'ease-out' }));
        }
    });

    const text = total.lastYear.toLocaleString('en') + ' github contributions in the last year';
    document.getElementById('commits-total').textContent = text;
    heat.setAttribute('aria-label', text);
    document.getElementById('commits').hidden = false;
    whenSeen(heat);
}

const statsHeading = document.getElementById('coding-stats');
const projectsHeading = document.querySelector?.('.project-heading');
whenNear(statsHeading, loadHours);
whenNear(statsHeading, loadCommits);
whenNear(projectsHeading, loadProjects);
setInterval(() => {
    if (!document.hidden) loadProjects().catch(() => {});
}, 5 * 60 * 1000);
