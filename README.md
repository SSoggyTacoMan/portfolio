# [my site](https://maarenaurich.com)

i started out with one html file and like 20 lines of code and it was just some info and links and 0 css. but i wanted a place for my projects as well and not refer everyone to other external links as thats annoying :(

theres a [photo album](https://maarenaurich.com/photos/), a [blog](https://maarenaurich.com/blog/) and a whole section for my music fetched from stats.fm api. you can see what i'm listening to, play previews and go back through my listening history :P

if you're wondering why the taco in your browser tab has sunglasses on, it means i'm coding :)

## running it locally

the site is in plain good old HTML, CSS and JavaScript.. from the root of the repo run

```sh
python3 -m http.server 8123
```

and then open [localhost:8123](http://localhost:8123). the browser needs a local server to load the JavaScript modules.

## where everything is

- [index.html](index.html) has the homepage and featured projects. older projects are in [project-archive.js](js/project-archive.js).
- [css](css) and [js](js) are split up by section. [music.js](js/music.js) gets my listening stats from stats.fm and [previews.js](js/previews.js) handles playback.
- [photos.js](js/photos.js) has the locations and camera settings for [my photos on Unsplash](https://unsplash.com/@maaren).
- [favicon.js](js/favicon.js) updates the taco when i'm coding or listening to music.
- [share.mjs](api/share.mjs) picks a photo for link previews on Vercel (as int he embed thingy you see when sharing in chat apps like whatsapp). the local Python server uses the default image for each page.

## the guestbook and song suggestions

visitors can [leave a doodle](https://maarenaurich.com/#guestbook) or send me a song. nothing shows up until i approve it on `/guestbook/review/`.

doodles are saved as pen strokes, not images ([doodle.js](js/doodle.js) has the format). the server part is in [api](api) and keeps everything in a small Postgres database. to try all of it locally, with an in-memory database and some example doodles, run

```sh
node .github/scripts/dev.mjs 8123
```

the review password is `dev` there. on Vercel it needs `GUESTBOOK_DATABASE_URL` and `GUESTBOOK_PASSWORD`, and [guestbook-schema.mjs](.github/scripts/guestbook-schema.mjs) creates the tables once.

## adding a blog post

i can write posts directly on GitHub. each one is a Markdown file in [blog/posts](blog/posts), like [2026-12-31-my-site.md](blog/posts/2026-12-31-my-site.md).

the blog list gets the date and title from the filename. use lowercase with dashes between words. the first `# heading` is the title you see when you open the post.

Vercel rebuilds the list and [RSS feed](https://maarenaurich.com/blog/feed.xml) on deploy. to preview a post locally, run this and refresh [the blog](http://localhost:8123/blog/).

```sh
node .github/scripts/blog.mjs
```

## tests

```sh
node --test
python3 tests/site.py
```

GitHub Actions uses Node.js 24 for the tests. the Python script checks local links, icons, the RSS feed and the sitemap.

note: i used AI coding tools for parts of this site, mostly some of the newer features and fixes. the rest was written by me. i'm not trying to track exact percentages or line-by-line who wrote what :D
