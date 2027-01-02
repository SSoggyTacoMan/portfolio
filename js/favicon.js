// Both polls update the same link. Removing it restores the static taco.
const icon = document.createElement('link');
icon.rel = 'icon';
icon.type = 'image/svg+xml';
icon.sizes = 'any';
const activity = { coding: false, listening: false };

export function updateFavicon(changes) {
    const { coding, listening } = Object.assign(activity, changes);
    if (!coding && !listening) {
        icon.remove();
        return;
    }

    let href = 'images/icons/coding.svg?v=2';
    if (listening) href = coding ? 'images/icons/coding-listening.svg' : 'images/icons/listening.svg';
    if (icon.getAttribute('href') !== href) icon.href = href;
    if (icon.parentElement !== document.head) document.head.append(icon);
}
