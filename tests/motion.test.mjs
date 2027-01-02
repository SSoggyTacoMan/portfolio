import assert from 'node:assert/strict';
import test from 'node:test';

const media = { matches: false, addEventListener() {} };
globalThis.matchMedia = () => media;
globalThis.document = {
    documentElement: { classList: { toggle() {} } },
    hidden: false,
    addEventListener() {},
};
let queue = new Map(), nextId = 1;
globalThis.requestAnimationFrame = callback => {
    queue.set(nextId, callback);
    return nextId++;
};
globalThis.cancelAnimationFrame = id => queue.delete(id);

const { follow } = await import('../js/motion.js?test=motion');

function run(hz, ms, start = 1000) {
    const frames = Math.round(ms * hz / 1000);
    for (let i = 1; i <= frames; i++) {
        const callbacks = [...queue.values()];
        queue = new Map();
        callbacks.forEach(callback => callback(start + i * 1000 / hz));
    }
}

test.beforeEach(() => {
    queue = new Map();
    media.matches = false;
    document.hidden = false;
});

test('follow covers the same distance at 60Hz and 120Hz', () => {
    const at = hz => {
        let x = 0;
        queue = new Map();
        follow({ rate: 0.1, paint: value => { x = value; } }).to(100, 0);
        run(hz, 200);
        return x;
    };
    assert.ok(Math.abs(at(60) - at(120)) < 2);
});

test('follow lands exactly on its target and then stops asking for frames', () => {
    let point, finished = 0;
    follow({ rate: 0.2, paint: (x, y) => { point = [x, y]; }, done: () => finished++ }).to(5, -3);
    run(60, 2000);
    assert.deepEqual(point, [5, -3]);
    assert.equal(finished, 1);
    assert.equal(queue.size, 0);
});

test('follow stays still for reduced motion, hidden pages and paused effects', () => {
    let paints = 0, running = true;
    const motion = follow({ rate: 0.2, paint: () => paints++, running: () => running });
    media.matches = true;
    motion.to(5, 5);
    media.matches = false;
    document.hidden = true;
    motion.to(5, 5);
    document.hidden = false;
    running = false;
    motion.to(5, 5);
    assert.equal(queue.size, 0);
    assert.equal(paints, 0);
});

test('jump cancels the chase and paints once', () => {
    const points = [];
    const motion = follow({ rate: 0.2, paint: (x, y) => points.push([x, y]) });
    motion.to(9, 9);
    motion.jump(2, 3);
    run(60, 200);
    assert.deepEqual(points, [[2, 3]]);
});
