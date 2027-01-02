// AI CODE START
// Animation tests inspect raw child values and manually complete each animation.
export class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.style = {};
        this.dataset = {};
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = new Map();
        this.events = new Map();
        this.animations = [];
        this.isConnected = true;
        this.textContent = '';
        this.innerHTML = '';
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
    addEventListener(type, listener) {
        const listeners = this.events.get(type) || [];
        listeners.push(listener);
        this.events.set(type, listeners);
    }
    emit(type, event = {}) {
        for (const listener of this.events.get(type) || []) listener(event);
    }
    animate(frames, options) {
        const animation = { frames, options, onfinish: null, oncancel: null };
        this.animations.push(animation);
        return animation;
    }
    focus(options) {
        this.focused = true;
        this.focusOptions = options;
    }
    closest() { return this.host ?? null; }
    querySelectorAll(selector) { return this.photoList?.[selector] ?? []; }
}
// AI CODE END
