// Marks where the next page of entries starts.
import { Problem } from './http.mjs';

// The time alone is not enough: two doodles can share it, so the id breaks the tie.
export const writeCursor = ({ at, id }) => Buffer.from(`${at} ${id}`).toString('base64url');

export function readCursor(value) {
    const text = value.length <= 200 ? Buffer.from(value, 'base64url').toString() : '';
    const [, at, id] = text.match(/^(20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z) ([\w-]{1,64})$/) ?? [];
    const date = new Date(at);
    // Dates like February 31 look right but would make Postgres fail.
    if (!at || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== at.slice(0, 19)) {
        throw new Problem(400, 'invalid');
    }
    return { at, id };
}
