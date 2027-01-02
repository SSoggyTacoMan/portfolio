import { lookupSong } from './_lib/apple.mjs';
import { spend, spendShared } from './_lib/auth.mjs';
import { newEntry, pretend, publicSong, tidy } from './_lib/entries.mjs';
import { Problem, endpoint, json, readBody } from './_lib/http.mjs';
import { currentScope, openStore } from './_lib/store.mjs';

export const GET = endpoint(async () => {
    const store = await openStore();
    const rows = await store.liked(currentScope(), 12);
    return json({ songs: rows.map(publicSong) }, { shared: true });
});

export const POST = endpoint(async request => {
    const body = await readBody(request);
    if (body.website) return pretend();
    const { trackId } = body;
    if (!Number.isSafeInteger(trackId) || trackId < 1) throw new Problem(400, 'invalid');

    const store = await openStore();
    const scope = currentScope();
    // Only real songs use up the five, but made-up ids should not hammer Apple either.
    await spend(store, scope, request, 'lookup', 30);
    const song = await lookupSong(trackId);
    await spend(store, scope, request, 'song', 5);
    await spendShared(store, scope);
    const entry = newEntry('song', body.name, { ...song, note: tidy(body.note, 140) });
    await store.insert(scope, entry);
    return json({ id: entry.id }, { status: 201 });
});
