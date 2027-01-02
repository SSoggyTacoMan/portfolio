// AI CODE START
import { el, calm } from './shared.js';

const main = document.querySelector('main');
const valid = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/;
let listing, version = 0;
function date(file) {
    const time = el('time', '', file.slice(0, 10));
    time.dateTime = time.textContent;
    return time;
}

async function posts() {
    const response = await fetch('/blog/posts/index.json', { signal: AbortSignal.timeout?.(5000) });
    if (!response.ok) throw new Error('Missing post list');
    const files = await response.json();
    return files.map(item => item.name ?? item).filter(name => valid.test(name)).sort().reverse();
}

async function render(turn) {
    // Keep links from the original RSS feed working after the post rename.
    const slug = location.hash.slice(1);
    const file = (slug === '2026-12-31-my-portfolio' ? '2026-12-31-my-site' : slug) + '.md';
    const nodes = [];
    if (!valid.test(file)) {
        const list = el('div', 'post-list');
        if (!listing) {
            const request = posts();
            listing = request;
            // Clear only this failed request, without letting an older navigation
            // discard a newer request or preventing a later retry.
            request.catch(() => {
                if (listing === request) listing = null;
            });
        }
        for (const name of await listing) {
            const link = el('a', '', name.slice(11, -3).replaceAll('-', ' '), date(name));
            link.href = '#' + name.slice(0, -3);
            list.append(link);
        }
        nodes.push(el('h1', '', 'blog'), list);
    } else {
        const back = el('a', '', '← all posts');
        back.href = '#';
        main.replaceChildren(back, el('p', '', 'loading…'));
        const article = el('article');
        try {
            const [response, { default: MarkdownIt }] = await Promise.all([
                fetch('/blog/posts/' + file, { signal: AbortSignal.timeout?.(8000) }),
                import('./vendor/markdown-it/markdown-it.esm.min.mjs')
            ]);
            if (!response.ok) throw new Error('Missing post ' + file);
            const md = new MarkdownIt({ html: false });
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
function navigate() {
    const turn = ++version;
    render(turn).catch(() => {
        if (turn !== version) return;
        main.textContent = 'couldn’t load the blog';
    });
}
addEventListener('hashchange', navigate);
navigate();
// AI CODE END
