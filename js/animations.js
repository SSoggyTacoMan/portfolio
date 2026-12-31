import { calm, el } from './shared.js';

const videos = document.querySelectorAll('.projects video');
let updatePrompt;
function updateVideo(video) {
    if (video.classList.contains('nugget')) updatePrompt?.();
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
    let turnAsk = 0, typed = asks[0].length, timer;
    updatePrompt = () => {
        clearTimeout(timer);
        if (!document.hidden && nugget.inView && !calm.matches) {
            timer = setTimeout(typePrompt, typed === asks[turnAsk].length ? 2100 : 70);
        }
    };
    function typePrompt() {
        const text = asks[turnAsk];
        if (typed < text.length) {
            ask.textContent = text.slice(0, ++typed);
            ask.scrollLeft = 999;
        } else {
            turnAsk = (turnAsk + 1) % asks.length;
            typed = 0;
            ask.textContent = '\u00a0';
        }
        updatePrompt();
    }

    letItFall();

    const revealer = new IntersectionObserver(entries => {
        entries.filter(e => e.isIntersecting).forEach(({ target }, i) => {
            const delay = Math.min(i, 3) * (target.matches('.photo-grid button') ? 24 : 42);
            target.style.setProperty('--d', delay + 'ms');
            target.classList.add('in');
            revealer.unobserve(target);
        });
    }, { rootMargin: '0px 0px 96px' });
    for (const target of document.querySelectorAll('h2, .projects li, .status, .profile, .socials li, .gear > li, .photo-grid button')) {
        target.classList.add('reveal');
        revealer.observe(target);
    }

    if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
        document.querySelectorAll('.projects li').forEach(tilt);
    }
}

// Update once per pointer frame; the edge dead zone keeps the hit target stable.
function tilt(card) {
    const glow = el('span', 'glow');
    card.append(glow);
    let box, frame, pointer;
    function reset() {
        cancelAnimationFrame(frame);
        frame = null;
        box = null;
        card.classList.remove('tilting');
        card.style.transform = '';
        glow.style.transform = '';
    }
    function paint() {
        frame = null;
        if (document.hidden || calm.matches || card.classList.contains('away')) return reset();
        if (!box) {
            const rect = card.getBoundingClientRect();
            box = { left: rect.left + scrollX, top: rect.top + scrollY, width: rect.width, height: rect.height };
        }
        if (!box.width || !box.height) return reset();
        const x = pointer.pageX - box.left;
        const y = pointer.pageY - box.top;
        // Keep the hit target still near the edges so tilting can't cause a leave/enter loop.
        const edge = Math.min(28, box.width / 4, box.height / 4);
        if (x < edge || y < edge || x > box.width - edge || y > box.height - edge) {
            reset();
            return;
        }
        card.classList.add('tilting');
        card.style.transform = `perspective(1000px) rotateX(${(.5 - y / box.height) * 5}deg) rotateY(${(x / box.width - .5) * 5}deg)`;
        glow.style.transform = `translate(${Math.max(0, Math.min(box.width, x))}px, ${Math.max(0, Math.min(box.height, y))}px)`;
    }
    card.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse' || calm.matches) return;
        pointer = event;
        frame ??= requestAnimationFrame(paint);
    });
    card.addEventListener('pointerleave', reset);
    card.addEventListener('pointercancel', reset);
    calm.addEventListener('change', reset);
}

// some petals in spring, some leaves in autumn, nothing in winter or summer
function letItFall() {
    const season = ['winter', 'spring', 'summer', 'autumn'][Math.floor((new Date().getMonth() + 1) % 12 / 3)];
    const colors = { spring: ['#f9c6d3', '#fbdde4'], autumn: ['#c8641e', '#a8441a', '#d99a2b'] }[season];
    if (!colors) return;
    const canvas = document.getElementById('season');
    const ctx = canvas.getContext('2d');
    const flakes = Array.from({ length: 16 * (innerWidth < 640 ? 0.5 : 1) }, () => {
        const depth = Math.random();
        return { x: Math.random(), y: Math.random(), size: 3 + depth * 3, speed: 18 + depth * 42, sway: Math.random() * 6.3, color: colors[Math.floor(Math.random() * colors.length)] };
    });
    let width, height, frame, last, inView = false, wind = 0, gust = 0;

    const resize = () => {
        const dpr = Math.min(devicePixelRatio || 1, 1.5);
        width = canvas.offsetWidth;
        height = canvas.offsetHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    new ResizeObserver(resize).observe(canvas);

    function step(now) {
        frame = requestAnimationFrame(step);
        if (!width || !height || now - last < 1000 / 24) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        wind += (gust - wind) * 0.04;
        ctx.clearRect(0, 0, width, height);
        for (const f of flakes) {
            f.y += f.speed * dt / height;
            f.x += (Math.sin(now / 1400 + f.sway) * 9 + wind * f.speed) * dt / width;
            if (f.y > 1.02) f.y = -0.02;
            f.x = (f.x + 1) % 1;
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = f.color;
            ctx.beginPath();
            ctx.ellipse(f.x * width, f.y * height, f.size, f.size * (0.25 + 0.35 * Math.abs(Math.sin(now / 700 + f.sway))), now / 1500 + f.sway, 0, 6.3);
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
