import assert from 'node:assert/strict';
import test from 'node:test';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const DAY = 86400;
const globalNames = [
    'addEventListener', 'document', 'fetch', 'IntersectionObserver', 'matchMedia',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'
];
const originalGlobals = new Map(globalNames.map(name => [name, globalThis[name]]));
const originalNow = Date.now;

function media(matches) {
    return {
        matches,
        events: new Map(),
        addEventListener(type, listener) { this.events.set(type, listener); }
    };
}

const motion = media(true);
const phone = media(false);
globalThis.matchMedia = query => query === '(prefers-reduced-motion: reduce)' ? motion : phone;

test.after(() => {
    for (const [name, value] of originalGlobals) {
        if (value === undefined) delete globalThis[name];
        else globalThis[name] = value;
    }
    Date.now = originalNow;
});

class Style {
    constructor() { this.values = new Map(); }
    setProperty(name, value) { this.values.set(name, String(value)); }
    getPropertyValue(name) { return this.values.get(name) ?? ''; }
}

class Element {
    constructor(tag = 'div', fragment = false) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.parentNode = null;
        this.attributes = new Map();
        this.dataset = new Proxy({}, {
            set(target, key, value) {
                target[key] = String(value);
                return true;
            }
        });
        this.style = new Style();
        this.events = new Map();
        this.animations = [];
        this.classes = new Set();
        this.hidden = false;
        this.isFragment = fragment;
        this.ownText = '';
        this.classList = {
            add: (...names) => names.forEach(name => this.classes.add(name)),
            remove: (...names) => names.forEach(name => this.classes.delete(name)),
            contains: name => this.classes.has(name),
            toggle: (name, force) => {
                const enabled = force === undefined ? !this.classes.has(name) : force;
                if (enabled) this.classes.add(name);
                else this.classes.delete(name);
                return enabled;
            }
        };
    }
    set className(value) {
        this.classes = new Set(String(value).split(/\s+/).filter(Boolean));
    }
    get className() { return [...this.classes].join(' '); }
    get isConnected() {
        let node = this;
        while (node) {
            if (node.connected) return true;
            node = node.parentElement;
        }
        return false;
    }
    get textContent() {
        return this.ownText + this.children.map(child =>
            child instanceof Element ? child.textContent : String(child)).join('');
    }
    set textContent(value) {
        for (const child of this.children) {
            if (child instanceof Element) {
                child.parentElement = null;
                child.parentNode = null;
            }
        }
        this.children = [];
        this.ownText = String(value);
    }
    append(...nodes) {
        for (const node of nodes) {
            if (node instanceof Element && node.isFragment) {
                const children = [...node.children];
                node.children = [];
                this.append(...children);
                continue;
            }
            if (node instanceof Element) {
                node.remove();
                node.parentElement = this;
                node.parentNode = this;
            }
            this.children.push(node);
        }
    }
    prepend(node) {
        if (node instanceof Element) {
            node.remove();
            node.parentElement = this;
            node.parentNode = this;
        }
        this.children.unshift(node);
    }
    remove() {
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(child => child !== this);
        this.parentElement = null;
        this.parentNode = null;
    }
    replaceChildren(...nodes) {
        for (const child of this.children) {
            if (child instanceof Element) {
                child.parentElement = null;
                child.parentNode = null;
            }
        }
        this.children = [];
        this.ownText = '';
        this.append(...nodes);
    }
    replaceWith(node) {
        if (!this.parentElement) return;
        const parent = this.parentElement;
        const siblings = parent.children;
        const index = siblings.indexOf(this);
        this.remove();
        if (node instanceof Element) {
            node.parentElement = parent;
            node.parentNode = parent;
        }
        siblings.splice(index, 0, node);
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    matches(selector) {
        if (selector === '*') return true;
        if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
        if (selector === '[data-hackatime]') return this.dataset.hackatime !== undefined;
        return this.tagName === selector.toUpperCase();
    }
    querySelectorAll(selector) {
        if (selector.startsWith(':scope > ')) {
            const childSelector = selector.slice(':scope > '.length);
            return this.children.filter(child => child instanceof Element && child.matches(childSelector));
        }
        const found = [];
        const visit = node => {
            for (const child of node.children) {
                if (!(child instanceof Element)) continue;
                if (child.matches(selector)) found.push(child);
                visit(child);
            }
        };
        visit(this);
        return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    contains(node) {
        return node === this || this.children.some(child =>
            child instanceof Element && child.contains(node));
    }
    addEventListener(type, listener) {
        const listeners = this.events.get(type) ?? [];
        listeners.push(listener);
        this.events.set(type, listeners);
    }
    async emit(type, event = {}) {
        await Promise.all((this.events.get(type) ?? []).map(listener => listener(event)));
    }
    animate(frames, options) {
        const animation = {
            frames, options, cancelled: false,
            cancel() { this.cancelled = true; }
        };
        this.animations.push(animation);
        return animation;
    }
}

function createDocument() {
    const documentElement = new Element('html');
    documentElement.connected = true;
    const head = new Element('head');
    const body = new Element('body');
    documentElement.append(head, body);
    const events = new Map();
    return {
        documentElement, head, body, hidden: false, events,
        createElement: tag => new Element(tag),
        createElementNS: (namespace, tag) => new Element(tag),
        createDocumentFragment: () => new Element('#fragment', true),
        getElementById(id) {
            if (documentElement.id === id) return documentElement;
            return documentElement.querySelectorAll('*').find(node => node.id === id) ?? null;
        },
        querySelectorAll(selector) {
            if (selector === '[data-hackatime]') {
                const found = [];
                const visit = node => {
                    for (const child of node.children) {
                        if (!(child instanceof Element)) continue;
                        if (child.matches(selector)) found.push(child);
                        visit(child);
                    }
                };
                visit(documentElement);
                return found;
            }
            return documentElement.querySelectorAll(selector);
        },
        addEventListener(type, listener) {
            const listeners = events.get(type) ?? [];
            listeners.push(listener);
            events.set(type, listeners);
        },
        async emit(type, event = {}) {
            await Promise.all((events.get(type) ?? []).map(listener => listener(event)));
        }
    };
}

const flush = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const reply = (value, ok = true) => ({ ok, json: async () => value });
let moduleNumber = 0;

async function boot({
    cards = [], stats = { data: { total_seconds: 0, languages: [] } },
    contributions = [], total = 0, projects = [], spans = [], timeline = [],
    now = NOW, fetchHandler = null, headings = false
} = {}) {
    motion.matches = true;
    phone.matches = false;
    let currentTime = now;
    let nextTimer = 1;
    const timeouts = new Map();
    const intervals = new Map();
    const document = createDocument();
    const env = {
        document, now: currentTime, calls: [], observers: [], cards: [],
        data: {
            stats,
            commits: { total: { lastYear: total }, contributions },
            projects: { projects }, spans: { spans }, timeline: { spans: timeline }
        },
        fetchHandler
    };

    const header = document.createElement('header');
    document.body.append(header);
    env.header = header;
    const status = document.createElement('span');
    status.id = 'coding-live';
    status.hidden = true;
    const codingText = document.createElement('span');
    codingText.className = 'coding-text';
    codingText.textContent = 'coding right now';
    status.append(codingText);
    header.append(status);
    env.status = status;
    env.codingText = codingText;

    for (const id of ['building', 'hours', 'bars', 'commits', 'commits-total', 'commits-day', 'heat']) {
        const node = document.createElement(id === 'hours' ? 'a' : id === 'bars' ? 'ul' : 'div');
        node.id = id;
        if (['building', 'hours', 'bars', 'commits'].includes(id)) node.hidden = true;
        document.body.append(node);
        env[id] = node;
    }

    // Without its heading, each section loads straight away.
    if (headings) {
        const heading = document.createElement('h2');
        heading.id = 'coding-stats';
        document.body.append(heading);
    }

    env.addCard = ({ aliases, name, href }) => {
        const card = document.createElement('li');
        card.dataset.hackatime = aliases;
        const link = document.createElement('a');
        link.textContent = name;
        link.href = href;
        card.append(link);
        document.body.append(card);
        env.cards.push(card);
        return card;
    };
    cards.forEach(env.addCard);

    const defaultFetch = async (url, options) => {
        const parsed = new URL(url);
        if (parsed.hostname === 'hackatime.hackclub.com') {
            if (parsed.pathname.endsWith('/stats')) return reply(env.data.stats);
            if (parsed.pathname.endsWith('/projects/details')) return reply(env.data.projects);
            if (parsed.pathname.endsWith('/heartbeats/spans')) {
                return reply(parsed.searchParams.has('filter_by_project') ? env.data.timeline : env.data.spans);
            }
        }
        if (parsed.hostname === 'github-contributions-api.jogruber.de') return reply(env.data.commits);
        throw new Error(`Unexpected fetch: ${url}`);
    };
    env.defaultFetch = defaultFetch;
    globalThis.fetch = async (url, options = {}) => {
        const call = { url: String(url), options };
        env.calls.push(call);
        return env.fetchHandler ? env.fetchHandler(call.url, options, defaultFetch) : defaultFetch(call.url, options);
    };

    globalThis.setTimeout = (fn, delay = 0, ...args) => {
        const id = nextTimer++;
        timeouts.set(id, { id, fn, args, at: currentTime + Number(delay) });
        return id;
    };
    globalThis.clearTimeout = id => timeouts.delete(id);
    globalThis.setInterval = (fn, delay = 0, ...args) => {
        const id = nextTimer++;
        intervals.set(id, { id, fn, args, delay: Number(delay) });
        return id;
    };
    globalThis.clearInterval = id => intervals.delete(id);
    Date.now = () => currentTime;

    env.pendingDelays = () => [...timeouts.values()].map(timer => timer.at - currentTime);
    env.advance = async milliseconds => {
        const target = currentTime + milliseconds;
        while (true) {
            const next = [...timeouts.values()]
                .filter(timer => timer.at <= target)
                .sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            currentTime = next.at;
            timeouts.delete(next.id);
            await next.fn(...next.args);
            await flush();
        }
        currentTime = target;
        env.now = currentTime;
        await flush();
    };
    env.runIntervals = async () => {
        for (const timer of [...intervals.values()]) await timer.fn(...timer.args);
        await flush();
    };

    globalThis.IntersectionObserver = class {
        constructor(callback, options) {
            this.callback = callback;
            this.options = options;
            this.disconnected = false;
            env.observers.push(this);
        }
        observe(target) { this.target = target; }
        disconnect() { this.disconnected = true; }
    };
    env.fireIntersection = async (target, isIntersecting = true) => {
        const observer = env.observers.find(item => item.target === target);
        assert.ok(observer, 'missing IntersectionObserver for target');
        return observer.callback([{ target, isIntersecting }], observer);
    };

    const windowEvents = new Map();
    globalThis.addEventListener = (type, listener) => windowEvents.set(type, listener);
    env.fireLoad = async () => {
        windowEvents.get('load')?.();
        await env.advance(1500);
    };

    globalThis.document = document;
    await import(`../js/coding.js?test=${++moduleNumber}`);
    await flush();
    env.now = currentTime;
    return env;
}

const project = (name, total_seconds, last) => ({
    name, total_seconds, last_heartbeat: new Date(last).toISOString()
});
const projectsCall = env => env.calls.find(call => call.url.includes('/projects/details'));
const timelineCalls = env => env.calls.filter(call => call.url.includes('filter_by_project'));
const activity = card => card.querySelector('.project-activity');

function contributionYear() {
    const end = Date.parse('2026-12-31T00:00:00Z');
    return Array.from({ length: 200 }, (_, i) => ({
        date: new Date(end - (199 - i) * DAY * 1000).toISOString().slice(0, 10),
        count: i === 0 ? 0 : i === 199 ? 10 : 1
    }));
}

test('hours and language bars render and reveal on intersection', async () => {
    const env = await boot({
        stats: { data: {
            total_seconds: 1234 * 3600 + 3599,
            languages: [
                { name: 'Unknown', total_seconds: 999999, color: '#000000' },
                { name: 'JavaScript', total_seconds: 7200, color: '#f0db4f' },
                { name: 'Python', total_seconds: 3600, color: '#3776ab' },
                { name: 'TypeScript', total_seconds: 2700, color: '#3178c6' },
                { name: 'Rust', total_seconds: 1800, color: '#dea584' },
                { name: 'CSS', total_seconds: 900, color: '#1572b6' },
                { name: 'HTML', total_seconds: 450, color: '#e34c26' }
            ]
        } }
    });
    const number = env.hours.children[0];
    assert.equal(env.hours.hidden, false);
    assert.equal(number.tagName, 'B');
    assert.equal(number.textContent, '1,234');
    assert.equal(number.dataset.count, '1234');
    assert.equal(env.hours.children[1].textContent, 'hours on hackatime');

    assert.equal(env.bars.hidden, false);
    assert.equal(env.bars.children.length, 5);
    assert.deepEqual(env.bars.children.map(bar => bar.children[1].textContent),
        ['JavaScript', 'Python', 'TypeScript', 'Rust', 'CSS']);
    assert.deepEqual(env.bars.children.map(bar => bar.children[2].style.getPropertyValue('--width')),
        ['100%', '50%', '37.5%', '25%', '12.5%']);
    assert.deepEqual(env.bars.children.map(bar => bar.children[3].textContent),
        ['2h', '1h', '1h', '1h', '0h']);
    const firstIcon = env.bars.children[0].children[0];
    assert.equal(firstIcon.getAttribute('aria-hidden'), 'true');
    assert.equal(firstIcon.children[0].getAttribute('href'), 'images/icons/sprite.svg#javascript');
    assert.equal(env.bars.children[0].children[2].style.getPropertyValue('--color'), '#f0db4f');

    const hoursObserver = env.observers.find(observer => observer.target === env.hours);
    await env.fireIntersection(env.hours, false);
    assert.equal(env.hours.classList.contains('seen'), false);
    assert.equal(number.dataset.value, undefined);
    await env.fireIntersection(env.hours);
    assert.equal(env.hours.classList.contains('seen'), true);
    assert.equal(hoursObserver.disconnected, true);
    assert.equal(number.dataset.value, '1234');
    assert.equal(number.textContent, '1,234');
    await env.fireIntersection(env.bars);
    assert.equal(env.bars.classList.contains('seen'), true);
});

test('hours and bars stay hidden for empty stats', async () => {
    let env = await boot({
        stats: { data: { total_seconds: 3599, languages: [
            { name: 'JavaScript', total_seconds: 7200, color: '#f0db4f' }
        ] } }
    });
    assert.equal(env.hours.hidden, true);
    assert.equal(env.bars.hidden, true);
    assert.equal(env.hours.children.length, 0);

    env = await boot({
        stats: { data: { total_seconds: 7200, languages: [
            { name: 'JavaScript', total_seconds: 0, color: '#f0db4f' }
        ] } }
    });
    assert.equal(env.hours.hidden, false);
    assert.equal(env.bars.hidden, true);
    assert.equal(env.bars.children.length, 0);
});

test('contributions render ranked levels, calendar positions, and labels', async () => {
    const contributions = contributionYear();
    const env = await boot({ contributions, total: 1234 });
    const cells = env.heat.querySelectorAll('i');
    assert.equal(env.commits.hidden, false);
    assert.equal(cells.length, 200);
    assert.equal(cells[0].dataset.level, '0');
    assert.equal(cells[1].dataset.level, '1');
    assert.equal(cells.at(-1).dataset.level, '4');
    assert.equal(cells[0].style.getPropertyValue('--col'), '1');
    assert.equal(cells[0].style.getPropertyValue('--row'), '2');
    assert.equal(cells.at(-1).style.getPropertyValue('--col'), '29');
    assert.equal(cells.at(-1).style.getPropertyValue('--row'), '5');
    assert.equal(cells[0].classList.contains('old'), true);
    assert.equal(cells.at(-1).classList.contains('old'), false);
    assert.equal(env.heat.style.getPropertyValue('--skip-phone'), '3');
    assert.deepEqual(env.heat.querySelectorAll('span').map(label => label.textContent),
        ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);

    const record = 'most in one day: 10 on 31 Dec';
    const total = '1,234 github contributions in the last year';
    assert.equal(env['commits-day'].textContent, record);
    assert.equal(env['commits-total'].textContent, total);
    assert.equal(env.heat.getAttribute('aria-label'), total);
    await env.heat.emit('pointerover', { target: cells[1] });
    assert.equal(env['commits-day'].textContent, cells[1].dataset.day);
    await env.heat.emit('pointerleave');
    assert.equal(env['commits-day'].textContent, record);
    await env.heat.emit('pointerover', { target: env.heat });
    assert.equal(env['commits-day'].textContent, record);
    await env.fireIntersection(env.heat);
    assert.equal(env.heat.classList.contains('seen'), true);
});

test('contribution clicks ripple nearby visible cells and respect reduced motion', async () => {
    const env = await boot({ contributions: contributionYear(), total: 208 });
    const cells = env.heat.querySelectorAll('i');
    const target = cells.at(-1);
    motion.matches = false;
    phone.matches = true;
    await env.heat.emit('click', { target });
    const animated = cells.filter(cell => cell.animations.length);
    assert.ok(animated.length > 0);
    for (const cell of animated) {
        const x = Number(cell.style.getPropertyValue('--col'));
        const y = Number(cell.style.getPropertyValue('--row'));
        const tx = Number(target.style.getPropertyValue('--col'));
        const ty = Number(target.style.getPropertyValue('--row'));
        const distance = Math.hypot(x - tx, y - ty);
        assert.ok(distance <= 5);
        assert.equal(cell.classList.contains('old'), false);
        assert.equal(cell.animations[0].options.duration, 350);
        assert.equal(cell.animations[0].options.delay, distance * 28);
    }

    const firstRipple = animated.map(cell => cell.animations[0]);
    await env.heat.emit('click', { target });
    assert.ok(firstRipple.every(animation => animation.cancelled));
    assert.equal(target.animations.length, 2);
    const animationCount = cells.reduce((sum, cell) => sum + cell.animations.length, 0);
    motion.matches = true;
    await env.heat.emit('click', { target });
    assert.equal(cells.reduce((sum, cell) => sum + cell.animations.length, 0), animationCount);
});

test('an empty contribution year leaves the section hidden', async () => {
    const env = await boot({ contributions: [] });
    assert.equal(env.commits.hidden, true);
    assert.equal(env.heat.children.length, 0);
    assert.equal(env['commits-total'].textContent, '');
    assert.equal(env['commits-day'].textContent, '');
    assert.equal(env.observers.some(observer => observer.target === env.heat), false);
});

test('project aliases aggregate and the latest public card is featured', async () => {
    const env = await boot({
        cards: [
            { aliases: 'alpha|alpha-extra', name: ' Alpha ', href: 'https://example.com/alpha' },
            { aliases: 'beta', name: ' Beta ', href: 'https://example.com/beta' },
            { aliases: 'gamma', name: 'Gamma', href: 'https://example.com/gamma' },
            { aliases: 'empty', name: 'Empty', href: 'https://example.com/empty' }
        ],
        projects: [
            project('alpha', 30, NOW - 3 * 3600000),
            project('alpha-extra', 30, NOW - 2 * 3600000),
            project('beta', 3660, NOW - 175000),
            project('gamma', 30, NOW - 4 * 3600000),
            project('unrelated', 9999, NOW)
        ]
    });
    const url = new URL(projectsCall(env).url);
    assert.equal(url.searchParams.get('projects'), 'alpha,alpha-extra,beta,gamma,empty');
    assert.equal(activity(env.cards[0]).querySelector('button').textContent, '1m');
    assert.equal(activity(env.cards[1]).querySelector('button').textContent, '1h 1m');
    assert.equal(activity(env.cards[2]).querySelector('button').textContent, '<1m');
    assert.equal(activity(env.cards[3]), null);

    const wrap = activity(env.cards[1]);
    const button = wrap.querySelector('button');
    const panel = wrap.querySelector('.timeline');
    assert.equal(button.type, 'button');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-label'), '1h 1m on Hackatime, show activity');
    assert.equal(panel.getAttribute('aria-live'), 'polite');
    assert.equal(panel.textContent, 'Loading activity…');
    assert.equal(wrap.dataset.last, String(NOW - 175000));

    assert.equal(env.building.hidden, false);
    const featured = env.building.querySelector('a');
    assert.equal(featured.textContent, 'Beta');
    assert.equal(featured.href, 'https://example.com/beta');
    assert.equal(featured.target, '_blank');
    assert.equal(featured.rel, 'noopener noreferrer');
});

test('visible interval refreshes replace changed timelines and hide stale building', async () => {
    const env = await boot({
        cards: [
            { aliases: 'alpha', name: 'Alpha', href: 'https://example.com/alpha' },
            { aliases: 'beta', name: 'Beta', href: 'https://example.com/beta' }
        ],
        projects: [
            project('alpha', 60, NOW - 2000),
            project('beta', 3600, NOW - 3000)
        ]
    });
    const oldAlpha = activity(env.cards[0]);
    const oldBeta = activity(env.cards[1]);
    const count = () => env.calls.filter(call => call.url.includes('/projects/details')).length;
    assert.equal(count(), 1);
    env.document.hidden = true;
    await env.runIntervals();
    assert.equal(count(), 1);

    env.document.hidden = false;
    env.data.projects.projects = [
        project('alpha', 120, NOW - 1000),
        project('beta', 3600, NOW - 3000)
    ];
    await env.runIntervals();
    assert.equal(count(), 2);
    assert.notEqual(activity(env.cards[0]), oldAlpha);
    assert.equal(oldAlpha.isConnected, false);
    assert.equal(activity(env.cards[0]).querySelector('button').textContent, '2m');
    assert.equal(activity(env.cards[1]), oldBeta);
    assert.equal(env.cards[1].querySelectorAll('.project-activity').length, 1);
    assert.equal(env.building.querySelector('a').textContent, 'Alpha');

    env.data.projects.projects = [
        project('alpha', 120, NOW - 8 * DAY * 1000),
        project('beta', 3600, NOW - 8 * DAY * 1000)
    ];
    await env.runIntervals();
    assert.equal(count(), 3);
    assert.equal(env.building.hidden, true);
});

test('project request failures are contained and a later refresh recovers', async () => {
    let fail = true;
    const env = await boot({
        cards: [{ aliases: 'alpha', name: 'Alpha', href: 'https://example.com/alpha' }],
        fetchHandler: (url, options, defaultFetch) => {
            if (fail && url.includes('/projects/details')) return reply({}, false);
            return defaultFetch(url, options);
        }
    });
    assert.equal(env.building.hidden, true);
    assert.equal(activity(env.cards[0]), null);
    fail = false;
    env.data.projects.projects = [project('alpha', 60, NOW - 1000)];
    await env.runIntervals();
    assert.equal(activity(env.cards[0]).querySelector('button').textContent, '1m');
    assert.equal(env.building.hidden, false);
});

test('timelines split sessions at UTC midnight and expose accessible details', async () => {
    const last = Date.parse('2026-12-31T12:00:00Z');
    const start = Date.parse('2026-12-04T00:00:00Z') / 1000;
    const env = await boot({
        cards: [{ aliases: 'alpha|alpha-extra', name: 'Alpha', href: 'https://example.com/alpha' }],
        projects: [
            project('alpha', 2000, last - 1000),
            project('alpha-extra', 1660, last)
        ],
        timeline: [
            { start_time: start, end_time: start + 7200 },
            { start_time: start + DAY - 3600, end_time: start + DAY + 3600 },
            { start_time: start - 7200, end_time: start - 3600 }
        ]
    });
    const wrap = activity(env.cards[0]);
    const button = wrap.querySelector('button');
    const panel = wrap.querySelector('.timeline');
    let prevented = false;
    panel.onpointerdown({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    wrap.onpointerenter({ pointerType: 'mouse' });
    assert.equal(wrap.classList.contains('open'), true);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(panel.textContent, 'Loading activity…');
    await flush();

    assert.equal(timelineCalls(env).length, 1);
    const url = new URL(timelineCalls(env)[0].url);
    assert.equal(url.searchParams.get('filter_by_project'), 'alpha,alpha-extra');
    assert.equal(url.searchParams.get('start_date'), '2026-12-04T00:00:00.000Z');
    assert.equal(url.searchParams.get('end_date'), '2027-01-01T00:00:00.000Z');
    const [title, graph, dates] = panel.children;
    assert.equal(title.textContent, '2 active days · 4 weeks');
    assert.equal(graph.className, 'timeline-bars');
    assert.equal(graph.children.length, 28);
    assert.equal(graph.children[0].style.getPropertyValue('--height'), '100%');
    assert.ok(Math.abs(parseFloat(graph.children[1].style.getPropertyValue('--height')) - 100 / 3) < 1e-10);
    assert.equal(graph.children[2].style.getPropertyValue('--height'), '0%');
    assert.equal(graph.children[0].style.getPropertyValue('--bar'), '#77b6ff');
    assert.equal(graph.children[2].style.getPropertyValue('--bar'), '');
    graph.children[0].onpointerenter();
    assert.equal(title.textContent, '4 Dec · 3h');
    graph.children[1].onpointerenter();
    assert.equal(title.textContent, '5 Dec · 1h');
    graph.onpointerleave({ pointerType: 'touch' });
    assert.equal(title.textContent, '5 Dec · 1h');
    graph.onpointerleave({ pointerType: 'mouse' });
    assert.equal(title.textContent, '2 active days · 4 weeks');
    assert.deepEqual(dates.children.map(label => label.textContent), ['4 Dec', '31 Dec']);

    wrap.onpointerleave({ pointerType: 'touch' });
    assert.equal(wrap.classList.contains('open'), true);
    wrap.onpointerleave({ pointerType: 'mouse' });
    assert.equal(wrap.classList.contains('open'), false);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    wrap.onpointerenter({ pointerType: 'mouse' });
    await flush();
    assert.equal(timelineCalls(env).length, 1, 'loaded timelines should be cached');
});

test('empty timelines and failed timeline requests have distinct retry behavior', async () => {
    const card = { aliases: 'alpha', name: 'Alpha', href: 'https://example.com/alpha' };
    let env = await boot({ cards: [card], projects: [project('alpha', 60, NOW)] });
    let wrap = activity(env.cards[0]);
    wrap.onpointerenter({ pointerType: 'mouse' });
    await flush();
    assert.equal(wrap.querySelector('.timeline').textContent, 'No recent sessions');
    wrap.onpointerleave({ pointerType: 'mouse' });
    wrap.onpointerenter({ pointerType: 'mouse' });
    await flush();
    assert.equal(timelineCalls(env).length, 1);

    let fail = true;
    env = await boot({
        cards: [card], projects: [project('alpha', 60, NOW)],
        fetchHandler: (url, options, defaultFetch) => {
            if (fail && url.includes('filter_by_project')) return reply({}, false);
            return defaultFetch(url, options);
        }
    });
    wrap = activity(env.cards[0]);
    wrap.onpointerenter({ pointerType: 'mouse' });
    await flush();
    assert.equal(wrap.querySelector('.timeline').textContent, 'Activity unavailable');
    fail = false;
    wrap.onpointerleave({ pointerType: 'mouse' });
    wrap.onpointerenter({ pointerType: 'mouse' });
    await flush();
    assert.equal(timelineCalls(env).length, 2);
    assert.equal(wrap.querySelector('.timeline').textContent, 'No recent sessions');
});

test('activity panels close on outside press, Escape, blur, and another opening', async () => {
    const env = await boot({
        cards: [
            { aliases: 'alpha', name: 'Alpha', href: 'https://example.com/alpha' },
            { aliases: 'beta', name: 'Beta', href: 'https://example.com/beta' }
        ],
        projects: [project('alpha', 60, NOW - 1000), project('beta', 60, NOW - 2000)]
    });
    const first = activity(env.cards[0]);
    const second = activity(env.cards[1]);
    const firstButton = first.querySelector('button');
    const secondButton = second.querySelector('button');
    firstButton.onclick({ pointerType: 'touch', detail: 1 });
    await flush();
    assert.equal(first.classList.contains('open'), true);
    await env.document.emit('pointerdown', { target: firstButton });
    assert.equal(first.classList.contains('open'), true);
    secondButton.onclick({ pointerType: 'touch', detail: 1 });
    await flush();
    assert.equal(first.classList.contains('open'), false);
    assert.equal(second.classList.contains('open'), true);
    await env.document.emit('pointerdown', { target: env.document.body });
    assert.equal(second.classList.contains('open'), false);

    firstButton.onclick({ pointerType: 'touch', detail: 1 });
    await env.document.emit('keydown', { key: 'Escape' });
    assert.equal(first.classList.contains('open'), false);
    firstButton.onclick({ pointerType: 'touch', detail: 1 });
    firstButton.onblur();
    assert.equal(first.classList.contains('open'), false);
    firstButton.onclick({ pointerType: 'touch', detail: 1 });
    firstButton.onclick({ pointerType: 'mouse', detail: 1 });
    assert.equal(first.classList.contains('open'), true, 'mouse click after hover should stay open');
    firstButton.onclick({ pointerType: 'touch', detail: 1 });
    assert.equal(first.classList.contains('open'), false);
});

test('live status features the matching project and removes its favicon at expiry', async () => {
    const last = NOW - 175000;
    const env = await boot({
        cards: [{ aliases: 'beta', name: 'Beta', href: 'https://example.com/beta' }],
        projects: [project('beta', 3660, last)],
        spans: [{ start_time: last / 1000 - 60, end_time: last / 1000 }]
    });
    const headerObserver = env.observers.find(observer => observer.target === env.header);
    assert.equal(headerObserver.options.rootMargin, '120px');
    await env.fireIntersection(env.header);
    assert.equal(env.status.hidden, false);
    assert.equal(env.codingText.textContent, 'coding on Beta rn');
    const link = env.codingText.querySelector('a');
    assert.equal(link.href, 'https://example.com/beta');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    const icon = env.document.head.querySelector('link');
    assert.equal(icon.rel, 'icon');
    assert.equal(icon.type, 'image/svg+xml');
    assert.equal(icon.sizes, 'any');
    assert.equal(icon.href, 'images/icons/coding.svg?v=2');
    assert.equal(icon.isConnected, true);
    assert.equal(env.calls.filter(call => call.url.includes('/projects/details')).length, 1);
    assert.deepEqual(env.pendingDelays().sort((a, b) => a - b), [5000, 30000]);

    await env.advance(5000);
    assert.equal(env.status.hidden, true);
    assert.equal(icon.isConnected, false);
    assert.deepEqual(env.pendingDelays(), [30000]);
});

test('live status handles generic activity, stale spans, and failed requests', async () => {
    const env = await boot({ spans: [{ start_time: NOW / 1000 - 60, end_time: NOW / 1000 - 30 }] });
    await env.fireIntersection(env.header);
    assert.equal(env.status.hidden, false);
    assert.equal(env.codingText.textContent, 'coding right now');
    assert.equal(env.document.head.querySelector('link').isConnected, true);

    env.data.spans.spans = [];
    await env.document.emit('visibilitychange');
    assert.equal(env.status.hidden, true);
    assert.equal(env.document.head.querySelector('link'), null);

    env.data.spans.spans = [{ start_time: NOW / 1000 - 60, end_time: NOW / 1000 - 30 }];
    await env.document.emit('visibilitychange');
    assert.equal(env.status.hidden, false);
    env.fetchHandler = (url, options, defaultFetch) => {
        if (url.includes('/heartbeats/spans')) return reply({}, false);
        return defaultFetch(url, options);
    };
    await env.document.emit('visibilitychange');
    assert.equal(env.status.hidden, true);
    assert.equal(env.document.head.querySelector('link'), null);
});

test('a superseded live request is aborted and its late result is ignored', async () => {
    const env = await boot();
    let resolveFirst;
    const firstResponse = new Promise(resolve => { resolveFirst = resolve; });
    const signals = [];
    let spanCalls = 0;
    env.fetchHandler = (url, options, defaultFetch) => {
        if (url.includes('/heartbeats/spans')) {
            spanCalls++;
            signals.push(options.signal);
            assert.equal(options.cache, 'no-store');
            return spanCalls === 1 ? firstResponse : reply({ spans: [] });
        }
        return defaultFetch(url, options);
    };
    const first = env.fireIntersection(env.header);
    await flush();
    assert.equal(spanCalls, 1);
    await env.document.emit('visibilitychange');
    assert.equal(signals[0].aborted, true);
    assert.equal(env.status.hidden, true);
    resolveFirst(reply({ spans: [{ start_time: NOW / 1000 - 60, end_time: NOW / 1000 }] }));
    await first;
    assert.equal(env.status.hidden, true);
    assert.equal(env.document.head.querySelector('link'), null);
});

test('live requests time out after ten seconds and retain polling', async () => {
    const env = await boot();
    let signal;
    env.fetchHandler = (url, options, defaultFetch) => {
        if (url.includes('/heartbeats/spans')) {
            signal = options.signal;
            return new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => reject(new Error('aborted')));
            });
        }
        return defaultFetch(url, options);
    };
    const checking = env.fireIntersection(env.header);
    await flush();
    assert.equal(signal.aborted, false);
    await env.advance(10000);
    await checking;
    assert.equal(signal.aborted, true);
    assert.equal(env.status.hidden, true);
    assert.deepEqual(env.pendingDelays(), [30000]);
});

test('stats load once after the page settles, without being scrolled to', async () => {
    const env = await boot({ headings: true });
    // Leave every observer silent, like a visitor who stays at the top.
    const count = part => env.calls.filter(call => call.url.includes(part)).length;
    assert.deepEqual([count('/stats?'), count('jogruber')], [0, 0]);
    await env.fireLoad();
    assert.deepEqual([count('/stats?'), count('jogruber')], [1, 1]);

    await env.fireIntersection(env.document.getElementById('coding-stats'));
    assert.deepEqual([count('/stats?'), count('jogruber')], [1, 1]);
});
