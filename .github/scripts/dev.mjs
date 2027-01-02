// Runs the whole site locally, guestbook included: node .github/scripts/dev.mjs [port]
// Entries live in memory and are gone after a restart. Nothing here is deployed.
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { lookupSong } from '../../api/_lib/apple.mjs';
import { newEntry } from '../../api/_lib/entries.mjs';
import { currentScope, memoryStore, useStore } from '../../api/_lib/store.mjs';
import { cleanStrokes } from '../../js/doodle.js';

const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
// share.mjs reads the pages relative to the repo root.
process.chdir(root);

const [BLACK, BLUE, RED, GREEN, ORANGE] = [0, 1, 2, 3, 4];

// --- Seed doodles ---

// A smooth line through a few hand-placed points (Catmull-Rom).
function line(ink, ...points) {
    const at = i => points[Math.max(0, Math.min(points.length - 1, i))];
    const p = [];
    for (let i = 0; i < points.length - 1; i++) {
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        for (let step = 0; step < 8; step++) {
            const t = step / 8;
            for (const axis of [0, 1]) {
                p.push(Math.round(0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t +
                    (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t ** 2 +
                    (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3)));
            }
        }
    }
    p.push(...points.at(-1));
    return { c: ink, p };
}

// Straight edges with real corners: each side is its own short line.
const edges = (ink, ...points) => ({
    c: ink,
    p: points.slice(1).flatMap((end, i) => {
        const start = points[i];
        return [0, 0.03, 0.5, 0.97, 1].flatMap(t => [
            Math.round(start[0] + (end[0] - start[0]) * t), Math.round(start[1] + (end[1] - start[1]) * t)
        ]);
    })
});

// A wobbly circle that overshoots its start a little, like one drawn by hand.
function ring(ink, x, y, rx, ry = rx, from = -100, to = 275) {
    const p = [];
    const steps = Math.max(10, Math.round(Math.abs(to - from) * Math.max(rx, ry) / 400));
    for (let i = 0; i <= steps; i++) {
        const angle = (from + (to - from) * i / steps) * Math.PI / 180;
        const wobble = 1 + 0.018 * Math.sin(angle * 3 + x);
        p.push(Math.round(x + Math.cos(angle) * rx * wobble), Math.round(y + Math.sin(angle) * ry * wobble));
    }
    return { c: ink, p };
}

// Scribbles an oval full. Each turn is two points, or the smoothing would cut it short.
function fill(ink, x, y, rx, ry = rx) {
    const p = [];
    for (let dx = -rx, side = 1; dx <= rx; dx += 3, side = -side) {
        const turn = Math.round(y + side * ry * Math.sqrt(1 - (dx / rx) ** 2));
        p.push(Math.round(x + dx), turn, Math.round(x + dx + 1), turn);
    }
    return { c: ink, p };
}

const dot = (ink, x, y) => ({ c: ink, p: [x, y] });

const taco = [
    line(GREEN, [84, 172], [78, 142], [98, 138], [102, 108], [126, 110], [138, 80], [162, 90], [184, 62], [206, 82],
        [232, 66], [248, 92], [274, 88], [282, 114], [306, 116], [306, 142], [326, 148], [318, 172]),
    ring(RED, 148, 92, 15, 13, 150, 375),
    ring(RED, 252, 92, 16, 13, 165, 390),
    line(ORANGE, [68, 216], [74, 170], [104, 128], [150, 102], [200, 94], [250, 102], [296, 128], [326, 170], [332, 216]),
    line(ORANGE, [68, 216], [110, 226], [200, 230], [290, 226], [332, 216]),
    fill(BLACK, 162, 158, 27, 19),
    fill(BLACK, 236, 158, 27, 19),
    line(BLACK, [132, 148], [162, 139], [199, 144], [236, 139], [268, 148]),
    line(BLACK, [176, 196], [190, 206], [208, 206], [224, 194]),
    dot(ORANGE, 104, 186), dot(ORANGE, 118, 204), dot(ORANGE, 296, 188), dot(ORANGE, 280, 206), dot(ORANGE, 200, 116)
];

const smiley = [
    ring(ORANGE, 200, 150, 104, 102),
    fill(BLACK, 166, 122, 8, 14),
    fill(BLACK, 234, 120, 8, 14),
    line(BLACK, [138, 168], [156, 200], [198, 216], [242, 200], [262, 166]),
    line(BLACK, [128, 170], [138, 167], [146, 160]),
    line(BLACK, [254, 159], [262, 166], [272, 168]),
    line(RED, [180, 212], [184, 234], [202, 242], [218, 232], [220, 210])
];

const cat = [
    line(BLACK, [134, 110], [128, 76], [124, 44], [150, 62], [172, 82], [200, 78], [228, 82], [250, 62], [276, 44],
        [272, 76], [266, 110], [280, 152], [264, 200], [200, 224], [136, 200], [120, 152], [134, 110]),
    line(RED, [136, 68], [140, 84], [152, 78]),
    line(RED, [264, 68], [260, 84], [248, 78]),
    ring(GREEN, 166, 138, 15, 18),
    ring(GREEN, 234, 138, 15, 18),
    line(BLACK, [166, 128], [167, 138], [166, 148]),
    line(BLACK, [234, 128], [233, 138], [234, 148]),
    fill(RED, 200, 167, 8, 5),
    line(BLACK, [172, 182], [182, 192], [194, 188], [200, 174], [206, 188], [218, 192], [228, 182]),
    line(BLACK, [142, 168], [110, 160], [78, 158]),
    line(BLACK, [142, 178], [110, 180], [80, 188]),
    line(BLACK, [258, 168], [290, 160], [322, 158]),
    line(BLACK, [258, 178], [290, 180], [320, 188])
];

const rocket = [
    line(BLACK, [168, 206], [158, 164], [162, 112], [178, 68], [204, 32], [230, 68], [246, 112], [250, 164], [240, 206]),
    line(BLACK, [168, 206], [204, 211], [240, 206]),
    line(RED, [176, 76], [204, 83], [232, 76]),
    ring(BLUE, 204, 126, 20),
    line(BLUE, [193, 128], [197, 117], [206, 114]),
    line(RED, [160, 158], [132, 180], [120, 218], [146, 212], [168, 204]),
    line(RED, [248, 158], [276, 180], [288, 218], [262, 212], [240, 204]),
    line(ORANGE, [180, 216], [172, 242], [186, 236], [190, 264], [203, 246], [214, 276], [220, 240], [236, 248], [228, 216]),
    line(ORANGE, [196, 220], [200, 236], [210, 220]),
    dot(BLUE, 84, 70), dot(ORANGE, 110, 118), dot(BLUE, 322, 92), dot(ORANGE, 296, 46), dot(BLUE, 340, 178), dot(BLUE, 66, 190),
    line(ORANGE, [58, 120], [66, 120], [74, 120]), line(ORANGE, [66, 112], [66, 120], [66, 128]),
    line(ORANGE, [318, 138], [326, 138], [334, 138]), line(ORANGE, [326, 130], [326, 138], [326, 146])
];

const heart = [
    line(RED, [200, 104], [186, 70], [150, 54], [112, 70], [102, 112], [120, 158], [160, 204], [202, 244]),
    line(RED, [200, 104], [216, 68], [254, 54], [290, 72], [298, 114], [280, 158], [242, 204], [200, 245]),
    line(RED, [128, 116], [130, 96], [146, 82]),
    line(BLACK, [172, 134], [180, 126], [188, 134]),
    line(BLACK, [214, 134], [222, 126], [230, 134]),
    line(BLACK, [188, 152], [200, 161], [214, 152])
];

const sun = [
    ring(ORANGE, 200, 150, 54),
    ...Array.from({ length: 12 }, (_, i) => {
        const angle = i * Math.PI / 6 + 0.1;
        const reach = i % 2 ? 96 : 112;
        const point = (radius, bend = 0) =>
            [Math.round(200 + Math.cos(angle + bend) * radius), Math.round(150 + Math.sin(angle + bend) * radius)];
        return line(ORANGE, point(70), point((70 + reach) / 2, 0.06), point(reach));
    }),
    line(BLACK, [172, 144], [180, 135], [188, 144]),
    line(BLACK, [212, 144], [220, 135], [228, 144]),
    line(BLACK, [180, 164], [200, 177], [220, 163]),
    line(RED, [164, 160], [170, 157]),
    line(RED, [230, 157], [236, 160])
];

const robot = [
    edges(BLUE, [140, 68], [262, 66], [264, 156], [138, 158], [140, 68]),
    line(BLACK, [200, 66], [204, 50], [198, 36]),
    fill(RED, 198, 28, 9),
    ring(BLACK, 172, 104, 15),
    ring(BLACK, 230, 104, 15),
    fill(GREEN, 174, 106, 5),
    fill(GREEN, 232, 106, 5),
    edges(BLACK, [168, 136], [234, 135]),
    ...[180, 194, 208, 222].map(x => edges(BLACK, [x, 130], [x, 142])),
    edges(BLUE, [184, 158], [184, 172]), edges(BLUE, [218, 158], [218, 172]),
    edges(BLUE, [152, 172], [250, 172], [246, 246], [156, 247], [152, 172]),
    line(RED, [202, 226], [184, 206], [190, 194], [201, 201], [212, 194], [219, 206], [202, 226]),
    line(BLUE, [152, 186], [122, 196], [104, 172], [96, 142]),
    line(BLUE, [84, 130], [88, 144], [102, 142], [108, 128]),
    line(BLUE, [250, 188], [280, 204], [290, 232]),
    line(BLUE, [280, 246], [284, 232], [298, 232], [304, 244]),
    edges(BLACK, [178, 247], [178, 270], [162, 271]), edges(BLACK, [224, 247], [224, 270], [240, 271])
];

const fish = [
    line(BLUE, [286, 150], [244, 108], [184, 98], [128, 122], [96, 154], [130, 188], [186, 208], [244, 194], [286, 150],
        [324, 112], [318, 150], [326, 190], [286, 150]),
    fill(BLACK, 136, 142, 6),
    line(ORANGE, [170, 118], [182, 148], [172, 184]),
    line(ORANGE, [204, 112], [216, 150], [206, 192]),
    line(BLACK, [104, 164], [116, 168], [126, 164]),
    ring(BLUE, 78, 112, 7), ring(BLUE, 62, 82, 10), ring(BLUE, 84, 52, 6)
];

const flower = [
    line(GREEN, [202, 148], [206, 196], [198, 240], [202, 276]),
    line(GREEN, [202, 232], [226, 204], [256, 204], [238, 228], [202, 234]),
    line(GREEN, [200, 252], [176, 228], [148, 230], [166, 250], [200, 254]),
    ...Array.from({ length: 6 }, (_, i) => {
        const angle = i * Math.PI / 3 - Math.PI / 2;
        return ring(RED, Math.round(200 + Math.cos(angle) * 44), Math.round(108 + Math.sin(angle) * 44), 23);
    }),
    fill(ORANGE, 200, 108, 17)
];

const doodles = [
    [taco, 'maaren', true], [smiley, '', true], [cat, 'mila', true], [rocket, 'jonas', true], [heart, 'lotte', true],
    [sun, '', true], [robot, 'beep boop', true], [fish, 'finn', false], [flower, '', false]
];
const songs = [
    [697195633, 'jonas', 'on repeat since 2001', true], [264720124, '', '', true], [1440838060, 'mila', 'wait for the drop', true],
    [1631390129, 'lotte', '', true], [850571371, 'finn', 'you know this one but still', false], [1632448108, '', 'sad but good', false]
];

async function seed(store) {
    const scope = currentScope();
    let minutes = 0;
    const add = (kind, name, data, approved) => store.insert(scope, {
        ...newEntry(kind, name, data),
        status: approved ? 'approved' : 'pending',
        at: new Date(Date.now() - 60000 * (minutes += 47)).toISOString().replace('Z', '000Z')
    });
    for (const [drawing, name, approved] of doodles) {
        const strokes = cleanStrokes(drawing);
        if (!strokes) throw new Error('A seed doodle does not fit the format');
        await add('doodle', name, { strokes }, approved);
    }
    // Without internet there are just fewer songs.
    const found = await Promise.allSettled(songs.map(([id]) => lookupSong(id)));
    for (const [i, [, name, note, approved]] of songs.entries()) {
        if (found[i].status === 'fulfilled') await add('song', name, { ...found[i].value, note }, approved);
    }
}

// --- Server ---

const types = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
    '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg'
};
const handlers = new Set(['guestbook', 'songs', 'review', 'share']);

async function api(name, request, response) {
    const handler = (await import(`../../api/${name}.mjs`))[request.method];
    if (!handler) return response.writeHead(405).end();
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
        for (const item of [value].flat()) headers.append(key, item);
    }
    // Vercel sets this itself. Here it may also be sent along, to try the limits as someone else.
    if (!headers.has('x-real-ip')) headers.set('x-real-ip', request.socket.remoteAddress);
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const result = await handler(new Request(new URL(request.url, 'http://' + request.headers.host), {
        method: request.method, headers, ...(hasBody && { body: Readable.toWeb(request), duplex: 'half' })
    }));
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
}

// Returns a real file inside the repo, or nothing. Hidden files like .env.local stay hidden.
async function findFile(pathname) {
    let path;
    try {
        path = decodeURIComponent(pathname);
    } catch {
        return;
    }
    if (/[\\\0]/.test(path) || path.split('/').some(part => part.startsWith('.'))) return;
    try {
        const file = await realpath(join(root, path));
        if (file !== root && !file.startsWith(root + sep)) return;
        const info = await stat(file);
        if (info.isFile()) return path.endsWith('/') ? undefined : { file, size: info.size };
        if (!info.isDirectory()) return;
        const index = join(file, 'index.html');
        return { file: index, size: (await stat(index)).size, directory: true };
    } catch {
        // Nothing there.
    }
}

async function serve(request, response) {
    const url = new URL('http://localhost' + request.url);
    const name = url.pathname.match(/^\/api\/(\w+)$/)?.[1];
    if (handlers.has(name)) return api(name, request, response);
    if (!['GET', 'HEAD'].includes(request.method)) return response.writeHead(405).end();

    let found = await findFile(url.pathname);
    if (found?.directory && !url.pathname.endsWith('/')) {
        // Collapsing slashes stops //somewhere from turning into another site.
        return response.writeHead(308, { Location: url.pathname.replace(/^\/+/, '/') + '/' + url.search }).end();
    }
    const status = found ? 200 : 404;
    found ??= await findFile('/404.html');
    response.writeHead(status, {
        'Content-Type': types[extname(found.file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': found.size,
        'Cache-Control': 'no-cache'
    });
    if (request.method === 'HEAD') return response.end();
    await pipeline(createReadStream(found.file), response);
}

process.env.GUESTBOOK_PASSWORD ||= 'dev';
if (!process.env.GUESTBOOK_DATABASE_URL) {
    const store = memoryStore();
    useStore(store);
    await seed(store);
}

const port = Number(process.argv[2] ?? process.env.PORT ?? 8123);
createServer((request, response) => {
    serve(request, response).catch(error => {
        // Visitors closing a tab mid-download is normal.
        if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error);
        if (response.headersSent) response.destroy();
        else response.writeHead(500).end();
    });
}).listen(port, '127.0.0.1', () => {
    console.log(`http://localhost:${port}`);
    console.log(process.env.GUESTBOOK_DATABASE_URL ? 'Using the real database from GUESTBOOK_DATABASE_URL.'
        : 'Guestbook entries are in memory. Review them at /guestbook/review/ (password: dev unless you set one).');
});
