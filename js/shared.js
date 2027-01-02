export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const pauseMotion = () => document.documentElement.classList.toggle('motion-paused', document.hidden || calm.matches);
pauseMotion();
document.addEventListener('visibilitychange', pauseMotion);
calm.addEventListener('change', pauseMotion);

const numberFormat = new Intl.NumberFormat('en');
/* AI CODE START */
export function rollTo(target, to, from, animate = true) {
    const end = Math.round(to);
    const start = from == null ? Number(target.dataset.value ?? 0) : Math.round(from);
    const text = numberFormat.format(end);
    target.dataset.value = String(end);
    target.textContent = text;
    if (!animate || calm.matches || document.hidden || start === end ||
        !Number.isFinite(start) || !Number.isFinite(end)) return;

    // Only the final value takes up space. Never animate column widths.
    const value = el('span', 'roll-value', text);
    const strip = el('span', 'roll-strip', value);
    target.replaceChildren(strip);
    const direction = end > start ? 1 : -1;
    const timing = { duration: 380, easing: 'cubic-bezier(.25, .1, .2, 1)', fill: 'both' };
    const oldText = numberFormat.format(start);
    // A longer outgoing value would clip against the narrower new column.
    if (oldText.length <= text.length) {
        const previous = el('span', 'roll-previous', oldText);
        previous.setAttribute('aria-hidden', 'true');
        strip.prepend(previous);
        previous.animate([
            { transform: 'translateY(0)', opacity: 1 },
            { transform: `translateY(${-direction * 70}%)`, opacity: 0 }
        ], timing);
    }
    const incoming = value.animate([
        { transform: `translateY(${direction * 70}%)`, opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 }
    ], timing);
    incoming.onfinish = incoming.oncancel = () => {
        if (strip.parentNode === target) strip.replaceWith(text);
    };
}

export function countUp(target) {
    rollTo(target, +target.dataset.count, 0);
}

export function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
}
/* AI CODE END */
