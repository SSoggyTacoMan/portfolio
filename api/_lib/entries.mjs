// What an entry looks like to visitors and to the review page.
import { randomUUID } from 'node:crypto';
import { MAX_NAME, cleanText } from '../../js/doodle.js';
import { json } from './http.mjs';

// Half an emoji is valid in a JS string but not in Postgres.
export const tidy = (input, max) => typeof input === 'string' ? cleanText(input.toWellFormed(), max) : '';

export const newEntry = (kind, name, data) => ({ id: randomUUID(), kind, name: tidy(name, MAX_NAME), data });

// A bot that fills in the hidden field gets a normal looking answer.
export const pretend = () => json({ id: randomUUID() }, { status: 201 });

export const createdAt = ({ at }) => at.slice(0, 23) + 'Z';

// Fields are picked one by one, so new private data stays private by default.
export const publicDoodle = row =>
    ({ id: row.id, name: row.name, strokes: row.data.strokes, createdAt: createdAt(row) });

export const publicSong = ({ id, name, data }) => ({
    id,
    trackId: data.trackId,
    title: data.title,
    artist: data.artist,
    artwork: data.artwork,
    previewUrl: data.previewUrl,
    url: data.url,
    name
});
