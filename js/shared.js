export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const pauseMotion = () => document.documentElement.classList.toggle('motion-paused', document.hidden || calm.matches);
pauseMotion();
document.addEventListener('visibilitychange', pauseMotion);
calm.addEventListener('change', pauseMotion);

export function countUp(el) {
    const total = +el.dataset.count;
    const format = new Intl.NumberFormat('en');
    let previous;
    const show = n => {
        const value = Math.round(n);
        if (value === previous) return;
        previous = value;
        el.textContent = format.format(value);
    };
    const start = performance.now();
    el.start = start;
    // keep the final width, so nothing next to it moves while counting
    el.style.minWidth = '';
    show(total);
    if (calm.matches) return;
    el.style.minWidth = el.offsetWidth + 'px';
    let last = 0;
    const step = now => {
        if (el.start !== start) return;
        const t = Math.min(1, Math.max(0, now - start) / 1400);
        if (now - last >= 1000 / 30 || t === 1) {
            show(total * (1 - (1 - t) ** 4));
            last = now;
        }
        if (t < 1) requestAnimationFrame(step);
        else el.style.minWidth = '';
    };
    requestAnimationFrame(step);
}

export function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
}
