/* AI CODE START */
import { calm } from './shared.js';

const fades = new WeakMap();

// music.js paints each tiny artwork canvas once. CSS moves the canvas and this
// short opacity fade handles track changes without a JavaScript frame loop.
export function setArtwork(background, cover) {
    fades.get(background)?.cancel();
    fades.delete(background);
    background.classList.toggle('ambient', Boolean(cover));
    if (!cover || calm.matches || document.hidden || !background.animate) return;

    const fade = background.animate(
        [{ opacity: 0.35 }, { opacity: 1 }],
        { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }
    );
    fades.set(background, fade);
    fade.onfinish = fade.oncancel = () => {
        if (fades.get(background) === fade) fades.delete(background);
    };
}
/* AI CODE END */
