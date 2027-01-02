import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { Problem } from './http.mjs';

const COOKIE = 'guestbook_session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;

function password() {
    const value = process.env.GUESTBOOK_PASSWORD;
    if (!value) throw new Problem(503, 'unavailable');
    return value;
}

// Each purpose gets its own key, so a value signed for one is useless for another.
const sign = (purpose, text) => {
    const key = createHmac('sha256', password()).update('guestbook:' + purpose).digest();
    return createHmac('sha256', key).update(text).digest('base64url');
};
// Hashing first gives equal lengths, so neither length nor content leaks through timing.
const digest = text => createHash('sha256').update(text).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

export const rightPassword = attempt => same(attempt, password());

// Anyone with IPv6 owns a whole /64, so that counts as one visitor.
export function visitorAddress(request) {
    const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0];
    const ip = (request.headers.get('x-real-ip') ?? forwarded ?? '').trim();
    if (isIP(ip) === 4) return ip;
    if (isIP(ip) !== 6) return 'unknown';
    // The URL parser turns every spelling of an address into the same one.
    const [head, tail] = new URL(`http://[${ip.split('%')[0]}]`).hostname.slice(1, -1).split('::');
    const start = head ? head.split(':') : [];
    const end = tail ? tail.split(':') : [];
    const groups = [...start, ...Array(8 - start.length - end.length).fill('0'), ...end];
    if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
        return groups.slice(6).flatMap(group => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]).join('.');
    }
    return groups.slice(0, 4).join(':') + '::/64';
}

// Counts one use before the work happens, so parallel requests cannot slip past.
export async function spend(store, scope, request, kind, max) {
    const day = new Date().toISOString().slice(0, 10);
    const key = sign('visitor', `${visitorAddress(request)}|${day}|${kind}`);
    if (!await store.hit(scope, key, day, max)) throw new Problem(429, 'limit');
}

// A shared daily cap, so many visitors together cannot fill the database either.
export async function spendShared(store, scope) {
    const day = new Date().toISOString().slice(0, 10);
    if (!await store.hit(scope, 'everyone', day, 500)) throw new Problem(429, 'limit');
}

function cookie(request, value, maxAge) {
    const { protocol, hostname } = new URL(request.url);
    const local = protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
    return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${local ? '' : '; Secure'}`;
}

export function startSession(request) {
    const expires = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    return cookie(request, `${expires}.${sign('session', expires)}`, SESSION_SECONDS);
}

export const endSession = request => cookie(request, '', 0);

export function requireSession(request) {
    password();
    const signedIn = (request.headers.get('cookie') ?? '').split(';').some(part => {
        const [, expires, signature] = part.trim().match(/^guestbook_session=(\d{10})\.([\w-]{43})$/) ?? [];
        return expires && same(signature, sign('session', expires)) && Number(expires) > Date.now() / 1000;
    });
    if (!signedIn) throw new Problem(401, 'signed_out');
}
