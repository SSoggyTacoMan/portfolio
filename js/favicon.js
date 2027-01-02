// Both polls update the same link. Removing it restores the static taco.
const icon = document.createElement('link');
icon.rel = 'icon';
icon.type = 'image/svg+xml';
icon.sizes = 'any';
const activity = { coding: false, listening: false };
const taco = document.getElementById('taco-icon');

function showCurrentTaco(href) {
    if (!taco || taco.getAttribute('src') === href) return;
    taco.setAttribute('src', href);
    for (const row of document.getElementById('taco-guide').querySelectorAll('li')) {
        if (row.querySelector('img').getAttribute('src') === href) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
    }
}

// AI CODE START
export function updateFavicon(changes) {
    const { coding, listening } = Object.assign(activity, changes);
    if (!coding && !listening) {
        icon.remove();
        showCurrentTaco('images/icons/favicon.svg');
        return;
    }

    let href = 'images/icons/coding.svg?v=2';
    if (listening) href = coding ? 'images/icons/coding-listening.svg' : 'images/icons/listening.svg';
    if (icon.getAttribute('href') !== href) icon.href = href;
    if (icon.parentElement !== document.head) document.head.append(icon);
    showCurrentTaco(href);
}
// AI CODE END
