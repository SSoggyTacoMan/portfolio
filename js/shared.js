export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function countUp(el) {
    const total = +el.dataset.count;
    const show = n => el.textContent = Math.round(n).toLocaleString('en');
    const start = performance.now();
    el.start = start;
    // keep the final width, so nothing next to it moves while counting
    el.style.minWidth = '';
    show(total);
    if (calm.matches) return;
    el.style.minWidth = el.offsetWidth + 'px';
    const step = now => {
        if (el.start !== start) return;
        const t = Math.min(1, Math.max(0, now - start) / 1400);
        show(total * (1 - (1 - t) ** 4));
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
