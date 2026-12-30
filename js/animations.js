import { calm, el } from './shared.js';

const videos = document.querySelectorAll('.projects video');
function updateVideo(video) {
    if (video.inView && !document.hidden && !calm.matches) video.play().catch(() => {});
    else video.pause();
}
const videoObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
        target.inView = isIntersecting;
        updateVideo(target);
    }
});
videos.forEach(video => videoObserver.observe(video));
document.addEventListener('visibilitychange', () => videos.forEach(updateVideo));
calm.addEventListener('change', () => videos.forEach(updateVideo));

if (!calm.matches) {
    let index = 0;
    for (const phrase of document.querySelectorAll('h1 > span')) {
        phrase.replaceChildren(...phrase.textContent.split(' ').flatMap(word => {
            const span = el('span', 'word', word);
            span.style.setProperty('--i', index++);
            return [span, ' '];
        }));
    }
    const byline = document.querySelector('.byline');
    byline.classList.add('reveal', 'in');
    byline.style.setProperty('--d', '450ms');

    const pauser = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) target.classList.toggle('away', !isIntersecting);
    });
    for (const art of document.querySelectorAll('.projects li')) {
        art.classList.add('away');
        pauser.observe(art);
    }

    const tidelight = document.querySelector('.tidelight');
    setInterval(() => document.hidden || tidelight.classList.contains('away') || tidelight.classList.toggle('is-day'), 9000);

    // he dances faster when you point at him
    const nugget = document.querySelector('.nugget');
    const card = nugget.closest('li');
    card.addEventListener('pointerenter', () => nugget.playbackRate = 1.65);
    card.addEventListener('pointerleave', () => nugget.playbackRate = 1);

    const ask = document.getElementById('ask');
    const asks = ['@nugget tldr', '@nugget review my pr', '/nugget reminder 10m stretch', '@nugget run this code', '/nugget poll "lunch?" "pizza" "tacos"'];
    let turnAsk = 0, typed = asks[0].length, wait = 25;
    setInterval(() => {
        if (document.hidden || !nugget.inView || wait-- > 0) return;
        const text = asks[turnAsk];
        if (typed < text.length) {
            ask.textContent = text.slice(0, ++typed);
            ask.scrollLeft = 999;
            if (typed === text.length) wait = 30;
        } else {
            turnAsk = (turnAsk + 1) % asks.length;
            typed = 0;
            ask.textContent = '\u00a0';
        }
    }, 70);

    letItFall();

    const revealer = new IntersectionObserver(entries => {
        entries.filter(e => e.isIntersecting).forEach(({ target }, i) => {
            const delay = target.matches('.photo-grid button') ? Math.min(i, 3) * 28 : Math.min(i, 3) * 55;
            target.style.setProperty('--d', delay + 'ms');
            target.classList.add('in');
            revealer.unobserve(target);
        });
    }, { rootMargin: '0px 0px 48px' });
    for (const target of document.querySelectorAll('h2, .projects li, .status, .profile, .socials li, .gear > li, .photo-grid button')) {
        target.classList.add('reveal');
        revealer.observe(target);
    }

    if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
        document.querySelectorAll('.projects li').forEach(tilt);
    }
}

function tilt(card) {
    const glow = el('span', 'glow');
    card.append(glow);
    const now = { x: 0, y: 0, lift: 0 }, goal = { x: 0, y: 0, lift: 0 };
    let box, frame;

    function step() {
        let rest = true;
        for (const k in now) {
            now[k] += (goal[k] - now[k]) * 0.16;
            if (Math.abs(goal[k] - now[k]) > 0.002) rest = false;
        }
        const { x, y, lift } = now;
        card.style.transform = rest && !goal.lift ? '' : `perspective(900px) rotateX(${(0.5 - y) * 7 * lift}deg) rotateY(${(x - 0.5) * 7 * lift}deg)`;
        glow.style.transform = `translate(${x * box.width}px, ${y * box.height}px)`;
        frame = rest ? 0 : requestAnimationFrame(step);
    }

    card.addEventListener('pointerenter', () => {
        const { left, top } = card.parentElement.getBoundingClientRect();
        box = {
            left: left + scrollX + card.offsetLeft - card.parentElement.offsetLeft,
            top: top + scrollY + card.offsetTop - card.parentElement.offsetTop,
            width: card.offsetWidth, height: card.offsetHeight
        };
        card.classList.add('tilting');
    });
    card.addEventListener('pointermove', e => {
        if (!box) return;
        goal.x = (e.pageX - box.left) / box.width;
        goal.y = (e.pageY - box.top) / box.height;
        if (!goal.lift && now.lift < 0.01) Object.assign(now, { x: goal.x, y: goal.y });
        goal.lift = 1;
        frame ||= requestAnimationFrame(step);
    });
    card.addEventListener('pointerleave', () => {
        goal.lift = 0;
        card.classList.remove('tilting');
        if (box) frame ||= requestAnimationFrame(step);
    });
}

// snow in winter, some petals in spring, some leaves in autumn, nothing in summer
function letItFall() {
    const season = ['winter', 'spring', 'summer', 'autumn'][Math.floor((new Date().getMonth() + 1) % 12 / 3)];
    if (season === 'summer') return;
    const snow = season === 'winter';
    if (snow && !document.querySelector('.hero.snowy')) return;
    const colors = { winter: ['#ffffff'], spring: ['#f9c6d3', '#fbdde4'], autumn: ['#c8641e', '#a8441a', '#d99a2b'] }[season];
    const canvas = document.getElementById('season');
    const ctx = canvas.getContext('2d');
    const flakes = Array.from({ length: (snow ? 80 : 16) * (innerWidth < 640 ? 0.5 : 1) }, () => {
        const depth = Math.random();
        return { x: Math.random(), y: Math.random(), size: snow ? 0.8 + depth * 2.4 : 3 + depth * 3, speed: 18 + depth * 42, sway: Math.random() * 6.3, color: colors[Math.floor(Math.random() * colors.length)] };
    });
    let width, height, frame, last, inView = false, wind = 0, gust = 0;

    const resize = () => {
        width = canvas.width = canvas.offsetWidth;
        height = canvas.height = canvas.offsetHeight;
    };
    new ResizeObserver(resize).observe(canvas);

    function step(now) {
        frame = requestAnimationFrame(step);
        if (now - last < 1000 / 30) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        wind += (gust - wind) * 0.04;
        ctx.clearRect(0, 0, width, height);
        for (const f of flakes) {
            f.y += f.speed * dt / height;
            f.x += (Math.sin(now / 1400 + f.sway) * 9 + wind * f.speed) * dt / width;
            if (f.y > 1.02) f.y = -0.02;
            f.x = (f.x + 1) % 1;
            ctx.globalAlpha = snow ? 0.3 + f.size * 0.2 : 0.85;
            ctx.fillStyle = f.color;
            ctx.beginPath();
            if (snow) ctx.arc(f.x * width, f.y * height, f.size, 0, 6.3);
            else ctx.ellipse(f.x * width, f.y * height, f.size, f.size * (0.25 + 0.35 * Math.abs(Math.sin(now / 700 + f.sway))), now / 1500 + f.sway, 0, 6.3);
            ctx.fill();
        }
    }

    // the mouse blows it around
    addEventListener('pointermove', e => {
        if (inView) gust = (e.clientX / innerWidth - 0.5) * 5;
    }, { passive: true });
    function update() {
        cancelAnimationFrame(frame);
        if (!inView || document.hidden || calm.matches) return;
        last = performance.now();
        frame = requestAnimationFrame(step);
    }
    new IntersectionObserver(([e]) => {
        inView = e.isIntersecting;
        update();
    }).observe(canvas);
    document.addEventListener('visibilitychange', update);
    calm.addEventListener('change', update);
}
