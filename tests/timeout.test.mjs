import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchWithTimeout } from '../js/timeout.js';

test('fetchWithTimeout aborts a stalled request without native AbortSignal.timeout', async t => {
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
    t.after(() => {
        if (timeoutDescriptor) Object.defineProperty(AbortSignal, 'timeout', timeoutDescriptor);
        else delete AbortSignal.timeout;
    });

    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    let signal;
    globalThis.fetch = (url, options) => {
        signal = options.signal;
        return new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
    };

    const pending = fetchWithTimeout('https://example.com', {}, 1000);
    const rejection = assert.rejects(pending, /aborted/);
    await Promise.resolve();
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1000);
    await rejection;
    assert.equal(signal.aborted, true);
});

test('the fallback timeout still covers the response body', async t => {
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    const originalFetch = globalThis.fetch;
    Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
    t.after(() => {
        if (timeoutDescriptor) Object.defineProperty(AbortSignal, 'timeout', timeoutDescriptor);
        else delete AbortSignal.timeout;
        globalThis.fetch = originalFetch;
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    let signal;
    globalThis.fetch = async (url, options) => {
        signal = options.signal;
        return { ok: true };
    };
    await fetchWithTimeout('https://example.com', {}, 1000);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1000);
    assert.equal(signal.aborted, true);
});
