import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { installPhotoDom } from './dom.mjs';

installPhotoDom();
globalThis.Audio = class { addEventListener() {} };
const { applyActions, createActions, keepOlder, neighbour, reason, timeAgo } = await import('../js/review.js');

const flushMicrotasks = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const ids = list => list.map(item => item.id);

test('timeAgo steps from minutes to days to a date', () => {
    const now = Date.parse('2026-06-20T12:00:00Z');
    const ago = ms => timeAgo(new Date(now - ms).toISOString(), now);
    assert.equal(ago(20_000), 'just now');
    assert.equal(ago(-60_000), 'just now');
    assert.equal(ago(5 * 60_000), '5m ago');
    assert.equal(ago(3 * 3_600_000), '3h ago');
    assert.equal(ago(2 * 86_400_000), '2d ago');
    assert.equal(ago(10 * 86_400_000), '10 jun');
    assert.equal(timeAgo('nonsense', now), '');
});

test('applyActions moves, removes and sorts without changing the original', () => {
    const items = [
        { id: 'old', status: 'pending', createdAt: '2026-01-01' },
        { id: 'new', status: 'pending', createdAt: '2026-01-03' },
        { id: 'live', status: 'approved', createdAt: '2026-01-02' }
    ];
    let view = applyActions(items, []);
    assert.deepEqual([ids(view.waiting), ids(view.live)], [['new', 'old'], ['live']]);
    view = applyActions(items, [{ id: 'old', type: 'approve' }, { id: 'live', type: 'hide' }, { id: 'new', type: 'delete' }, { id: 'gone', type: 'approve' }]);
    assert.deepEqual([ids(view.waiting), ids(view.live)], [['live'], ['old']]);
    view = applyActions(items, [{ id: 'old', type: 'approve' }, { id: 'old', type: 'delete' }]);
    assert.deepEqual([ids(view.waiting), ids(view.live)], [['new'], ['live']]);
    assert.equal(items[0].status, 'pending');
});

test('a refresh keeps older pages that were already loaded', () => {
    const item = (id, day, status = 'approved') => ({ id, status, createdAt: `2026-01-0${day}T00:00:00Z` });
    const old = [item('c', 5), item('b', 4), item('a', 1), item('hidden', 2)];
    const fresh = [item('hidden', 2, 'pending'), item('d', 6), item('c', 5)];
    const kept = keepOlder(old, fresh, 'far', 'near');
    assert.deepEqual([ids(kept.items), kept.next], [['hidden', 'd', 'c', 'b', 'a'], 'far']);
    assert.equal(keepOlder([], fresh, undefined, 'near').next, 'near');
    assert.deepEqual(ids(keepOlder(old, fresh, 'far', null).items), ids(fresh));
});

test('arrow keys walk the grid', () => {
    const box = (left, top) => ({ left, top, width: 100 });
    // Three in a row, then two, then a narrower list below.
    const grid = [box(0, 0), box(120, 0), box(240, 0), box(0, 200), box(120, 200), box(0, 400)];
    assert.equal(neighbour(grid, -1, 'ArrowDown'), 0);
    assert.equal(neighbour(grid, 0, 'ArrowLeft'), 0);
    assert.equal(neighbour(grid, 2, 'ArrowRight'), 3);
    assert.equal(neighbour(grid, 1, 'ArrowDown'), 4);
    assert.equal(neighbour(grid, 2, 'ArrowDown'), 4);
    assert.equal(neighbour(grid, 4, 'ArrowUp'), 1);
    assert.equal(neighbour(grid, 5, 'ArrowDown'), 5);
    assert.equal(neighbour(grid, 5, 'ArrowRight'), 5);
    assert.equal(neighbour([], 0, 'ArrowDown'), -1);
});

test('every code has a message', () => {
    assert.match(reason('wrong_password'), /not it/);
    assert.match(reason('limit'), /too many/);
    assert.match(reason('offline'), /offline/);
    assert.equal(reason('something_new'), reason('unavailable'));
});

function setup(reply = async () => undefined) {
    const sent = [], done = [], failed = [];
    const queue = createActions({
        send: action => { sent.push(action.type + ' ' + action.id); return reply(action); },
        done: action => done.push(action.id),
        failed: (action, code) => failed.push(action.id + ' ' + code)
    });
    return { queue, sent, done, failed };
}

test('approve is sent at once, delete waits and can be undone', async t => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.after(() => mock.timers.reset());
    const { queue, sent, done } = setup();
    queue.add('a', 'approve');
    assert.deepEqual(sent, ['approve a']);
    queue.add('b', 'delete');
    queue.add('c', 'delete');
    mock.timers.tick(4000);
    assert.deepEqual(sent, ['approve a']);
    assert.equal(queue.undo().id, 'c');
    mock.timers.tick(1000);
    assert.equal(queue.undo(), undefined);
    await flushMicrotasks();
    mock.timers.tick(9000);
    assert.deepEqual(sent, ['approve a', 'delete b']);
    assert.deepEqual(done, ['a', 'b']);
    assert.deepEqual(queue.list, []);
});

test('a failed action is dropped and reported, deleting something gone is fine', async t => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.after(() => mock.timers.reset());
    const { queue, done, failed } = setup(async ({ id }) => id === 'x' ? 'unavailable' : 'missing');
    queue.add('x', 'approve');
    queue.add('y', 'delete');
    queue.add('z', 'hide');
    mock.timers.tick(5000);
    await flushMicrotasks();
    assert.deepEqual(failed, ['x unavailable', 'z missing']);
    assert.deepEqual(done, ['y']);
    assert.deepEqual(queue.list, []);
});

test('actions on one item run in order', async () => {
    const replies = [];
    const { queue, sent } = setup(() => new Promise(resolve => replies.push(resolve)));
    queue.add('a', 'approve');
    queue.add('a', 'hide');
    await flushMicrotasks();
    assert.deepEqual(sent, ['approve a']);
    assert.equal(queue.busy, 1);
    replies[0]();
    await flushMicrotasks();
    assert.deepEqual(sent, ['approve a', 'hide a']);
    replies[1]();
    await flushMicrotasks();
    assert.equal(queue.busy, 0);
    assert.equal(queue.version, 4);
});

test('flush sends waiting deletes once and resolves when they are done', async t => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.after(() => mock.timers.reset());
    const { queue, sent, done } = setup();
    queue.add('a', 'delete');
    queue.add('b', 'delete');
    const all = queue.flush();
    assert.deepEqual(sent, ['delete a', 'delete b']);
    assert.equal(queue.undoable.length, 0);
    await all;
    mock.timers.tick(9000);
    await flushMicrotasks();
    assert.deepEqual(sent, ['delete a', 'delete b']);
    assert.deepEqual(done, ['a', 'b']);
});

test('clear forgets everything, late answers included', async t => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.after(() => mock.timers.reset());
    const { queue, sent, done, failed } = setup(async () => 'signed_out');
    queue.add('a', 'approve');
    queue.add('b', 'delete');
    queue.clear();
    mock.timers.tick(9000);
    await flushMicrotasks();
    assert.deepEqual(sent, ['approve a']);
    assert.deepEqual([done, failed], [[], []]);
});
