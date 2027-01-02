// Everything that touches storage. Both stores have the same methods: Postgres
// for the real site, memory for tests and local development.
import { Problem } from './http.mjs';

// Previews share the database but must never show up in the real guestbook.
export const currentScope = () => process.env.VERCEL_ENV === 'production' ? 'production' : 'preview';

// Postgres keeps microseconds and JS dates do not. A rounded cursor would skip
// or repeat entries, so timestamps stay text all the way through.
const AT = `to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`;

// `query(text, params)` resolves to an array of row objects.
export function postgresStore(query) {
    return {
        // Adds one to a counter unless it is full. One statement, so it is atomic.
        async hit(scope, key, day, max) {
            const rows = await query(
                `insert into limits (scope, key, day, count, expires_at)
                values ($1, $2, $3::date, 1, now() + interval '1 day')
                on conflict (scope, key, day) do update set count = limits.count + 1
                where limits.count < $4::int
                returning count`,
                [scope, key, day, max]
            );
            return rows.length > 0;
        },
        async sweep(scope) {
            // Skipping locked rows keeps two sweeps from waiting on each other.
            await query(
                `delete from limits where scope = $1 and (key, day) in (
                    select key, day from limits where scope = $1 and expires_at < now()
                    limit 1000 for update skip locked
                )`,
                [scope]
            );
        },
        async insert(scope, { id, kind, name, data }) {
            await query(
                `insert into entries (id, scope, kind, name, data, status)
                values ($1, $2, $3, $4, $5::jsonb, 'pending')`,
                [id, scope, kind, name, JSON.stringify(data)]
            );
        },
        approved(scope, kind, limit, before = null) {
            return query(
                `select id, name, data, ${AT} from entries
                where scope = $1 and kind = $2 and status = 'approved'
                and ($3::timestamptz is null or (created_at, id) < ($3::timestamptz, $4::text))
                order by created_at desc, id desc limit $5::int`,
                [scope, kind, before?.at ?? null, before?.id ?? null, limit]
            );
        },
        // Songs by when they were liked, so a new like always shows up.
        liked(scope, limit) {
            return query(
                `select id, name, data, ${AT} from entries
                where scope = $1 and kind = 'song' and status = 'approved'
                order by coalesce(approved_at, created_at) desc, id desc limit $2::int`,
                [scope, limit]
            );
        },
        pending(scope, kind, limit) {
            return query(
                `select id, name, data, ${AT} from entries
                where scope = $1 and kind = $2 and status = 'pending'
                order by created_at desc, id desc limit $3::int`,
                [scope, kind, limit]
            );
        },
        async setStatus(scope, id, status) {
            const rows = await query(
                `update entries set status = $3, approved_at = case
                    when $3 <> 'approved' then null
                    when status = 'approved' then approved_at
                    else now() end
                where scope = $1 and id = $2 returning id`,
                [scope, id, status]
            );
            return rows.length > 0;
        },
        async remove(scope, id) {
            const rows = await query('delete from entries where scope = $1 and id = $2 returning id', [scope, id]);
            return rows.length > 0;
        }
    };
}

export function memoryStore() {
    const entries = [];
    const limits = new Map();
    // Fixed-width timestamps sort correctly as text.
    const compare = (a, b) => a < b ? -1 : Number(a > b);
    const newestFirst = (a, b) => compare(b.at, a.at) || compare(b.id, a.id);
    const find = (scope, id) => entries.findIndex(entry => entry.scope === scope && entry.id === id);

    return {
        async hit(scope, key, day, max) {
            const slot = [scope, key, day].join('|');
            const row = limits.get(slot) ?? { scope, count: 0, expires: Date.now() + 86400000 };
            if (row.count >= max) return false;
            row.count++;
            limits.set(slot, row);
            return true;
        },
        async sweep(scope) {
            for (const [slot, row] of limits) {
                if (row.scope === scope && row.expires < Date.now()) limits.delete(slot);
            }
        },
        // `status` and `at` are only for seeding. Postgres always starts at pending, now.
        async insert(scope, { id, kind, name, data, status = 'pending', at }) {
            at ??= new Date().toISOString().replace('Z', '000Z');
            entries.push(structuredClone({ scope, id, kind, name, data, status, at }));
        },
        async approved(scope, kind, limit, before) {
            return structuredClone(entries
                .filter(entry => entry.scope === scope && entry.kind === kind && entry.status === 'approved')
                .filter(entry => !before || newestFirst(before, entry) < 0)
                .sort(newestFirst).slice(0, limit));
        },
        async liked(scope, limit) {
            const when = entry => entry.approvedAt ?? entry.at;
            return structuredClone(entries
                .filter(entry => entry.scope === scope && entry.kind === 'song' && entry.status === 'approved')
                .sort((a, b) => compare(when(b), when(a)) || compare(b.id, a.id)).slice(0, limit));
        },
        async pending(scope, kind, limit) {
            return structuredClone(entries
                .filter(entry => entry.scope === scope && entry.kind === kind && entry.status === 'pending')
                .sort(newestFirst).slice(0, limit));
        },
        async setStatus(scope, id, status) {
            const entry = entries[find(scope, id)];
            if (entry) {
                if (status !== 'approved') entry.approvedAt = undefined;
                else if (entry.status !== 'approved') entry.approvedAt = new Date().toISOString().replace('Z', '000Z');
                entry.status = status;
            }
            return Boolean(entry);
        },
        async remove(scope, id) {
            const index = find(scope, id);
            if (index >= 0) entries.splice(index, 1);
            return index >= 0;
        },
        counters: () => limits.size
    };
}

let replacement;
let connected;
let lastSweep = 0;

// For tests and the local server. A deployment can never end up on memory,
// where entries would quietly disappear.
export function useStore(store) {
    if (process.env.VERCEL || process.env.VERCEL_ENV) throw new Error('The memory store is only for local use');
    replacement = store;
    lastSweep = 0;
}

async function connect(url) {
    // Loaded on the first real query, so a cold start without one stays cheap.
    const { neon } = await import('./vendor/neon/index.mjs');
    const sql = neon(url);
    return postgresStore((text, params) =>
        sql.query(text, params, { fetchOptions: { signal: AbortSignal.timeout(8000) } }));
}

export async function openStore() {
    let store = replacement;
    if (!store) {
        const url = process.env.GUESTBOOK_DATABASE_URL;
        if (!url) throw new Problem(503, 'unavailable');
        connected ??= connect(url);
        try {
            store = await connected;
        } catch (error) {
            connected = undefined;
            throw error;
        }
    }
    // Visitor hashes should not outlive their day by much, so any request can
    // clear old ones. Once an hour per running instance is plenty.
    if (Date.now() - lastSweep > 3600000) {
        lastSweep = Date.now();
        await store.sweep(currentScope()).catch(error => console.error('guestbook sweep:', error?.message));
    }
    return store;
}
