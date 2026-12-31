import { calm, countUp, el } from './shared.js';

function whenSeen(target, run) {
    new IntersectionObserver(([e], watcher) => {
        if (!e.isIntersecting) return;
        watcher.disconnect();
        target.classList.add('seen');
        if (run) run();
    }, { rootMargin: '0px 0px -60px' }).observe(target);
}

async function getJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error();
    return res.json();
}

function showProjectHours(projects) {
    const totals = new Map();
    for (const { name, total_seconds } of projects) {
        const key = name.toLowerCase();
        totals.set(key, (totals.get(key) || 0) + total_seconds);
    }

    for (const card of document.querySelectorAll('[data-hackatime]')) {
        const names = card.dataset.hackatime.toLowerCase().split('|');
        const seconds = names.reduce((sum, name) => sum + (totals.get(name) || 0), 0);
        const minutes = Math.floor(seconds / 60);
        if (!minutes) continue;

        const hours = Math.floor(minutes / 60);
        const time = [hours && hours + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ');
        const label = el('span', 'project-time', time);
        label.title = time + ' tracked on Hackatime';
        card.append(label);
    }
}

async function loadHours() {
    const { data } = await getJson('https://hackatime.hackclub.com/api/v1/users/4651/stats?features=languages,projects');
    if (data.projects) showProjectHours(data.projects);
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
    const nice = date => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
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
            heat.append(node);
        };
        if (date.slice(0, 7) !== month) {
            month = date.slice(0, 7);
            place(el('span', '', new Date(date).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3)), 1);
        }
        const cell = el('i');
        cell.dataset.level = level(count);
        cell.dataset.day = count.toLocaleString('en') + ' on ' + nice(date);
        place(cell, (offset + i) % 7 + 2);
    });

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

for (const load of [loadHours, loadCommits]) load().catch(() => {});
