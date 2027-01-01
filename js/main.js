import { timeDifference } from './time.js';
import { calm, el } from './shared.js';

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
        const res = await fetch('https://api.github.com/repos/SSoggyTacoMan/portfolio/commits?sha=main&per_page=5');
        if (!res.ok) return;
        const recent = await res.json();
        const { sha, html_url, commit } = recent[0];
        const changes = document.getElementById('changes');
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

updateFooter();

const moreProjects = document.querySelector('.more-projects');
const summary = moreProjects.querySelector('summary');
const collapse = el('button', '', 'show less');
collapse.type = 'button';
collapse.addEventListener('click', () => {
    const top = collapse.getBoundingClientRect().top;
    moreProjects.open = false;
    summary.focus({ preventScroll: true });
    // Keep the toggle under the same finger after removing nine cards.
    window.scrollBy(0, summary.getBoundingClientRect().top - top);
});
moreProjects.append(collapse);

const nav = document.querySelector('.floating');
let previousY = 0, scrollFrame = null;
function followScroll() {
    if (scrollFrame != null) return;
    scrollFrame = requestAnimationFrame(() => {
        scrollFrame = null;
        const y = Math.max(0, scrollY);
        if (Math.abs(y - previousY) < 10 && y > 0) return;
        nav.classList.toggle('scrolled', y > 80);
        nav.classList.toggle('tucked', y > 80 && y > previousY);
        previousY = y;
    });
}
addEventListener('scroll', followScroll, { passive: true });
followScroll();

// Zoom into the selected screen in the original three-app screenshot.
const demo = document.querySelector('.symbian');
const choices = demo.querySelector('.app-choices');
const controls = demo.querySelector('.app-controls');
const source = controls.querySelector('a');
let currentApp = -1;
function selectApp(index) {
    const button = choices.children[index];
    const previous = currentApp;
    currentApp = index;
    choices.hidden = !!button;
    controls.hidden = !button;
    if (button) {
        demo.style.setProperty('--crop', ['10% 67% 10% 3%', '10% 35% 10% 35%', '10% 3% 10% 67%'][index]);
        demo.style.setProperty('--shift', ['15%', '-22%', '-59%'][index]);
        demo.style.setProperty('--zoom', '1.15');
        source.href = 'https://github.com/SSoggyTacoMan/ssoggy-symbian/tree/main/apps/' + button.dataset.folder;
        source.textContent = button.textContent + ' ↗';
        if (previous < 0) controls.firstElementChild.focus({ preventScroll: true });
    } else {
        demo.style.removeProperty('--crop');
        demo.style.removeProperty('--shift');
        demo.style.removeProperty('--zoom');
        choices.children[previous]?.focus({ preventScroll: true });
    }
}
function stepApp(by) {
    const count = choices.childElementCount;
    selectApp(currentApp < 0 ? (by > 0 ? 0 : count - 1) : (currentApp + by + count) % count);
}
[...choices.children].forEach((button, index) => button.onclick = () => selectApp(index));
controls.firstElementChild.onclick = () => selectApp(-1);
controls.lastElementChild.onclick = () => stepApp(1);
demo.onkeydown = e => {
    if (e.key === 'Escape') selectApp(-1);
    if (e.target.closest('a') || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        stepApp(e.key === 'ArrowLeft' ? -1 : 1);
    }
};
let startX, swiped;
demo.onpointerdown = e => {
    swiped = false;
    startX = e.clientX;
};
demo.addEventListener('click', event => {
    if (!swiped || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
}, true);
demo.onpointercancel = () => { startX = null; };
demo.onpointerup = e => {
    if (startX != null && Math.abs(e.clientX - startX) > 30) {
        stepApp(e.clientX < startX ? 1 : -1);
        swiped = true;
    }
    startX = null;
};
