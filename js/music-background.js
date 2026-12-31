import { calm } from './shared.js';

// Each slide already has a static backdrop. Only animate the visible one.
const buffer = document.createElement('canvas');
buffer.width = 192;
buffer.height = 96;
buffer.className = 'slide-bg warp';
buffer.setAttribute('aria-hidden', 'true');

const artwork = new WeakMap();
const slides = document.getElementById('slides');
let visible, live, renderer, loaded, frame, last, nearby = false, disabled = false;

// Leave the current frame alone until scrolling settles.
let resumeTimer;
function pauseForScroll() {
    if (!nearby) return;
    if (!resumeTimer) pause();
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
        resumeTimer = null;
        sync();
    }, 150);
}
slides.addEventListener('scroll', pauseForScroll, { passive: true });
addEventListener('scroll', pauseForScroll, { passive: true });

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

function render(item) {
    if (loaded !== item.cover) {
        renderer.loadImageElement(item.cover);
        loaded = item.cover;
    }
    renderer.renderFrame(item.time);
}

function pause() {
    cancelAnimationFrame(frame);
    frame = null;
    last = null;
}

function fallback() {
    disabled = true;
    pause();
    live = null;
    buffer.remove();
}

function draw(now) {
    frame = null;
    const current = artwork.get(visible);
    if (!current || slides.classList.contains('sliding')) return;
    try {
        if (live !== current) {
            buffer.remove();
            current.background.after(buffer);
            render(current);
            buffer.animate([{ opacity: 0 }, { opacity: .5 }], { duration: 300 });
            live = current;
            last = now;
        } else if (last == null || now - last >= 80) {
            // A blurred backdrop doesn't need 20fps; leave more frame budget for the page.
            if (last != null) current.time += Math.min(now - last, 100) / 1000;
            render(current);
            last = now;
        }
        frame = requestAnimationFrame(draw);
    } catch {
        fallback();
    }
}

async function sync() {
    if (disabled || document.hidden || !nearby || calm.matches) {
        pause();
        if (calm.matches) {
            buffer.remove();
            live = null;
        }
        return;
    }
    if (warmTimer || resumeTimer || !artwork.has(visible) || slides.classList.contains('sliding') || frame != null) return;
    try {
        if (!renderer) {
            const { Kawarp } = await import('./vendor/kawarp/index.js');
            if (warmTimer || resumeTimer || disabled || document.hidden || !nearby || calm.matches || renderer) return;
            renderer = new Kawarp(buffer, {
                blurPasses: 4, saturation: 1.65, transitionDuration: 0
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

new MutationObserver(sync).observe(slides, { attributes: true, attributeFilter: ['class'] });

new IntersectionObserver(([entry]) => {
    nearby = entry.isIntersecting;
    sync();
}).observe(document.getElementById('music'));

export function setArtwork(background, cover) {
    if (disabled) return;
    const prev = artwork.get(background);
    if (prev) {
        if (live === prev) {
            buffer.remove();
            live = null;
        }
        if (loaded === prev.cover) loaded = null;
        artwork.delete(background);
    }
    if (!cover) {
        observer.unobserve(background);
        if (visible === background) visible = null;
        return;
    }
    artwork.set(background, { background, cover, time: 0 });
    observer.observe(background);
    sync();
}

buffer.addEventListener('webglcontextlost', fallback);
document.addEventListener('visibilitychange', sync);
calm.addEventListener('change', sync);
