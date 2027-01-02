import { calm } from './shared.js';

const FRAME = 1000 / 60;

// Eases a point toward a target. `rate` is the share of the distance covered in
// one 60Hz frame; scaling it by elapsed time keeps the feel the same at 120Hz.
export function follow({ rate, settle = 0.01, paint, done, running = () => true }) {
    let x = 0, y = 0, tx = 0, ty = 0, frame = 0, last = 0;
    const allowed = () => !calm.matches && !document.hidden && running();

    function step(now) {
        frame = 0;
        if (!allowed()) return;
        const elapsed = last ? Math.min(now - last, 64) : FRAME;
        last = now;
        const share = 1 - (1 - rate) ** (elapsed / FRAME);
        x += (tx - x) * share;
        y += (ty - y) * share;
        const settled = Math.abs(tx - x) + Math.abs(ty - y) < settle;
        if (settled) {
            x = tx;
            y = ty;
        }
        paint(x, y);
        if (settled) done?.();
        else frame = requestAnimationFrame(step);
    }
    function wake() {
        if (frame || !allowed()) return;
        last = 0;
        frame = requestAnimationFrame(step);
    }
    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
    }
    return {
        wake,
        stop,
        to(nextX, nextY) {
            tx = nextX;
            ty = nextY;
            wake();
        },
        jump(nextX, nextY) {
            stop();
            x = tx = nextX;
            y = ty = nextY;
            paint(x, y);
        }
    };
}
