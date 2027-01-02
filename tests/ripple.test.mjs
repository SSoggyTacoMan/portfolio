import assert from 'node:assert/strict';
import test from 'node:test';

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
let canvases = 0, now = 0, queued = null;
const ctx = { scale() {}, clearRect() {}, beginPath() {}, fill() {}, roundRect() { ctx.drawn++; }, drawn: 0 };
globalThis.document = {
    documentElement: { classList: { toggle() {} } },
    hidden: false,
    addEventListener() {},
    createElement() {
        canvases++;
        return { style: {}, getContext: () => ctx, remove() { this.removed = true; } };
    },
};
globalThis.getComputedStyle = () => ({ backgroundColor: 'blue', borderRadius: '3px' });
globalThis.devicePixelRatio = 2;
globalThis.requestAnimationFrame = callback => { queued = callback; return 1; };
globalThis.cancelAnimationFrame = () => { queued = null; };
performance.now = () => now;

const { rippler, waveAt } = await import('../js/ripple.js?test=ripple');

function chart(columns) {
    const classes = new Set();
    const cells = Array.from({ length: columns }, (_, i) => ({
        dataset: { level: String(i % 5) },
        style: { getPropertyValue: name => name === '--col' ? String(i + 1) : '2' },
        // The first column is hidden on phones.
        getBoundingClientRect: () => ({ left: i * 12, top: 0, width: i ? 10 : 0, height: 10 }),
    }));
    return {
        cells, classes, clientWidth: 300, children: [],
        querySelectorAll: () => cells,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 100 }),
        append(node) { this.children.push(node); },
        classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    };
}
function advance(time) {
    now = time;
    const callback = queued;
    queued = null;
    callback?.(now);
}

test.beforeEach(() => { canvases = 0; now = 0; queued = null; ctx.drawn = 0; media.matches = false; });

test('a wave arrives later further out, pushes away first and ends at rest', () => {
    assert.equal(waveAt(10, 2, 200), null);
    const hit = waveAt(10, 2, 340);
    assert.ok(hit.push > 0 && hit.grow > 0 && hit.glow > 0);
    assert.equal(waveAt(10, 2, 10 * 24 + 720), null);
    const end = waveAt(10, 2, 10 * 24 + 715);
    assert.ok(Math.abs(end.push) < 0.05 && Math.abs(end.grow) < 0.01);
    assert.ok(waveAt(0, 4, 100).grow > waveAt(20, 4, 20 * 24 + 100).grow);
});

test('overlapping waves share one canvas and clean up when they finish', () => {
    const heat = chart(20);
    const ripple = rippler(heat);
    ripple(heat.cells[10]);
    assert.ok(heat.classes.has('rippling'));
    assert.equal(ctx.drawn, 19, 'only visible cells are drawn');
    now = 100;
    ripple(heat.cells[3]);
    advance(200);
    assert.equal(canvases, 1);
    advance(5000);
    assert.equal(heat.classes.has('rippling'), false);
    assert.equal(heat.children[0].removed, true);
    assert.equal(queued, null);
});

test('reduced motion and resizing never leave the real cells hidden', () => {
    const heat = chart(20);
    const ripple = rippler(heat);
    media.matches = true;
    ripple(heat.cells[5]);
    assert.equal(canvases, 0);
    media.matches = false;
    ripple(heat.cells[5]);
    heat.clientWidth = 200;
    advance(50);
    assert.equal(heat.classes.has('rippling'), false);
});
