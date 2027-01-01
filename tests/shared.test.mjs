import assert from 'node:assert/strict';
import test from 'node:test';

class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.dataset = {};
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.textContent = '';
        this.attributes = new Map();
        this.animations = [];
        const classes = new Set();
        this.classList = {
            toggle(name, force) {
                const add = force === undefined ? !classes.has(name) : Boolean(force);
                if (add) classes.add(name);
                else classes.delete(name);
                return add;
            },
            contains: name => classes.has(name),
        };
    }
    append(...nodes) {
        for (const node of nodes) {
            if (node && typeof node === 'object') {
                node.parentNode = this;
                node.parentElement = this;
            }
            this.children.push(node);
        }
    }
    prepend(node) {
        if (node && typeof node === 'object') {
            node.parentNode = this;
            node.parentElement = this;
        }
        this.children.unshift(node);
    }
    replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
    }
    replaceWith(node) {
        const parent = this.parentNode;
        if (!parent) return;
        const index = parent.children.indexOf(this);
        if (index === -1) return;
        parent.children.splice(index, 1, node);
        if (node && typeof node === 'object') {
            node.parentNode = parent;
            node.parentElement = parent;
        }
        this.parentNode = null;
        this.parentElement = null;
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    animate(frames, options) {
        const animation = { frames, options, onfinish: null, oncancel: null };
        this.animations.push(animation);
        return animation;
    }
}

const mediaListeners = new Map();
const documentListeners = new Map();
const media = {
    matches: false,
    addEventListener(type, listener) { mediaListeners.set(type, listener); },
};
globalThis.matchMedia = () => media;
globalThis.document = {
    documentElement: new Element('html'),
    hidden: false,
    addEventListener(type, listener) { documentListeners.set(type, listener); },
    createElement: tag => new Element(tag),
};

const { calm, countUp, el, rollTo } = await import('../js/shared.js?test=shared');

function resetMotion() {
    media.matches = false;
    document.hidden = false;
}

test('module pauses motion for hidden documents and reduced motion', () => {
    assert.equal(calm, media);
    assert.equal(typeof documentListeners.get('visibilitychange'), 'function');
    assert.equal(typeof mediaListeners.get('change'), 'function');
    assert.equal(document.documentElement.classList.contains('motion-paused'), false);

    document.hidden = true;
    documentListeners.get('visibilitychange')();
    assert.equal(document.documentElement.classList.contains('motion-paused'), true);

    document.hidden = false;
    media.matches = true;
    mediaListeners.get('change')();
    assert.equal(document.documentElement.classList.contains('motion-paused'), true);

    media.matches = false;
    documentListeners.get('visibilitychange')();
    assert.equal(document.documentElement.classList.contains('motion-paused'), false);
});

test('el creates a classed element and appends element and text children', () => {
    const child = new Element('span');
    const node = el('div', 'notice', child, 'hello');
    assert.equal(node.tagName, 'DIV');
    assert.equal(node.className, 'notice');
    assert.deepEqual(node.children, [child, 'hello']);
    assert.equal(child.parentNode, node);
});

test('rollTo rounds and formats values without animating when requested', () => {
    resetMotion();
    const target = new Element();
    target.dataset.value = '12';
    rollTo(target, 1234.6, undefined, false);
    assert.equal(target.dataset.value, '1235');
    assert.equal(target.textContent, '1,235');
    assert.deepEqual(target.children, []);
});

test('rollTo updates values without animating for reduced motion or a hidden document', () => {
    resetMotion();
    media.matches = true;
    const reduced = new Element();
    reduced.dataset.value = '1';
    rollTo(reduced, 2);
    assert.equal(reduced.dataset.value, '2');
    assert.equal(reduced.textContent, '2');
    assert.deepEqual(reduced.children, []);

    media.matches = false;
    document.hidden = true;
    const hidden = new Element();
    rollTo(hidden, 3);
    assert.equal(hidden.dataset.value, '3');
    assert.equal(hidden.textContent, '3');
    assert.deepEqual(hidden.children, []);
    resetMotion();
});

test('rollTo skips animation for unchanged and non-finite starting values', () => {
    resetMotion();
    const unchanged = new Element();
    unchanged.dataset.value = '4';
    rollTo(unchanged, 4);
    assert.equal(unchanged.textContent, '4');
    assert.deepEqual(unchanged.children, []);

    const invalid = new Element();
    invalid.dataset.value = 'not-a-number';
    rollTo(invalid, 10);
    assert.equal(invalid.dataset.value, '10');
    assert.equal(invalid.textContent, '10');
    assert.deepEqual(invalid.children, []);
});

test('rollTo animates an upward roll and restores plain text on finish', () => {
    resetMotion();
    const target = new Element();
    target.dataset.value = '999';
    rollTo(target, 1200);

    assert.equal(target.dataset.value, '1200');
    assert.equal(target.textContent, '1,200');
    const strip = target.children[0];
    assert.equal(strip.className, 'roll-strip');
    const [previous, value] = strip.children;
    assert.equal(previous.className, 'roll-previous');
    assert.equal(previous.getAttribute('aria-hidden'), 'true');
    assert.equal(value.className, 'roll-value');
    assert.equal(previous.animations[0].frames[1].transform, 'translateY(-70%)');
    assert.equal(value.animations[0].frames[0].transform, 'translateY(70%)');
    assert.equal(value.animations[0].options.duration, 380);

    value.animations[0].onfinish();
    assert.deepEqual(target.children, ['1,200']);
});

test('rollTo reverses direction and omits a longer outgoing value', () => {
    resetMotion();
    const target = new Element();
    target.dataset.value = '1000';
    rollTo(target, 20);

    const strip = target.children[0];
    assert.equal(strip.children.length, 1);
    const value = strip.children[0];
    assert.equal(value.className, 'roll-value');
    assert.equal(value.animations[0].frames[0].transform, 'translateY(-70%)');
});

test('countUp uses the count dataset and starts from zero', () => {
    resetMotion();
    const target = new Element();
    target.dataset.count = '2500';
    countUp(target);
    assert.equal(target.dataset.value, '2500');
    assert.equal(target.textContent, '2,500');
    const [previous, value] = target.children[0].children;
    assert.equal(previous.children[0], '0');
    assert.equal(value.children[0], '2,500');
    assert.equal(value.animations[0].frames[0].transform, 'translateY(70%)');
});
