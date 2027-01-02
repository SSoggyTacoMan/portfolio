import { calm } from './shared.js';

const SPREAD = 24; // ms for the front to cross one cell
const BOUNCE = 720;
const GLOW = 340;
const MARGIN = 16; // room for cells pushed past the edge of the chart

// How one wave moves a cell `distance` away, `time` ms after the click.
// push is in px away from the click, grow is added to the scale, glow is 0 to 1.
export function waveAt(distance, level, time) {
    const local = time - distance * SPREAD;
    if (local <= 0 || local >= BOUNCE) return null;
    const power = Math.max(0.3, 1 - distance / 32);
    const p = local / BOUNCE;
    // A damped swing: out to about 1, back past rest, then settling on 0.
    const swing = 2.3 * Math.sin(2.2 * Math.PI * p) * Math.exp(-3 * p) * (1 - p);
    const g = local / GLOW;
    return {
        push: distance ? 7 * power * swing : 0,
        grow: swing * ((distance ? 0.4 : 0.9) * power + level * 0.07),
        glow: g < 1 ? Math.sin(Math.PI * g ** 0.6) * (level ? 1 : power) : 0
    };
}

// Draws every wave on one canvas over the chart. Animating the cells themselves
// takes hundreds of animations and layers per click, which drops frames.
export function rippler(heat) {
    let canvas, ctx, cells = [], waves = [], frame = 0, radius = 3, width = 0, startWidth = 0;

    function start() {
        canvas = document.createElement('canvas');
        ctx = canvas.getContext?.('2d');
        if (!ctx) return false;
        const box = heat.getBoundingClientRect();
        const colors = new Map();
        cells = [];
        for (const cell of heat.querySelectorAll('i')) {
            const rect = cell.getBoundingClientRect();
            if (!rect.width) continue;
            const level = +cell.dataset.level;
            if (!colors.has(level)) {
                const style = getComputedStyle(cell);
                colors.set(level, style.backgroundColor);
                radius = parseFloat(style.borderRadius) || 0;
            }
            cells.push({
                x: rect.left - box.left + rect.width / 2 + MARGIN,
                y: rect.top - box.top + rect.height / 2 + MARGIN,
                size: rect.width,
                col: +cell.style.getPropertyValue('--col'),
                row: +cell.style.getPropertyValue('--row'),
                level,
                color: colors.get(level)
            });
        }
        const dpr = Math.min(devicePixelRatio || 1, 2);
        width = box.width;
        startWidth = heat.clientWidth;
        const w = box.width + MARGIN * 2, h = box.height + MARGIN * 2;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        ctx.scale(canvas.width / w, canvas.height / h);
        return true;
    }

    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
        waves = [];
        heat.classList.remove('rippling');
        canvas?.remove();
        canvas = ctx = null;
    }

    function draw(now) {
        ctx.clearRect(0, 0, width + MARGIN * 2, canvas.height);
        for (const cell of cells) {
            let x = cell.x, y = cell.y, scale = 1, glow = 0;
            for (const wave of waves) {
                const dx = cell.col - wave.col, dy = cell.row - wave.row;
                const distance = Math.hypot(dx, dy);
                const moved = waveAt(distance, cell.level, now - wave.began);
                if (!moved) continue;
                if (distance) {
                    x += dx / distance * moved.push;
                    y += dy / distance * moved.push;
                }
                scale += moved.grow;
                glow = Math.max(glow, moved.glow);
            }
            const size = cell.size * Math.max(0.3, Math.min(2.2, scale));
            ctx.beginPath();
            ctx.roundRect(x - size / 2, y - size / 2, size, size, radius * size / cell.size);
            ctx.fillStyle = cell.color;
            ctx.fill();
            if (glow > 0.01) {
                ctx.globalAlpha = glow;
                ctx.fillStyle = cell.level ? '#f0f9ff' : '#60a5fa';
                ctx.fill();
                ctx.globalAlpha = 1;
            }
        }
    }

    function step(now) {
        waves = waves.filter(wave => now - wave.began < wave.lasts);
        // A resize moves the cells, so hand back to the real ones.
        if (!waves.length || calm.matches || heat.clientWidth !== startWidth) return stop();
        draw(now);
        frame = requestAnimationFrame(step);
    }

    return function ripple(cell) {
        if (calm.matches || (!canvas && !start())) return;
        const col = +cell.style.getPropertyValue('--col'), row = +cell.style.getPropertyValue('--row');
        const reach = Math.max(...cells.map(other => Math.hypot(other.col - col, other.row - row)));
        waves.push({ col, row, began: performance.now(), lasts: reach * SPREAD + BOUNCE });
        if (waves.length > 5) waves.shift();
        if (frame) return;
        // Draw first, then swap, so there is never a frame without cells.
        draw(performance.now());
        heat.append(canvas);
        heat.classList.add('rippling');
        frame = requestAnimationFrame(step);
    };
}
