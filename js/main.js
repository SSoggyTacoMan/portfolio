import { timeDifference } from './time.js';
import { calm, el } from './shared.js';
import { fetchWithTimeout } from './timeout.js?v=2';

const clock = document.getElementById('clock');
const clockFormat = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });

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
        void updateFooter();
    }, { rootMargin: '240px 0px' });
    watcher.observe(footer);
} else {
    void updateFooter();
}

const moreProjects = document.querySelector('.more-projects');
const summary = moreProjects.querySelector('summary');
const collapse = el('button', '', 'show less');
collapse.type = 'button';
collapse.addEventListener('click', () => {
    const top = collapse.getBoundingClientRect().top;
    // Collapse in one step here; animating would fight the scroll correction.
    moreProjects.classList.add('snap');
    moreProjects.open = false;
    summary.focus({ preventScroll: true });
    // Keep the toggle under the same finger after removing eight cards.
    window.scrollBy(0, summary.getBoundingClientRect().top - top);
    requestAnimationFrame(() => moreProjects.classList.remove('snap'));
});
moreProjects.append(collapse);

// Deal the cards out from under the button, one after the other.
moreProjects.addEventListener('toggle', () => {
    if (!moreProjects.open || calm.matches) return;
    const from = summary.getBoundingClientRect();
    const middle = from.left + from.width / 2;
    let order = 0;
    for (const card of moreProjects.querySelectorAll('.projects > li')) {
        const box = card.getBoundingClientRect();
        // Anything further down is revealed by scrolling instead.
        if (!box.width || box.top > innerHeight + 80) continue;
        const x = (middle - box.left - box.width / 2) * 0.75;
        const y = Math.max(-220, from.bottom - box.top - 90);
        card.animate([
            { opacity: 0, transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${x < 0 ? -9 : 9}deg) scale(.6)` },
            { opacity: 1, offset: 0.35 },
            { opacity: 1, transform: 'none' }
        ], { duration: 680, delay: order++ * 70, easing: 'cubic-bezier(.2, 1, .3, 1)', fill: 'backwards' });
    }
});

// Keep the archive data out of the initial page load; native details still
// provides a usable GitHub fallback when JavaScript is unavailable.
const repoArchive = document.querySelector('.repo-archive');
if (repoArchive) {
    let archiveRequest;
    const loadArchive = () => {
        if (archiveRequest) return;
        const loading = repoArchive.querySelector('.repo-archive-loading');
        if (loading) loading.hidden = false;
        repoArchive.setAttribute('aria-busy', 'true');
        archiveRequest = import('./project-archive.js?v=5')
            .then(({ renderProjectArchive }) => renderProjectArchive(repoArchive))
            .catch(() => {
                archiveRequest = undefined;
                if (loading) loading.hidden = true;
                repoArchive.setAttribute('aria-busy', 'false');
            });
    };
    // Start on intent, so the panel opens at its full height instead of
    // growing a second time when the list arrives.
    const archiveSummary = repoArchive.querySelector('summary');
    for (const type of ['pointerenter', 'pointerdown', 'focus']) {
        archiveSummary.addEventListener(type, loadArchive, { passive: true });
    }
    repoArchive.addEventListener('toggle', () => { if (repoArchive.open) loadArchive(); });
}

// Opening a link like /#guestbook starts scrolling before the music card and
// stats have their final height. Stay on the section until things settle or the
// visitor takes over.
const landing = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
if (landing && typeof ResizeObserver !== 'undefined' && performance.getEntriesByType?.('navigation')[0]?.type !== 'back_forward') {
    const taken = new AbortController();
    const land = () => {
        // Landing fires scrollend again, so only scroll when it is out of place.
        const off = landing.getBoundingClientRect().top - (parseFloat(getComputedStyle(landing).scrollMarginTop) || 0);
        const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
        if (Math.abs(off) < 2 || (off > 0 && atEnd)) return;
        landing.scrollIntoView({ block: 'start', behavior: 'instant' });
    };
    const settle = new ResizeObserver(land);
    settle.observe(document.body);
    // A smooth scroll that was already under way ends somewhere else.
    addEventListener('scrollend', land, { signal: taken.signal });
    const release = () => {
        settle.disconnect();
        taken.abort();
    };
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'hashchange']) {
        addEventListener(type, release, { passive: true, signal: taken.signal });
    }
    setTimeout(release, 6000);
}

const nav = document.querySelector('.floating');
const progress = document.querySelector('.scroll-progress');
const progressQuery = matchMedia('(max-width: 700px)');
const navLinks = [...nav.querySelectorAll('a[href^="#"]')];
const navSections = navLinks.map(link => document.getElementById(link.hash.slice(1))).filter(Boolean);
let previousY = 0, scrollFrame = null, currentSection = '';

// A soft pill glides to the link being pointed at, then back to the active section.
const navMarker = el('span', 'nav-marker');
navMarker.setAttribute('aria-hidden', 'true');
nav.prepend(navMarker);
let markerFrame = 0, pointedLink = null;
function placeNavMarker(instant = false) {
    markerFrame = 0;
    const link = pointedLink || navLinks.find(link => link.hash === '#' + currentSection);
    if (!link?.offsetWidth) {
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

function pointAt(link) {
    if (link === pointedLink) return;
    pointedLink = link;
    if (!markerFrame) markerFrame = requestAnimationFrame(() => placeNavMarker());
}
nav.addEventListener('pointerover', e => {
    const link = e.target.closest('a');
    if (e.pointerType === 'mouse' && link) pointAt(link);
});
nav.addEventListener('pointerleave', () => pointAt(null));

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
            progress.style.setProperty('--scroll-progress', ratio.toFixed(4));
            progress.classList.toggle('visible', y > 60);
        } else if (progress?.classList.contains('visible')) {
            // The bar is mobile-only; don't leave desktop scroll frames doing
            // style work for an element that cannot be seen.
            progress.classList.remove('visible');
            progress.style.removeProperty('--scroll-progress');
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
followScroll();
await document.fonts?.ready;
placeNavMarker(true);
