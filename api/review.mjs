import { endSession, requireSession, rightPassword, spend, startSession } from './_lib/auth.mjs';
import { readCursor, writeCursor } from './_lib/cursor.mjs';
import { createdAt, publicDoodle, publicSong } from './_lib/entries.mjs';
import { Problem, endpoint, json, readBody } from './_lib/http.mjs';
import { currentScope, openStore } from './_lib/store.mjs';

// Vercel refuses responses over 4.5MB, and a few hundred very detailed doodles
// are bigger than that, so lists also stop at a size.
const PENDING = { rows: 200, bytes: 2_500_000 };
const LIVE = { rows: 100, bytes: 1_000_000 };
const KINDS = {
    doodles: { kind: 'doodle', show: publicDoodle },
    songs: { kind: 'song', show: row => ({ ...publicSong(row), note: row.data.note, createdAt: createdAt(row) }) }
};

// `rows` holds one more than fits, which tells us whether anything is left.
function fitting(rows, max, show, status) {
    const items = [];
    let size = 0;
    for (const row of rows.slice(0, max.rows)) {
        const item = { ...show(row), status };
        size += JSON.stringify(item).length;
        if (items.length && size > max.bytes) break;
        items.push(item);
    }
    return { items, last: items.length < rows.length ? rows[items.length - 1] : null };
}

async function livePage(store, scope, { kind, show }, before) {
    const rows = await store.approved(scope, kind, LIVE.rows + 1, before);
    const { items, last } = fitting(rows, LIVE, show, 'approved');
    return { items, next: last && writeCursor(last) };
}

export const GET = endpoint(async request => {
    requireSession(request);
    const query = new URL(request.url).searchParams;
    const scope = currentScope();

    // Older entries that are already on the site, one page at a time.
    if (query.has('kind')) {
        const name = query.get('kind');
        if (!Object.hasOwn(KINDS, name)) throw new Problem(400, 'invalid');
        const before = readCursor(query.get('before') ?? '');
        return json(await livePage(await openStore(), scope, KINDS[name], before));
    }

    const store = await openStore();
    const answer = { more: {}, next: {} };
    await Promise.all(Object.entries(KINDS).map(async ([name, type]) => {
        const [rows, live] = await Promise.all([
            store.pending(scope, type.kind, PENDING.rows + 1),
            livePage(store, scope, type)
        ]);
        const waiting = fitting(rows, PENDING, type.show, 'pending');
        answer[name] = [...waiting.items, ...live.items];
        answer.more[name] = Boolean(waiting.last);
        answer.next[name] = live.next;
    }));
    return json(answer);
});

async function login(request, attempt) {
    if (typeof attempt !== 'string' || !attempt) throw new Problem(400, 'invalid');
    const store = await openStore();
    await spend(store, currentScope(), request, 'login', 10);
    if (!rightPassword(attempt)) throw new Problem(401, 'wrong_password');
    return json({ ok: true }, { headers: { 'Set-Cookie': startSession(request) } });
}

export const POST = endpoint(async request => {
    const { action, password, id } = await readBody(request);
    if (action === 'login') return login(request, password);
    if (action === 'logout') return json({ ok: true }, { headers: { 'Set-Cookie': endSession(request) } });
    if (!['approve', 'hide', 'delete'].includes(action)) throw new Problem(400, 'invalid');

    requireSession(request);
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new Problem(400, 'invalid');
    const store = await openStore();
    const scope = currentScope();
    const found = action === 'delete'
        ? await store.remove(scope, id)
        : await store.setStatus(scope, id, action === 'approve' ? 'approved' : 'pending');
    if (!found) throw new Problem(404, 'missing');
    return json({ ok: true });
});
