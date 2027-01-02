# Project checks

- The site uses static HTML, CSS, and browser ES modules; the music preview player is in `js/previews.js`.
- Run music interaction regressions with `node --test js/previews.test.mjs js/music-history.test.mjs`. These use mocked DOM/audio objects, not a real browser.
- Run `node --check js/previews.js`, `node --check js/music.js`, and `git diff --check` after music changes.
- Music asset cache versions are in `index.html` and the preview module import in `js/music.js`; update them together when changing those assets.
- Run the full suite with `node --test` (CI uses Node 24). Check static links and XML with `python3 tests/site.py`.
