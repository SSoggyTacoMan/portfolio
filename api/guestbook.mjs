import { cleanStrokes } from '../js/doodle.js';
import { spend, spendShared } from './_lib/auth.mjs';
import { readCursor, writeCursor } from './_lib/cursor.mjs';
import { newEntry, pretend, publicDoodle } from './_lib/entries.mjs';
import { Problem, endpoint, json, readBody } from './_lib/http.mjs';
import { currentScope, openStore } from './_lib/store.mjs';

export const GET = endpoint(async request => {
    const query = new URL(request.url).searchParams;
    const size = query.get('limit') ?? '12';
    const limit = /^\d{1,2}$/.test(size) ? Number(size) : 0;
    if (limit < 1 || limit > 48) throw new Problem(400, 'invalid');
    const before = query.has('before') ? readCursor(query.get('before')) : undefined;

    const store = await openStore();
    // One extra row tells us whether there is another page.
    const rows = await store.approved(currentScope(), 'doodle', limit + 1, before);
    const page = rows.slice(0, limit);
    return json({
        doodles: page.map(publicDoodle),
        next: rows.length > limit ? writeCursor(page.at(-1)) : null
    }, { shared: true });
});

export const POST = endpoint(async request => {
    const body = await readBody(request);
    if (body.website) return pretend();
    const strokes = cleanStrokes(body.strokes);
    if (!strokes) throw new Problem(400, 'invalid');

    const store = await openStore();
    const scope = currentScope();
    await spend(store, scope, request, 'doodle', 3);
    await spendShared(store, scope);
    const entry = newEntry('doodle', body.name, { strokes });
    await store.insert(scope, entry);
    return json({ id: entry.id }, { status: 201 });
});
