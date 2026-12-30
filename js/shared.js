export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const pauseMotion = () => document.documentElement.classList.toggle('motion-paused', document.hidden || calm.matches);
pauseMotion();
document.addEventListener('visibilitychange', pauseMotion);
calm.addEventListener('change', pauseMotion);

const numberFormat = new Intl.NumberFormat('en');

export function rollTo(target, to, from, animate = true) {
    const end = Math.round(to);
    const start = from == null ? Number(target.dataset.value ?? 0) : Math.round(from);
    const text = numberFormat.format(end);
    target.dataset.value = String(end);
    target._rollId = (target._rollId || 0) + 1;
    const rollId = target._rollId;

    for (const anim of target.getAnimations({ subtree: true })) anim.cancel();

    if (!animate || calm.matches || start === end || !Number.isFinite(start) || !Number.isFinite(end)) {
        target.textContent = text;
        target.removeAttribute('aria-label');
        target.classList.remove('rolling');
        return;
    }

    const oldChars = [...numberFormat.format(start)];
    const newChars = [...text];
    const len = Math.max(oldChars.length, newChars.length);
    while (oldChars.length < len) oldChars.unshift('');
    while (newChars.length < len) newChars.unshift('');

    const up = end > start;
    target.setAttribute('aria-label', text);
    target.classList.add('rolling');
    const frag = document.createDocumentFragment();
    const anims = [];
    let col = 0;

    for (let i = 0; i < len; i++) {
        const a = oldChars[i];
        const b = newChars[i];
        const digitA = /^[0-9]$/.test(a);
        const digitB = /^[0-9]$/.test(b);

        if (a === b && !(start === 0 && a === '0')) {
            const slot = el('span', 'digit', b);
            slot.setAttribute('aria-hidden', 'true');
            frag.append(slot);
            continue;
        }
        if (!digitB) {
            const slot = el('span', b ? 'digit sep' : 'digit out', b || a);
            slot.setAttribute('aria-hidden', 'true');
            frag.append(slot);
            const delay = Math.min(col * 30, 120);
            if (b) {
                anims.push(slot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay, easing: 'ease-out', fill: 'backwards' }));
            } else {
                anims.push(slot.animate(
                    [
                        { opacity: 1, maxWidth: '1.2ch', transform: 'translate3d(0, 0, 0)' },
                        { opacity: 0, maxWidth: '0px', transform: `translate3d(0, ${up ? '-18%' : '18%'}, 0)` },
                    ],
                    { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
                ));
            }
            continue;
        }

        const fromD = digitA ? +a : 0;
        const toD = +b;
        // A short reel keeps large range changes readable on slower displays.
        const distance = up ? (toD - fromD + 10) % 10 : (fromD - toD + 10) % 10;
        const steps = Math.min(distance || 10, 3);

        const slot = el('span', 'digit slot');
        slot.setAttribute('aria-hidden', 'true');
        const reel = el('span', 'reel');
        for (let s = 0; s <= steps; s++) {
            const offset = Math.round(s * (distance || 10) / steps);
            const d = ((up ? fromD : toD) + offset) % 10;
            reel.append(el('span', '', String(d)));
        }
        slot.append(reel);
        frag.append(slot);

        const shift = `translate3d(0, ${-(steps / (steps + 1)) * 100}%, 0)`;
        const keyframes = up
            ? [{ transform: 'translate3d(0, 0, 0)' }, { transform: shift }]
            : [{ transform: shift }, { transform: 'translate3d(0, 0, 0)' }];
        const delay = Math.min(col * 24, 96);
        const duration = 340 + steps * 55;

        if (!digitA) {
            anims.push(slot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay, easing: 'ease-out', fill: 'backwards' }));
        }
        anims.push(reel.animate(keyframes, {
            duration,
            delay,
            easing: 'cubic-bezier(.3, 0, .2, 1)',
            fill: 'both',
        }));
        col++;
    }

    target.replaceChildren(frag);
    Promise.all(anims.map(x => x.finished)).then(() => {
        if (target._rollId !== rollId) return;
        target.textContent = text;
        target.removeAttribute('aria-label');
        target.classList.remove('rolling');
    }, () => {});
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
