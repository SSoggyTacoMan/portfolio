import { calm } from './shared.js';
import { follow } from './motion.js?v=1';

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

    heroParallax();
    nameWave();
    yamperEyes();
    cardTilt();
    photoLens();
    magnetic();
}

// A cool light trails the pointer across the banner while the photo eases
// a few pixels against it. Both settle back when the pointer leaves the hero.
function heroParallax() {
    const hero = document.querySelector('.hero');
    if (!hero) return;
    let bounds = null, lit = false;
    const forget = () => { bounds = null; };
    addEventListener('resize', forget, { passive: true });
    addEventListener('scroll', forget, { passive: true });

    const photo = follow({
        rate: 0.09,
        settle: 0.002,
        paint(x, y) {
            hero.style.setProperty('--hero-x', x.toFixed(3));
            hero.style.setProperty('--hero-y', y.toFixed(3));
        },
        // Keep the layer until the photo is back at rest, not just until the pointer leaves.
        done() { if (!lit) hero.classList.remove('is-parallax-active'); }
    });
    const light = follow({
        rate: 0.16,
        settle: 0.3,
        paint(x, y) {
            hero.style.setProperty('--mx', x.toFixed(1) + 'px');
            hero.style.setProperty('--my', y.toFixed(1) + 'px');
        }
    });
    function dim() {
        lit = false;
        hero.style.setProperty('--glow', '0');
    }
    function rest() {
        if (!lit) return;
        dim();
        photo.to(0, 0);
    }
    function reset() {
        dim();
        light.stop();
        photo.jump(0, 0);
        hero.classList.remove('is-parallax-active');
    }

    addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || calm.matches) return;
        const rect = bounds ||= hero.getBoundingClientRect();
        if (!rect.height || e.clientY < 0 || e.clientY > rect.bottom) return rest();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        // Fade in under the pointer instead of sweeping over from the last spot.
        if (lit) light.to(x, y);
        else light.jump(x, y);
        lit = true;
        hero.classList.add('is-parallax-active');
        hero.style.setProperty('--glow', '1');
        const lean = value => Math.max(-1, Math.min(1, (value - 0.5) * 2));
        photo.to(lean(x / rect.width), lean(y / rect.height));
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', rest);
    document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
    calm.addEventListener('change', () => { if (calm.matches) reset(); });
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
    let inView = true, hovering = false, glance = 0, glanceTimer;
    const gaze = follow({
        rate: 0.12,
        settle: 0.015,
        running: () => inView,
        paint(x, y) {
            eyes.style.setProperty('--ex', x.toFixed(2));
            eyes.style.setProperty('--ey', y.toFixed(2));
        },
        done: scheduleGlance
    });
    function scheduleGlance() {
        clearTimeout(glanceTimer);
        if (hovering) return;
        glanceTimer = setTimeout(() => {
            if (hovering) return;
            const [x, y] = glances[glance++ % glances.length];
            const drift = () => (Math.random() - 0.5) * 0.8;
            gaze.to(x + drift(), y + drift());
        }, 1900 + Math.random() * 1800);
    }
    function stop(reset = true) {
        clearTimeout(glanceTimer);
        if (reset) gaze.jump(0, 0);
        else gaze.stop();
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
        gaze.to(nx * 6.4, ny * 5.6);
    });
    card.addEventListener('pointerleave', e => {
        if (e.pointerType === 'touch') return;
        hovering = false;
        gaze.to(0, 0);
    });
    new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        if (inView) gaze.wake(); else stop();
    }).observe(art);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stop(false); else gaze.wake();
    });
    calm.addEventListener('change', () => {
        if (calm.matches) { hovering = false; stop(); } else gaze.wake();
    });
    gaze.wake();
}

// Project cards lean a couple of degrees toward the pointer, with a soft
// highlight that tracks the cursor. Nothing moves unless you are on a mouse.
function cardTilt() {
    const fine = matchMedia('(hover: hover) and (pointer: fine)');
    for (const card of document.querySelectorAll('.projects li:not(.tidelight)')) {
        let hover = false;
        // The highlight keeps its last position: clearing it here would make it
        // jump to the middle while it is still fading out.
        const tilt = follow({
            rate: 0.16,
            settle: 0.015,
            paint(x, y) {
                card.style.setProperty('--rx', x.toFixed(2) + 'deg');
                card.style.setProperty('--ry', y.toFixed(2) + 'deg');
            },
            done() { if (!hover) card.classList.remove('tilting'); }
        });
        function reset() {
            hover = false;
            tilt.jump(0, 0);
            card.classList.remove('tilting');
        }

        card.addEventListener('pointermove', e => {
            if (e.pointerType !== 'mouse' || calm.matches || !fine.matches) return;
            const rect = card.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
            card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
            hover = true;
            card.classList.add('tilting');
            tilt.to((py - 0.5) * 4.4, -(px - 0.5) * 5.2);
        });
        card.addEventListener('pointerleave', e => {
            if (e.pointerType !== 'mouse') return;
            hover = false;
            tilt.to(0, 0);
        });
        card.addEventListener('pointercancel', reset);
        calm.addEventListener('change', () => { if (calm.matches) reset(); });
    }
}

function resetLens(tile) {
    tile.style.setProperty('--px', '0');
    tile.style.setProperty('--py', '0');
}

// Photos drift a few pixels under the cursor inside their tiles, like a tiny
// viewfinder. The existing shuffle and hover lift still do the heavy lifting.
function photoLens() {
    const grid = document.querySelector('.photo-grid');
    if (!grid) return;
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
        if (tile && !tile.contains(e.relatedTarget)) resetLens(tile);
    }, { passive: true });
    calm.addEventListener('change', () => {
        if (calm.matches) grid.querySelectorAll('button').forEach(resetLens);
    });
}

// The two big CTA cards lean a few pixels toward the pointer like magnets.
function magnetic() {
    const fine = matchMedia('(hover: hover) and (pointer: fine)');
    for (const target of document.querySelectorAll('.stats-page-link, .profile')) {
        const pull = follow({
            rate: 0.18,
            settle: 0.025,
            paint(x, y) {
                target.style.setProperty('--mag-x', x.toFixed(2) + 'px');
                target.style.setProperty('--mag-y', y.toFixed(2) + 'px');
            }
        });
        const reset = () => pull.jump(0, 0);

        target.addEventListener('pointermove', e => {
            if (e.pointerType !== 'mouse' || calm.matches || !fine.matches) return;
            const rect = target.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const clamp = (value, max) => Math.max(-max, Math.min(max, value));
            pull.to(
                clamp((e.clientX - rect.left - rect.width / 2) * 0.22, 4.5),
                clamp((e.clientY - rect.top - rect.height / 2) * 0.28, 3.5)
            );
        });
        target.addEventListener('pointerleave', e => {
            if (e.pointerType !== 'mouse') return;
            pull.to(0, 0);
        });
        target.addEventListener('pointercancel', reset);
        calm.addEventListener('change', () => { if (calm.matches) reset(); });
    }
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
