import { Problem } from './http.mjs';
import { tidy } from './entries.mjs';

function appleUrl(value) {
    try {
        const url = new URL(value);
        const trusted = url.hostname.endsWith('.mzstatic.com') || url.hostname.endsWith('.apple.com');
        return url.protocol === 'https:' && trusted && !url.port && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

// Turns a track id into a song using only what Apple says about it.
export async function lookupSong(trackId) {
    let results;
    try {
        const response = await fetch(`https://itunes.apple.com/lookup?id=${trackId}&entity=song`, {
            signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) throw new Error('status ' + response.status);
        ({ results } = await response.json());
        if (!Array.isArray(results)) throw new Error('no results list');
    } catch (error) {
        console.error('guestbook song lookup:', error?.message);
        throw new Problem(502, 'lookup_failed');
    }
    // An album id returns the album and its songs, so the id has to match too.
    const track = results.find(item =>
        item?.trackId === trackId && item.wrapperType === 'track' && item.kind === 'song');
    if (!track) throw new Problem(404, 'missing');

    const artwork = appleUrl(track.artworkUrl100)?.replace(/\/\d+x\d+bb(?=\.\w+$)/, '/600x600bb');
    const url = appleUrl(track.trackViewUrl);
    const title = tidy(track.trackName, 200);
    const artist = tidy(track.artistName, 200);
    if (!artwork?.includes('/600x600bb.') || !url || !title || !artist) throw new Problem(502, 'lookup_failed');
    return { trackId, title, artist, artwork, previewUrl: appleUrl(track.previewUrl), url };
}
