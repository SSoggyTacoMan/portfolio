import { calm } from './shared.js';

// Share one small drawing buffer across the carousel. Static artwork stays
// underneath while WebGL loads, during swipes and on reduced-motion devices.
const canvas = document.createElement('canvas');
canvas.className = 'slide-bg warp';
canvas.setAttribute('aria-hidden', 'true');
canvas.width = 288;
canvas.height = 144;

const covers = new WeakMap();
let visible, renderer, frame, last, pending, disabled = false;

function draw(now) {
    if (now - last >= 1000 / 24) {
        renderer.renderFrame(now / 1000);
        last = now;
    }
    frame = requestAnimationFrame(draw);
}

function stop() {
    cancelAnimationFrame(frame);
    canvas.remove();
}

async function sync() {
    const cover = covers.get(visible);
    if (disabled || !cover || document.hidden || calm.matches) {
        pending = null;
        stop();
        return;
    }
    if (pending === cover) return;
    pending = cover;
    try {
        const { Kawarp } = await import('./vendor/kawarp/index.js');
        if (pending !== cover) return;
        renderer ??= new Kawarp(canvas, {
            blurPasses: 6, saturation: 1.65, transitionDuration: 650
        });
        renderer.loadImageElement(cover);
        if (canvas.parentElement !== visible.parentElement) visible.after(canvas);
        cancelAnimationFrame(frame);
        last = -Infinity;
        draw(performance.now());
    } catch {
        disabled = true;
        stop();
    }
}

const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
        if (entry.intersectionRatio >= 0.5) visible = entry.target;
        else if (visible === entry.target) visible = null;
    }
    sync();
}, { threshold: 0.5 });

export function setArtwork(background, cover) {
    if (cover) covers.set(background, cover);
    else covers.delete(background);
    observer.observe(background);
    if (visible === background) sync();
}

canvas.addEventListener('webglcontextlost', () => {
    disabled = true;
    stop();
});
document.addEventListener('visibilitychange', sync);
calm.addEventListener('change', sync);
