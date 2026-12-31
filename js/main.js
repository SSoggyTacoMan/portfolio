import { calm, el } from './shared.js';

const clock = document.getElementById('clock');
const clockFormat = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });

const times = document.getElementById('times');
const compare = document.getElementById('compare');
const local = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit' });
const city = local.resolvedOptions().timeZone?.split('/').pop().replaceAll('_', ' ') || 'your time';
const amsterdam = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
});

function compareTimes(now) {
    // Compare wall clocks on the same UTC scale, including the date across midnight.
    const date = new Date(now);
    const parts = Object.fromEntries(amsterdam.formatToParts(date).map(p => [p.type, Number(p.value)]));
    const there = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const here = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes());
    const diff = (here - there) / 60000;
    const hours = Math.floor(Math.abs(diff) / 60);
    const minutes = Math.abs(diff) % 60;
    const length = [hours && hours + 'h', minutes && minutes + 'm'].filter(Boolean).join(' ');
    const direction = diff > 0 ? ' ahead of me' : ' behind me';
    times.replaceChildren(
        el('div', '', 'Amsterdam', el('b', '', clockFormat.format(now))),
        el('div', '', city, el('b', '', local.format(now))),
        el('small', '', diff ? "you're " + length + direction : 'same time :D')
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
                { duration: 360, easing: 'cubic-bezier(.3, 0, .2, 1)', fill: 'both' }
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
let previousY = 0;
function followScroll() {
    const y = Math.max(0, scrollY);
    if (Math.abs(y - previousY) < 10 && y > 0) return;
    nav.classList.toggle('scrolled', y > 80);
    nav.classList.toggle('tucked', y > 80 && y > previousY);
    previousY = y;
}
addEventListener('scroll', followScroll, { passive: true });
followScroll();

// The existing project image contains the three screens side by side.
const demo = document.querySelector('.nokia-demo');
const screenArea = demo.querySelector('.n8-screen');
const menu = demo.querySelector('.n8-menu');
const preview = demo.querySelector('.n8-preview');
const source = demo.querySelector('a');
const apps = ['whatsapp', 'spotify', 'discord'];
let currentApp = -1;
function openApp(index, direction = 1) {
    const name = menu.children[index]?.textContent || 'Nokia N8';
    currentApp = index;
    menu.hidden = index !== -1;
    preview.hidden = index === -1;
    preview.style.backgroundPositionX = ['4.7%', '50%', '95.3%'][index] || '0%';
    preview.setAttribute('aria-label', name + ' screenshot');
    demo.querySelector('strong').textContent = name;
    source.href = 'https://github.com/SSoggyTacoMan/ssoggy-symbian/tree/main/apps/' + (apps[index] || '');
    source.textContent = index === -1 ? 'apps ↗' : 'source ↗';
    if (!calm.matches) (index === -1 ? menu : preview).animate([
        { opacity: .35, transform: 'translateX(' + direction * 24 + 'px)' }, { opacity: 1, transform: 'none' }
    ], { duration: 230, easing: 'ease-out' });
}

function stepApp(by) {
    const index = currentApp === -1 && by < 0 ? 2 : (currentApp + by + apps.length) % apps.length;
    openApp(index, by);
}
for (const button of menu.children) button.onclick = () => {
    demo.querySelector('.n8-home').focus({ preventScroll: true });
    openApp(Number(button.dataset.app));
};
demo.querySelector('.n8-home').onclick = () => openApp(-1, -1);
demo.querySelectorAll('.n8-controls button').forEach((button, i) => button.onclick = () => stepApp(i ? 1 : -1));
demo.onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        stepApp(e.key === 'ArrowLeft' ? -1 : 1);
    }
};
let startX;
screenArea.onpointerdown = e => { startX = e.clientX; };
screenArea.onpointercancel = () => { startX = null; };
screenArea.onpointerup = e => {
    if (startX != null && Math.abs(e.clientX - startX) > 30) {
        stepApp(e.clientX < startX ? 1 : -1);
    }
    startX = null;
};
