import { el, calm } from './shared.js';
import MarkdownIt from './vendor/markdown-it/markdown-it.esm.min.mjs';

const md = new MarkdownIt({ html: false });
const main = document.querySelector('main');
const valid = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/;
const localPosts = ['2026-12-31-my-portfolio.md'];
const date = file => el('time', '', file.slice(0, 10));
let version = 0;

async function posts() {
    try {
        const response = await fetch('https://api.github.com/repos/SSoggyTacoMan/portfolio/contents/blog/posts', { signal: AbortSignal.timeout(6000) });
        if (!response.ok) throw new Error();
        return (await response.json()).map(item => item.name).filter(name => valid.test(name)).sort().reverse();
    } catch {
        return localPosts;
    }
}

async function render() {
    const turn = ++version;
    const file = location.hash.slice(1) + '.md';
    const nodes = [];
    if (!valid.test(file)) {
        const list = el('div', 'post-list');
        for (const name of await posts()) {
            const link = el('a', '', name.slice(11, -3).replaceAll('-', ' '), date(name));
            link.href = '#' + name.slice(0, -3);
            list.append(link);
        }
        nodes.push(el('h1', '', 'blog'), list);
    } else {
        const back = el('a', '', '← all posts');
        back.href = './';
        const article = el('article');
        try {
            const response = await fetch('posts/' + file);
            if (!response.ok) throw new Error();
            article.innerHTML = md.render(await response.text());
        } catch {
            article.textContent = 'couldn’t load this post';
        }
        nodes.push(back, article, date(file));
    }
    if (turn !== version) return;
    main.replaceChildren(...nodes);
    document.title = (main.querySelector('h1')?.textContent || 'blog') + ' · Maaren Aurich';
    if (turn > 1) {
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
        scrollTo({ top: 0, behavior: 'instant' });
    }
    if (!calm.matches) main.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 230 });
}
addEventListener('hashchange', render);
render();
