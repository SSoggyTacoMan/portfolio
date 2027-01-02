// The doodle format, shared by the drawing pad, the wall and the server.
// A doodle is a list of strokes: { c: ink index, p: [x0, y0, x1, y1, ...] }
// in whole units on a 400 by 300 sheet.
export const WIDTH = 400;
export const HEIGHT = 300;
export const INKS = [
    ['black', '#1d1d22'],
    ['blue', '#2f7de1'],
    ['red', '#e5484d'],
    ['green', '#1f9d61'],
    ['orange', '#f08c1a']
];
export const PAPERS = ['#fbf6e9', '#dcecff', '#ffe1e6', '#fff0b8', '#dff5e3'];
export const MAX_STROKES = 200;
export const MAX_NUMBERS = 8000;
export const MAX_NAME = 24;

const inside = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

// Returns a clean copy with only the known fields, or null if anything is off.
export function cleanStrokes(input) {
    if (!Array.isArray(input) || !input.length || input.length > MAX_STROKES) return null;
    let numbers = 0;
    const strokes = [];
    for (const stroke of input) {
        const points = stroke?.p;
        if (!inside(stroke?.c, INKS.length - 1) || !Array.isArray(points)) return null;
        if (points.length < 2 || points.length % 2) return null;
        numbers += points.length;
        if (numbers > MAX_NUMBERS) return null;
        if (!points.every((value, i) => inside(value, i % 2 ? HEIGHT : WIDTH))) return null;
        strokes.push({ c: stroke.c, p: [...points] });
    }
    return strokes;
}

// Collapses whitespace, drops control and invisible formatting characters
// (they can flip or hide text) and limits the length without splitting emoji.
export function cleanText(input, max) {
    if (typeof input !== 'string') return '';
    const text = input.replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Bidi_Control}\u200b\u2060\ufeff]/gu, '').trim();
    return [...text].slice(0, max).join('').trim();
}

// A smooth SVG path through the points, curving between their midpoints.
export function strokePath(points) {
    const [x, y] = points;
    // A tap has no length, so draw a tiny line and let the round cap make the dot.
    if (points.length < 4) return `M${x} ${y}l.01 0`;
    let path = `M${x} ${y}`;
    for (let i = 2; i < points.length - 2; i += 2) {
        path += `Q${points[i]} ${points[i + 1]} ${(points[i] + points[i + 2]) / 2} ${(points[i + 1] + points[i + 3]) / 2}`;
    }
    return path + `L${points.at(-2)} ${points.at(-1)}`;
}

// The same id always gets the same paper and lean.
export function noteStyle(id) {
    let hash = 7;
    for (const char of String(id)) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    return { paper: PAPERS[hash % PAPERS.length], tilt: (hash >>> 8) % 71 / 10 - 3.5 };
}
