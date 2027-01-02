// The parts of the guestbook that don't touch the page, so they can be tested.
import { HEIGHT, INKS, MAX_NAME, MAX_NUMBERS, MAX_STROKES, WIDTH, cleanStrokes, cleanText } from './doodle.js';

export const MAX_PENDING = 3;
export const PENDING_DAYS = 14;
const DAY = 86400000;
const PENDING_KEY = 'doodles';
const DRAFT_KEY = 'doodle-draft';
const SPACING = 1.6; // closer samples than this only add jitter
const HEADROOM = 200; // don't start a stroke that would stop right away

const clamp = (value, max) => Math.max(0, Math.min(max, value));

// Adds a pen position. The last point always sits under the pen, so it is
// replaced until the pen has moved far enough to keep it.
export function addPoint(points, x, y) {
    const n = points.length;
    x = Math.round(clamp(x, WIDTH) * 10) / 10;
    y = Math.round(clamp(y, HEIGHT) * 10) / 10;
    if (n && points[n - 2] === x && points[n - 1] === y) return;
    if (n >= 4 && Math.hypot(points[n - 2] - points[n - 4], points[n - 1] - points[n - 3]) < SPACING) points.length = n - 2;
    points.push(x, y);
}

// Distance from a point to the line between two others.
function offLine(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

// How far strokePath's curve stays away from point b, between points a and c.
function missedBy(points, a, b, c) {
    const bx = points[b * 2], by = points[b * 2 + 1];
    const ax = (points[a * 2] - bx) / 2, ay = (points[a * 2 + 1] - by) / 2;
    const cx = (points[c * 2] - bx) / 2, cy = (points[c * 2 + 1] - by) / 2;
    let nearest = Infinity, x = ax, y = ay;
    for (let step = 1; step <= 16; step++) {
        const t = step / 16, u = 1 - t;
        const nextX = u * u * ax + t * t * cx, nextY = u * u * ay + t * t * cy;
        nearest = Math.min(nearest, offLine(0, 0, x, y, nextX, nextY));
        x = nextX;
        y = nextY;
    }
    return nearest;
}

// Drops the points a stroke can do without and rounds the rest to whole units.
// strokePath curves past its points instead of through them, so dropping too
// many near a corner would round it off. Those corners get their neighbours back.
export function simplify(points, tolerance = 0.6) {
    const count = points.length / 2;
    const keep = new Set([0, count - 1]);
    const spans = [[0, count - 1]];
    while (spans.length) {
        const [from, to] = spans.pop();
        const line = [points[from * 2], points[from * 2 + 1], points[to * 2], points[to * 2 + 1]];
        let worst = tolerance, at = -1;
        for (let i = from + 1; i < to; i++) {
            const off = offLine(points[i * 2], points[i * 2 + 1], ...line);
            if (off > worst) {
                worst = off;
                at = i;
            }
        }
        if (at > 0) {
            keep.add(at);
            spans.push([from, at], [at, to]);
        }
    }

    let kept = [...keep].sort((a, b) => a - b);
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 1; i < kept.length - 1; i++) {
            const [a, b, c] = [kept[i - 1], kept[i], kept[i + 1]];
            if (missedBy(points, a, b, c) <= tolerance) continue;
            for (const middle of [(a + b) >> 1, (b + c) >> 1]) {
                if (keep.has(middle)) continue;
                keep.add(middle);
                changed = true;
            }
        }
        kept = [...keep].sort((a, b) => a - b);
    }

    const result = [];
    for (const i of kept) {
        const x = Math.round(points[i * 2]), y = Math.round(points[i * 2 + 1]);
        if (result.at(-2) !== x || result.at(-1) !== y) result.push(x, y);
    }
    return result;
}

export const countNumbers = strokes => strokes.reduce((sum, stroke) => sum + stroke.p.length, 0);
export const hasRoom = (strokes, drawing = 0) =>
    strokes.length < MAX_STROKES && countNumbers(strokes) + drawing <= MAX_NUMBERS - HEADROOM;

// Storage can be full, blocked or edited by hand, and none of that may break the page.
function read(storage, key) {
    try { return JSON.parse(storage().getItem(key)); } catch { return null; }
}
function write(storage, key, value) {
    try {
        if (value) storage().setItem(key, JSON.stringify(value));
        else storage().removeItem(key);
    } catch {}
}

export function readDraft(storage) {
    const draft = read(storage, DRAFT_KEY);
    return {
        strokes: cleanStrokes(draft?.strokes) || [],
        name: cleanText(draft?.name, MAX_NAME),
        ink: INKS[draft?.ink] ? Number(draft.ink) : 0
    };
}
export function saveDraft(storage, draft) {
    write(storage, DRAFT_KEY, draft?.strokes.length || draft?.name ? draft : null);
}

// Your own doodles that nobody else can see yet, newest first.
export function readPending(storage, now = Date.now()) {
    const saved = read(storage, PENDING_KEY);
    if (!Array.isArray(saved)) return [];
    const pending = [];
    for (const item of saved) {
        const strokes = cleanStrokes(item?.strokes);
        if (!strokes || typeof item.id !== 'string' || !Number.isFinite(item.createdAt)) continue;
        if (now - item.createdAt > PENDING_DAYS * DAY) continue;
        pending.push({ id: item.id, name: cleanText(item.name, MAX_NAME), strokes, createdAt: item.createdAt, pending: true });
    }
    return pending.slice(0, MAX_PENDING);
}
export function savePending(storage, pending) {
    write(storage, PENDING_KEY, pending.length ? pending.map(({ id, name, strokes, createdAt }) => ({ id, name, strokes, createdAt })) : null);
}
export const addPending = (pending, item) =>
    [{ ...item, pending: true }, ...pending.filter(other => other.id !== item.id)].slice(0, MAX_PENDING);

// Only what the wall can draw, whatever the server sent.
export function cleanDoodles(list) {
    if (!Array.isArray(list)) return [];
    return list.flatMap(item => {
        const strokes = cleanStrokes(item?.strokes);
        if (!strokes || item.id == null) return [];
        return [{ id: String(item.id), name: cleanText(item.name, MAX_NAME), strokes, createdAt: item.createdAt }];
    });
}

// Once a doodle is public it is no longer pending. Anything else of yours goes first.
// With `more` to load, one older than the page may be public by now, so it loses its tag.
export function mergePending(pending, doodles, more = false) {
    const seen = new Set();
    const approved = doodles.filter(({ id }) => !seen.has(id) && seen.add(id));
    const waiting = pending.filter(({ id }) => !seen.has(id));
    const oldest = more ? Date.parse(approved.at(-1)?.createdAt) : NaN;
    const notes = waiting.map(item => item.createdAt < oldest ? { ...item, pending: false } : item);
    return { pending: waiting, notes: [...notes, ...approved] };
}

export function sendError(status, online = true) {
    if (!online) return 'looks like you’re offline. your doodle is safe here, try again in a bit';
    switch (status) {
        case 429: return 'that’s enough doodles for one day :D come back tomorrow!';
        case 503: return 'the wall is taking a nap. your doodle is still here, try again in a bit';
        case 413: return 'that’s a lot of ink. undo a few strokes and try again?';
        case 400: return 'the wall didn’t like that one. change it a bit and try again?';
        case 0: return 'couldn’t reach the wall. your doodle is still here, try again?';
        default: return 'that didn’t stick. your doodle is still here, try again?';
    }
}
export function loadError(online = true) {
    return online ? 'the doodles didn’t load :(' : 'you’re offline, so no doodles for now :(';
}

export function dateText(value) {
    const date = new Date(value);
    if (value == null || Number.isNaN(+date)) return '';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).toLowerCase();
}
