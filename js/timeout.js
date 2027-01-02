// Fetch with a timeout on both modern browsers and browsers that only have
// AbortController. A parent signal, when supplied, is forwarded and cleaned up.
export async function fetchWithTimeout(url, options = {}, ms = 10000) {
    if (!options.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        return fetch(url, { ...options, signal: AbortSignal.timeout(ms) });
    }
    if (typeof AbortController === 'undefined') return fetch(url, options);

    const controller = new AbortController();
    const parent = options.signal;
    const abort = () => controller.abort();
    if (parent?.aborted) controller.abort();
    else parent?.addEventListener?.('abort', abort, { once: true });

    const timer = setTimeout(abort, ms);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
        parent?.removeEventListener?.('abort', abort);
    }
}
