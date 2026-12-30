import { calm } from './shared.js';

// One live Kawarp WebGL canvas mounted directly in the active slide so Safari
// never does a per-frame GPU->CPU drawImage readback. Offscreen slides keep a
// single frozen 2D snapshot so both sides of a swipe still show their artwork.
const buffer = document.createElement('canvas');
buffer.width = 192;
buffer.height = 96;
buffer.className = 'slide-bg warp';
buffer.setAttribute('aria-hidden', 'true');

const artwork = new Map();
let visible, live, renderer, loaded, frame, last, nearby = false, disabled = false;

// Keep the last frame on screen during scroll. Only copy it when another
// slide actually needs the WebGL canvas.
let resumeTimer;
function pauseForScroll() {
    if (!resumeTimer) pause();
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
        resumeTimer = null;
        sync();
    }, 150);
}
document.getElementById('slides').addEventListener('scroll', pauseForScroll, { passive: true });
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

function detachLive() {
    if (!live) return;
    try {
        if (renderer && buffer.isConnected) {
            render(live);
            live.ctx.drawImage(buffer, 0, 0);
            live.prepared = true;
            buffer.replaceWith(live.canvas);
        } else {
            buffer.remove();
        }
    } catch {
        buffer.remove();
    }
    live = null;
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
    for (const item of artwork.values()) item.canvas.remove();
}

function snapshot(item) {
    render(item);
    item.ctx.drawImage(buffer, 0, 0);
    item.prepared = true;
    if (!item.canvas.isConnected && live !== item) item.background.after(item.canvas);
}

function draw(now) {
    try {
        const current = artwork.get(visible);
        let painted = false;
        if (current && (last === null || now - last >= 1000 / 20 - 1)) {
            if (live !== current) {
                detachLive();
                // Ensure the incoming slide has its own canvas slot before swapping in WebGL.
                if (!current.canvas.isConnected) current.background.after(current.canvas);
                render(current);
                current.canvas.replaceWith(buffer);
                live = current;
                last = now;
                painted = true;
            } else {
                if (last !== null) current.time += Math.min(now - last, 100) / 1000;
                render(current);
                last = now;
                painted = true;
            }
        }
        // Snapshot one unprepared offscreen slide on an idle frame so swipes never flash.
        const next = !painted && [...artwork.values()].find(item => !item.prepared && item !== live);
        if (next) {
            detachLive();
            snapshot(next);
        }
        frame = current || next ? requestAnimationFrame(draw) : null;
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
            for (const item of artwork.values()) {
                item.canvas.remove();
                item.prepared = false;
            }
        }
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
    const prev = artwork.get(background);
    if (prev) {
        if (live === prev) {
            buffer.remove();
            live = null;
        }
        prev.canvas.remove();
        artwork.delete(background);
    }
    if (!cover) {
        observer.unobserve(background);
        if (visible === background) visible = null;
        return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    canvas.className = 'slide-bg warp';
    canvas.setAttribute('aria-hidden', 'true');
    artwork.set(background, { background, cover, canvas, ctx: canvas.getContext('2d'), time: 0, prepared: false });
    observer.observe(background);
    sync();
}

buffer.addEventListener('webglcontextlost', fallback);
document.addEventListener('visibilitychange', sync);
calm.addEventListener('change', sync);
