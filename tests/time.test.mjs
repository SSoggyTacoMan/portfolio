// AI CODE START
import assert from 'node:assert/strict';
import test from 'node:test';
import { timeDifference } from '../js/time.js';

const original = process.env.TZ;
test.after(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
});

test('Amsterdam changes offset at the daylight saving boundary', () => {
    process.env.TZ = 'UTC';
    assert.equal(timeDifference('2026-03-29T00:59Z'), "you're 1h behind me");
    assert.equal(timeDifference('2026-03-29T01:00Z'), "you're 2h behind me");
});

test('a different calendar year still gives the right difference', () => {
    process.env.TZ = 'America/New_York';
    assert.equal(timeDifference('2026-12-31T23:30Z'), "you're 6h behind me");
});

test('fractional offsets keep minutes', () => {
    process.env.TZ = 'Asia/Kathmandu';
    assert.equal(timeDifference('2026-07-01T10:00Z'), "you're 3h 45m ahead of me");
});

test('matching clocks have no direction', () => {
    process.env.TZ = 'Europe/Amsterdam';
    assert.equal(timeDifference('2026-10-25T01:00Z'), 'same time :D');
});
// AI CODE END
