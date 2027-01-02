import { timeDifference } from './time.js';
import { calm, el } from './shared.js';
import { fetchWithTimeout } from './timeout.js?v=1';

const clock = document.getElementById('clock');
const clockFormat = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });

/* AI CODE START */
const times = document.getElementById('times');
const compare = document.getElementById('compare');
const local = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit' });
const city = local.resolvedOptions().timeZone?.split('/').pop().replaceAll('_', ' ') || 'your time';

function compareTimes(now) {
    times.replaceChildren(
        el('div', '', 'Amsterdam', el('b', '', clockFormat.format(now))),
        el('div', '', city, el('b', '', local.format(now))),
        el('small', '', timeDifference(now))
    );
}

function positionTimes() {
    const rect = clock.getBoundingClientRect();
    times.style.left = Math.max(10, Math.min(innerWidth - 250, rect.left - 100)) + 'px';
    times.style.top = (rect.bottom + 12 + 142 < innerHeight ? rect.bottom + 12 : Math.max(8, rect.top - 154)) + 'px';
}
times.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    compareTimes(Date.now());
    positionTimes();
});
addEventListener('resize', () => { if (!compare.disabled && times.matches(':popover-open')) positionTimes(); });
addEventListener('scroll', () => { if (!compare.disabled && times.matches(':popover-open')) times.hidePopover(); }, { passive: true });
let clockTimer;
function updateClock() {
    clearTimeout(clockTimer);
    if (document.hidden) return;
    const now = Date.now();
    if (!compare.disabled && times.matches(':popover-open')) compareTimes(now);
    const time = clockFormat.format(now);
    const before = clock.dateTime;
    clock.dateTime = time;
    if (!before || before.length !== time.length) {
        clock.replaceChildren(...[...time].map(ch => el('span', '', ch)));
    } else if (before !== time) {
        // Every minute moves forward one tick, including 59 → 00 and midnight.
        [...time].forEach((ch, i) => {
            if (before[i] === ch) return;
            const digit = clock.children[i];
            digit.textContent = ch;
            if (calm.matches || !/\d/.test(ch)) return;
            const strip = el('span', 'clock-strip');
            strip.dataset.digits = before[i] + '\n' + ch;
            strip.setAttribute('aria-hidden', 'true');
            digit.append(strip);
            const tick = strip.animate(
                [{ transform: 'translateY(0)' }, { transform: 'translateY(-50%)' }],
                { duration: 400, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'both' }
            );
            tick.onfinish = tick.oncancel = () => strip.remove();
        });
    }
    clockTimer = setTimeout(updateClock, 60000 - now % 60000);
}

updateClock();
compare.disabled = typeof times.showPopover !== 'function';
document.addEventListener('visibilitychange', updateClock);

/* AI CODE END */
async function updateFooter() {
    try {
        const res = await fetchWithTimeout('https://api.github.com/repos/SSoggyTacoMan/portfolio/commits?sha=main&per_page=5', {}, 8000);
        if (!res.ok) return;
        const recent = await res.json();
        if (!Array.isArray(recent) || !recent.length) return;
        const { sha, html_url, commit } = recent[0];
        const changes = document.getElementById('changes');
        changes.querySelector('ul').replaceChildren();
        for (const item of recent) {
            const row = el('a', '', item.commit.message.split('\n')[0]);
            row.href = item.html_url;
            changes.querySelector('ul').append(el('li', '', row));
        }
        changes.hidden = false;
        const date = new Date(commit.committer.date).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
        const link = document.getElementById('commit');
        link.href = html_url;
        link.textContent = sha.slice(0, 7);
        document.getElementById('updated').textContent = date;
        document.getElementById('built').hidden = false;
    } catch (e) {}
}

// The footer is below the fold; don't spend bandwidth on it during the hero load.
const footer = document.querySelector('.footer');
if (footer && typeof IntersectionObserver !== 'undefined') {
    const watcher = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        watcher.disconnect();
        updateFooter();
    }, { rootMargin: '240px 0px' });
    watcher.observe(footer);
} else {
    updateFooter();
}

const moreProjects = document.querySelector('.more-projects');
const summary = moreProjects.querySelector('summary');
const collapse = el('button', '', 'show less');
collapse.type = 'button';
collapse.addEventListener('click', () => {
    const top = collapse.getBoundingClientRect().top;
    moreProjects.open = false;
    summary.focus({ preventScroll: true });
    // Keep the toggle under the same finger after removing eight cards.
    window.scrollBy(0, summary.getBoundingClientRect().top - top);
});
moreProjects.append(collapse);

// Keep the archive data out of the initial page load; native details still
// provides a usable GitHub fallback when JavaScript is unavailable.
const repoArchive = document.querySelector('.repo-archive');
if (repoArchive) {
    let archiveRequest;
    repoArchive.addEventListener('toggle', () => {
        if (!repoArchive.open || archiveRequest) return;
        const loading = repoArchive.querySelector('.repo-archive-loading');
        if (loading) loading.hidden = false;
        repoArchive.setAttribute('aria-busy', 'true');
        archiveRequest = import('./project-archive.js?v=4')
            .then(({ renderProjectArchive }) => renderProjectArchive(repoArchive))
            .catch(() => {
                archiveRequest = undefined;
                if (loading) loading.hidden = true;
                repoArchive.setAttribute('aria-busy', 'false');
            });
    });
}

const nav = document.querySelector('.floating');
const progress = document.querySelector('.scroll-progress');
const progressQuery = matchMedia('(max-width: 700px)');
const navLinks = [...nav.querySelectorAll('a[href^="#"]')];
const navSections = navLinks.map(link => document.getElementById(link.hash.slice(1))).filter(Boolean);
let previousY = 0, scrollFrame = null, currentSection = '';

// A soft pill glides between the nav links as the active section changes.
const navMarker = el('span', 'nav-marker');
navMarker.setAttribute('aria-hidden', 'true');
nav.prepend(navMarker);
let markerFrame = 0;
function placeNavMarker(instant = false) {
    markerFrame = 0;
    const link = navLinks.find(link => link.hash === '#' + currentSection);
    if (!link || !link.offsetWidth) {
        navMarker.classList.remove('ready');
        return;
    }
    const first = !navMarker.classList.contains('ready');
    if (instant || first) navMarker.style.transition = 'none';
    navMarker.style.setProperty('--x', link.offsetLeft - 8 + 'px');
    navMarker.style.setProperty('--w', link.offsetWidth + 16 + 'px');
    navMarker.classList.add('ready');
    if (instant || first) requestAnimationFrame(() => navMarker.style.removeProperty('transition'));
}

function updateCurrentSection() {
    let id = navSections[0]?.id || '';
    for (const section of navSections) {
        if (section.getBoundingClientRect().top <= 120) id = section.id;
    }
    if (id === currentSection) return;
    currentSection = id;
    for (const link of navLinks) {
        if (link.hash === '#' + id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
    if (!markerFrame) markerFrame = requestAnimationFrame(() => placeNavMarker());
}

function followScroll() {
    if (scrollFrame != null) return;
    scrollFrame = requestAnimationFrame(() => {
        scrollFrame = null;
        const y = Math.max(0, scrollY);
        if (progress && progressQuery.matches) {
            const max = document.documentElement.scrollHeight - innerHeight;
            const ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
            document.documentElement.style.setProperty('--scroll-progress', ratio.toFixed(4));
            progress.classList.toggle('visible', y > 60);
        } else if (progress?.classList.contains('visible')) {
            // The bar is mobile-only; don't leave desktop scroll frames doing
            // style work for an element that cannot be seen.
            progress.classList.remove('visible');
            document.documentElement.style.removeProperty('--scroll-progress');
        }
        if (Math.abs(y - previousY) < 10 && y > 0) return;
        nav.classList.toggle('scrolled', y > 80);
        nav.classList.toggle('tucked', y > 80 && y > previousY);
        previousY = y;
        updateCurrentSection();
    });
}
addEventListener('scroll', followScroll, { passive: true });
addEventListener('resize', followScroll);
progressQuery.addEventListener?.('change', followScroll);
addEventListener('resize', () => placeNavMarker(true));
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => placeNavMarker(true)).observe(nav);
document.fonts?.ready.then(() => placeNavMarker(true));
followScroll();
