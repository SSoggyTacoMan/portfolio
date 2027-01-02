// The request and response rules every guestbook endpoint shares.
const MAX_BODY = 64 * 1024;
const SHARED = 'public, max-age=0, s-maxage=30';

// An expected failure. Visitors only ever see the short code.
export class Problem extends Error {
    constructor(status, code) {
        super(code);
        this.status = status;
    }
}

export function json(data, { status = 200, shared = false, headers = {} } = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': shared ? SHARED : 'no-store',
            'X-Content-Type-Options': 'nosniff',
            ...headers
        }
    });
}

// Anything unexpected, like a sleeping database, becomes a plain 503.
export function endpoint(handler) {
    return async request => {
        try {
            return await handler(request);
        } catch (error) {
            if (error instanceof Problem) return json({ error: error.message }, { status: error.status });
            console.error('guestbook:', error?.code ?? '', error?.message);
            return json({ error: 'unavailable' }, { status: 503 });
        }
    };
}

function sameOrigin(request) {
    const host = request.headers.get('host') ?? new URL(request.url).host;
    try {
        return new URL(request.headers.get('origin')).host === host.toLowerCase();
    } catch {
        return false;
    }
}

// Counts the bytes that really arrive, since content-length can be missing or wrong.
async function readText(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.body ?? []) {
        size += chunk.byteLength;
        if (size > MAX_BODY) throw new Problem(413, 'too_big');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}

export async function readBody(request) {
    if (!sameOrigin(request)) throw new Problem(403, 'wrong_origin');
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') throw new Problem(415, 'wrong_type');
    const text = await readText(request);
    let body;
    try {
        body = JSON.parse(text);
    } catch {
        throw new Problem(400, 'invalid');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Problem(400, 'invalid');
    return body;
}
