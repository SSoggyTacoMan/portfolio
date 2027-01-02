import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NUMBERS, MAX_STROKES, cleanStrokes } from '../js/doodle.js';
import {
    addPending, addPoint, cleanDoodles, dateText, hasRoom, loadError, mergePending,
    readDraft, readPending, saveDraft, savePending, sendError, simplify
} from '../js/guestbook-logic.js';

const DAY = 86400000;
const line = [{ c: 1, p: [10, 10, 50, 50] }];
function memory(start = {}) {
    const data = new Map(Object.entries(start));
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => { data.set(key, String(value)); },
        removeItem: key => { data.delete(key); }
    };
    return { data, get: () => storage };
}

// Follows the same curve as strokePath.
function rendered(p) {
    const out = [[p[0], p[1]]];
    let x = p[0], y = p[1];
    const curve = (cx, cy, ex, ey) => {
        for (let t = 0.125; t <= 1; t += 0.125) {
            const u = 1 - t;
            out.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]);
        }
        x = ex;
        y = ey;
    };
    for (let i = 2; i < p.length - 2; i += 2) curve(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    curve((x + p.at(-2)) / 2, (y + p.at(-1)) / 2, p.at(-2), p.at(-1));
    return out;
}
function furthest(a, b) {
    const near = ([x, y]) => Math.min(...b.slice(1).map(([bx, by], i) => {
        const [ax, ay] = b[i], dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    }));
    return Math.max(...a.map(near));
}
function draw(at, steps) {
    const points = [];
    for (let i = 0; i <= steps; i++) addPoint(points, ...at(i / steps));
    return points;
}

test('simplify keeps the look of curves with far fewer points', () => {
    const raw = draw(t => [200 + Math.cos(t * 6.283) * 120, 150 + Math.sin(t * 6.283) * 120], 500);
    const small = simplify(raw);
    assert.ok(small.length < raw.length / 4, `${small.length} of ${raw.length}`);
    assert.ok(furthest(rendered(raw), rendered(small)) < 1.6);
    assert.ok(cleanStrokes([{ c: 0, p: small }]));
});

test('simplify keeps sharp corners sharp', () => {
    const raw = draw(t => t < 0.5 ? [40 + t * 400, 250 - t * 400] : [240 + (t - 0.5) * 200, 50 + (t - 0.5) * 400], 300);
    const small = simplify(raw);
    assert.ok(small.length < 60, String(small.length));
    assert.ok(furthest(rendered(raw), rendered(small)) < 1.6);
});

test('simplify stays quick for a long scribble', () => {
    const raw = draw(t => [200 + Math.sin(t * 900) * 190, 150 + Math.cos(t * 731) * 140], 4000);
    const start = performance.now();
    const small = simplify(raw);
    assert.ok(performance.now() - start < 400);
    assert.ok(small.length <= raw.length);
});

test('simplify handles taps, straight lines and retraced lines', () => {
    assert.deepEqual(simplify([12.4, 80.6]), [12, 81]);
    assert.deepEqual(simplify([12, 80, 12.2, 80.1]), [12, 80]);
    assert.deepEqual(simplify(draw(t => [t * 300, 20], 200)), [0, 20, 300, 20]);
    // There and back again has no length between its ends.
    const back = simplify(draw(t => [50 + Math.sin(t * Math.PI) * 200, 50], 200));
    assert.ok(back.some((value, i) => i % 2 === 0 && value >= 248));
});

test('pen positions stay on the sheet and always follow the pen', () => {
    const points = [];
    addPoint(points, -20, 900);
    assert.deepEqual(points, [0, 300]);
    addPoint(points, 1, 300);
    addPoint(points, 1.2, 300);
    assert.deepEqual(points, [0, 300, 1.2, 300]);
    addPoint(points, 1.2, 300);
    assert.equal(points.length, 4);
    addPoint(points, 30, 280);
    assert.deepEqual(points.slice(-2), [30, 280]);
});

test('a full sheet has no room', () => {
    assert.equal(hasRoom([]), true);
    assert.equal(hasRoom(Array(MAX_STROKES - 1).fill({ c: 0, p: [1, 1] })), true);
    assert.equal(hasRoom(Array(MAX_STROKES).fill({ c: 0, p: [1, 1] })), false);
    assert.equal(hasRoom([{ c: 0, p: Array(MAX_NUMBERS).fill(1) }]), false);
    assert.equal(hasRoom([{ c: 0, p: Array(MAX_NUMBERS / 2).fill(1) }], MAX_NUMBERS / 2), false);
});

test('drafts survive a reload and broken ones are ignored', () => {
    const session = memory();
    saveDraft(session.get, { strokes: line, name: 'milo', ink: 2 });
    assert.deepEqual(readDraft(session.get), { strokes: line, name: 'milo', ink: 2 });
    saveDraft(session.get, { strokes: [], name: '', ink: 2 });
    assert.equal(session.data.size, 0);
    const empty = { strokes: [], name: '', ink: 0 };
    assert.deepEqual(readDraft(session.get), empty);
    for (const text of ['{', 'null', '5', '{"strokes":[{"c":9,"p":[1,1]}],"ink":"x"}', '{"ink":77}']) {
        assert.deepEqual(readDraft(memory({ 'doodle-draft': text }).get), empty);
    }
});

test('blocked storage never throws', () => {
    const blocked = () => { throw new Error('SecurityError'); };
    assert.deepEqual(readPending(blocked), []);
    assert.deepEqual(readDraft(blocked).strokes, []);
    savePending(blocked, [{ id: 'a', strokes: line, createdAt: 1 }]);
    saveDraft(blocked, { strokes: line, name: '' });
});

test('pending doodles are limited to three and expire after two weeks', () => {
    const local = memory();
    const now = 100 * DAY;
    let pending = [];
    for (const id of ['a', 'b', 'c', 'd']) pending = addPending(pending, { id, name: id, strokes: line, createdAt: now });
    assert.deepEqual(pending.map(item => item.id), ['d', 'c', 'b']);
    pending[2].createdAt = now - 15 * DAY;
    savePending(local.get, pending);
    const loaded = readPending(local.get, now);
    assert.deepEqual(loaded.map(item => item.id), ['d', 'c']);
    assert.ok(loaded.every(item => item.pending));
    savePending(local.get, []);
    assert.equal(local.data.size, 0);
});

test('damaged pending doodles are skipped', () => {
    const now = 100 * DAY;
    const good = { id: 'ok', name: 'x', strokes: line, createdAt: now };
    const saved = [null, 4, { ...good, id: 5 }, { ...good, strokes: 'no' }, { ...good, createdAt: 'x' }, good];
    assert.deepEqual(readPending(memory({ doodles: JSON.stringify(saved) }).get, now).map(item => item.id), ['ok']);
    assert.deepEqual(readPending(memory({ doodles: '{"a":1}' }).get, now), []);
});

test('pending doodles go first until they are public', () => {
    const pending = [{ id: 'mine', pending: true }, { id: 'new', pending: true }];
    const merged = mergePending(pending, [{ id: 'other' }, { id: 'mine' }, { id: 'other' }]);
    assert.deepEqual(merged.pending.map(item => item.id), ['new']);
    assert.deepEqual(merged.notes, [{ id: 'new', pending: true }, { id: 'other' }, { id: 'mine' }]);
});

test('a doodle older than the loaded page does not claim to be waiting', () => {
    const pending = [{ id: 'new', pending: true, createdAt: 300 }, { id: 'old', pending: true, createdAt: 100 }];
    const page = [{ id: 'a', createdAt: new Date(200).toISOString() }];
    const tags = more => mergePending(pending, page, more).notes.map(item => Boolean(item.pending));
    assert.deepEqual(tags(true), [true, false, false]);
    assert.deepEqual(tags(false), [true, true, false]);
    assert.equal(mergePending(pending, page, true).pending.length, 2);
});

test('odd doodles from the server are skipped', () => {
    const list = [{ id: 1, name: ' a  b ', strokes: line, createdAt: 5 }, { id: 2, strokes: [] }, null, { strokes: line }];
    assert.deepEqual(cleanDoodles(list), [{ id: '1', name: 'a b', strokes: line, createdAt: 5 }]);
    assert.deepEqual(cleanDoodles({}), []);
});

test('every failure gets a friendly message', () => {
    assert.match(sendError(429), /tomorrow/);
    assert.match(sendError(503), /nap/);
    assert.match(sendError(413), /undo/);
    assert.match(sendError(0, false), /offline/);
    const messages = [0, 400, 413, 429, 500, 503].map(status => sendError(status));
    assert.equal(new Set(messages).size, messages.length);
    assert.match(loadError(false), /offline/);
});

test('dates are lowercase and bad ones are left out', () => {
    assert.equal(dateText('2027-01-02T12:00:00Z'), '2 january 2027');
    for (const value of [null, undefined, 'soon']) assert.equal(dateText(value), '');
});
