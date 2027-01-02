// Creates the guestbook tables. Safe to run again: it never changes existing data.
// Usage: GUESTBOOK_DATABASE_URL=... node .github/scripts/guestbook-schema.mjs
import { pathToFileURL } from 'node:url';
import { neon } from '../../api/_lib/vendor/neon/index.mjs';

export const schema = [
    `create table if not exists entries (
        id text primary key,
        scope text not null check (scope in ('production', 'preview')),
        kind text not null check (kind in ('doodle', 'song')),
        name text not null default '',
        data jsonb not null,
        status text not null default 'pending' check (status in ('pending', 'approved')),
        created_at timestamptz not null default now(),
        approved_at timestamptz
    )`,
    'alter table entries add column if not exists approved_at timestamptz',
    `create index if not exists entries_newest
        on entries (scope, kind, status, created_at desc, id desc)`,
    `create table if not exists limits (
        scope text not null,
        key text not null,
        day date not null,
        count integer not null,
        expires_at timestamptz not null,
        primary key (scope, key, day)
    )`,
    'create index if not exists limits_expired on limits (scope, expires_at)'
];

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const url = process.env.GUESTBOOK_DATABASE_URL;
    if (!url) {
        console.error('Set GUESTBOOK_DATABASE_URL first.');
        process.exit(1);
    }
    const sql = neon(url);
    for (const statement of schema) await sql.query(statement);
    console.log('Guestbook tables are ready.');
}
