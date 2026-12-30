import { calm, el, rollTo } from './shared.js';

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
    if (!before || calm.matches || before.length !== time.length) {
        clock.replaceChildren(...[...time].map(ch => el('span', '', ch)));
    } else {
        [...time].forEach((ch, i) => {
            const node = clock.children[i];
            if (!node || before[i] === ch) return;
            if (/^[0-9]$/.test(ch) && /^[0-9]$/.test(before[i])) {
                rollTo(node, +ch, +before[i]);
            } else {
                node.textContent = ch;
            }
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
