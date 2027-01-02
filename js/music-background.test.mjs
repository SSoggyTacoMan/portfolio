// AI CODE START
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
globalThis.document = {
    hidden: false,
    documentElement: { classList: { toggle() {} } },
    addEventListener() {},
};

const { setArtwork } = await import('./music-background.js');

function background() {
    const classes = new Set();
    return {
        animations: [],
        classList: {
            toggle(name, force) { force ? classes.add(name) : classes.delete(name); },
            contains(name) { return classes.has(name); },
        },
        animate(frames, options) {
            const animation = {
                frames,
                options,
                cancelled: false,
                cancel() { this.cancelled = true; this.oncancel?.(); },
            };
            this.animations.push(animation);
            return animation;
        },
    };
}

test('artwork changes use a short compositor fade and can be cancelled', () => {
    const canvas = background();
    setArtwork(canvas, {});
    assert.equal(canvas.classList.contains('ambient'), true);
    assert.equal(canvas.animations.length, 1);
    assert.deepEqual(canvas.animations[0].frames, [{ opacity: 0.35 }, { opacity: 1 }]);

    const fade = canvas.animations[0];
    setArtwork(canvas, null);
    assert.equal(fade.cancelled, true);
    assert.equal(canvas.classList.contains('ambient'), false);
});

test('reduced motion keeps artwork static', () => {
    media.matches = true;
    const canvas = background();
    setArtwork(canvas, {});
    assert.equal(canvas.classList.contains('ambient'), true);
    assert.equal(canvas.animations.length, 0);
    media.matches = false;
});

test('the ambient renderer has no JavaScript frame loop or WebGL context', async () => {
    const source = await readFile(new URL('./music-background.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /requestAnimationFrame|setInterval|webgl|Kawarp/i);
});
// AI CODE END
