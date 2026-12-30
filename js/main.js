import { calm, el } from './shared.js';

const clock = document.getElementById('clock');
const clockFormat = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });

let clockTimer;
function updateClock() {
    clearTimeout(clockTimer);
    if (document.hidden) return;
    const now = Date.now();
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
document.addEventListener('visibilitychange', updateClock);

async function updateFooter() {
    try {
        const res = await fetch('https://api.github.com/repos/SSoggyTacoMan/portfolio/commits/main');
        if (!res.ok) return;
        const { sha, html_url, commit } = await res.json();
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
