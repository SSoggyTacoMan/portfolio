import { calm } from './shared.js';

const videos = document.querySelectorAll('.projects video');
/* AI CODE START */
let updatePrompt;
function updateVideo(video) {
    if (video.classList.contains('nugget')) updatePrompt?.();
    if (video.inView && !document.hidden && !calm.matches) video.play().catch(() => {});
    else video.pause();
}
/* AI CODE END */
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

    /* AI CODE START */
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

    nameWave();
    yamperEyes();
    photoLens();
    /* AI CODE END */
}

// Hovering the name sends a little wave through the letters once the intro
// has finished, then cleans itself up when the last letter lands.
function nameWave() {
    const name = document.querySelector('h1 .name');
    const last = name?.querySelector('.word:last-child .char:last-child') || name?.lastElementChild;
    if (!name || !last) return;
    let ready = false, clearTimer;
    setTimeout(() => {
        ready = true;
        name.classList.add('ready');
    }, 1400);

    function finish() {
        name.classList.remove('wave');
        last.removeEventListener('animationend', onEnd);
        clearTimeout(clearTimer);
    }
    function onEnd(e) {
        if (e.target === last) finish();
    }
    name.addEventListener('pointerenter', e => {
        if (e.pointerType !== 'mouse' || e.pointerId == null || e.pointerId < 0) return;
        if (!ready || calm.matches || name.classList.contains('wave')) return;
        name.classList.add('wave');
        last.addEventListener('animationend', onEnd);
        clearTimer = setTimeout(finish, 1600);
    });
    calm.addEventListener('change', () => { if (calm.matches) finish(); });
}

// Yamper's pupils follow the pointer, then glance around on their own when
// left alone. The render itself never moves; only the two soft eye patches do.
function yamperEyes() {
    const art = document.querySelector('.yamper-art');
    const eyes = art?.querySelector('.eyes');
    const card = art?.closest('li');
    if (!eyes || !card) return;
    const glances = [[-5.6, 1.2], [5.2, -0.6], [-1.8, 4.6], [3.4, 3.8], [0, -1.4], [0, 0]];
    let x = 0, y = 0, tx = 0, ty = 0, frame = 0, inView = true, hovering = false, glance = 0, glanceTimer;

    function paint() {
        eyes.style.setProperty('--ex', x.toFixed(2));
        eyes.style.setProperty('--ey', y.toFixed(2));
    }
    function scheduleGlance(delay) {
        clearTimeout(glanceTimer);
        if (!inView || document.hidden || calm.matches || hovering) return;
        glanceTimer = setTimeout(() => {
            if (!inView || document.hidden || calm.matches || hovering) return;
            const [gx, gy] = glances[glance++ % glances.length];
            tx = gx + (Math.random() - 0.5) * 0.8;
            ty = gy + (Math.random() - 0.5) * 0.8;
            wake();
        }, delay ?? 1900 + Math.random() * 1800);
    }
    function step() {
        frame = 0;
        if (!inView || document.hidden || calm.matches) return;
        const dx = tx - x, dy = ty - y;
        if (Math.abs(dx) + Math.abs(dy) > 0.015) {
            x += dx * 0.12;
            y += dy * 0.12;
            paint();
            frame = requestAnimationFrame(step);
            return;
        }
        x = tx;
        y = ty;
        paint();
        if (!hovering) scheduleGlance();
    }
    function wake() {
        if (!frame && inView && !document.hidden && !calm.matches) frame = requestAnimationFrame(step);
    }
    function stop(reset = true) {
        cancelAnimationFrame(frame);
        clearTimeout(glanceTimer);
        frame = 0;
        if (reset) {
            x = y = tx = ty = 0;
            paint();
        }
    }

    card.addEventListener('pointermove', e => {
        if (e.pointerType === 'touch' || calm.matches) return;
        hovering = true;
        clearTimeout(glanceTimer);
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        let nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2.4;
        let ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2.4;
        const length = Math.hypot(nx, ny);
        if (length > 1) { nx /= length; ny /= length; }
        tx = nx * 6.4;
        ty = ny * 5.6;
        wake();
    });
    card.addEventListener('pointerleave', e => {
        if (e.pointerType === 'touch') return;
        hovering = false;
        tx = ty = 0;
        wake();
    });
    new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        if (inView) wake(); else stop();
    }).observe(art);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stop(false); else wake();
    });
    calm.addEventListener('change', () => {
        if (calm.matches) { hovering = false; stop(); } else wake();
    });
    wake();
}

// Photos drift a few pixels under the cursor inside their tiles, like a tiny
// viewfinder. The existing shuffle and hover lift still do the heavy lifting.
function photoLens() {
    const grid = document.querySelector('.photo-grid');
    if (!grid) return;
    function reset(tile) {
        if (!tile) return;
        tile.style.setProperty('--px', '0');
        tile.style.setProperty('--py', '0');
    }
    grid.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || calm.matches) return;
        const tile = e.target.closest('button');
        if (!tile || !grid.contains(tile)) return;
        const rect = tile.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
        const py = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
        tile.style.setProperty('--px', px.toFixed(3));
        tile.style.setProperty('--py', py.toFixed(3));
    }, { passive: true });
    grid.addEventListener('pointerout', e => {
        const tile = e.target.closest('button');
        if (tile && !tile.contains(e.relatedTarget)) reset(tile);
    }, { passive: true });
    calm.addEventListener('change', () => {
        if (calm.matches) grid.querySelectorAll('button').forEach(reset);
    });
}

// Project cards keep a stable hit target; hover feedback is handled in CSS.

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
