import { calm } from './shared.js';

// One Kawarp renderer. Each slide keeps its last frame while another plays,
// so both sides of a swipe always have their own artwork.
const buffer = document.createElement('canvas');
buffer.width = 288;
buffer.height = 144;

// During a swipe both slides keep their last painted frame. Resume once
// native scrolling and snap have settled, including on older mobile Safari.
let resumeTimer;
document.getElementById('slides').addEventListener('scroll', () => {
    if (!resumeTimer) stop();
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
        resumeTimer = null;
        sync();
    }, 100);
}, { passive: true });

const artwork = new Map();
let visible, renderer, loaded, frame, last, nearby = false, disabled = false;
// Wait until the opening shutter settles before compiling WebGL shaders in Safari.
let warmTimer = setTimeout(() => {
    warmTimer = null;
    sync();
}, 1100);
function wake() {
    if (!warmTimer) return;
    clearTimeout(warmTimer);
    warmTimer = null;
    sync();
}
document.getElementById('music').addEventListener('pointerdown', wake, { once: true, passive: true });

function stop() {
    cancelAnimationFrame(frame);
    frame = null;
    last = null;
}

function fallback() {
    disabled = true;
    stop();
    for (const item of artwork.values()) item.canvas.remove();
}

function paint(item) {
    if (loaded !== item.cover) {
        renderer.loadImageElement(item.cover);
        loaded = item.cover;
    }
    renderer.renderFrame(item.time);
    item.ctx.drawImage(buffer, 0, 0);
    if (!item.canvas.isConnected) item.background.after(item.canvas);
}

function draw(now) {
    try {
        const current = artwork.get(visible);
        let painted = false;
        if (current && (last === null || now - last >= 1000 / 30 - 1)) {
            if (last !== null) current.time += Math.min(now - last, 80) / 1000;
            paint(current);
            last = now;
            painted = true;
        }
        // Prepare one incoming slide on a separate frame so WebGL never stalls a swipe or intro.
        const next = !painted && [...artwork.values()].find(item => !item.canvas.isConnected);
        if (next) paint(next);
        frame = current || next ? requestAnimationFrame(draw) : null;
    } catch {
        fallback();
    }
}

async function sync() {
    if (disabled || document.hidden || !nearby || calm.matches) {
        stop();
        if (calm.matches) for (const item of artwork.values()) item.canvas.remove();
        return;
    }
    if (warmTimer || resumeTimer || !artwork.size || frame != null) return;
    try {
        if (!renderer) {
            const { Kawarp } = await import('./vendor/kawarp/index.js');
            if (warmTimer || resumeTimer || disabled || document.hidden || !nearby || calm.matches || renderer) return;
            renderer = new Kawarp(buffer, {
                blurPasses: 6, saturation: 1.65, transitionDuration: 0
            });
        }
        frame = requestAnimationFrame(draw);
    } catch {
        fallback();
    }
}

const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
        if (entry.intersectionRatio >= 0.5) visible = entry.target;
        else if (visible === entry.target) visible = null;
    }
    last = null;
    sync();
}, { threshold: 0.5 });

new IntersectionObserver(([entry]) => {
    nearby = entry.isIntersecting;
    sync();
}, { rootMargin: '150px 0px' }).observe(document.getElementById('music'));

export function setArtwork(background, cover) {
    if (disabled) return;
    artwork.get(background)?.canvas.remove();
    artwork.delete(background);
    if (!cover) {
        observer.unobserve(background);
        if (visible === background) visible = null;
        return;
    }
    const canvas = buffer.cloneNode();
    canvas.className = 'slide-bg warp';
    canvas.setAttribute('aria-hidden', 'true');
    artwork.set(background, { background, cover, canvas, ctx: canvas.getContext('2d'), time: 0 });
    observer.observe(background);
    sync();
}

buffer.addEventListener('webglcontextlost', fallback);
document.addEventListener('visibilitychange', sync);
calm.addEventListener('change', sync);
