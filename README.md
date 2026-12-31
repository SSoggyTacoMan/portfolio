# [maarenaurich.com](https://maarenaurich.com)

my portfolio :D

this used to be one html file with like 20 lines until i somehow got it to over 2000 of em SOB

theres some stuff ive built, what im listening to rn (with stats.fm api), my coding stats and a bunch of [photos i took from unsplash](https://unsplash.com/@maaren). also if you hover over the chicen nugget he dances faster (i didnt know what to put for the image sooo i made the chicen dance in 3d super useful!!)

## running it locally

uhmm its just like html, css and js, so if you have python installed you can run this from the repo very simply one two three

like run
```sh
python3 -m http.server 8123
```

and then go to [localhost:8123](http://localhost:8123). if you open `index.html` directly it wont work properly cause of the javscript modules

## where i put everything

- [index.html](index.html) has the actual page and all my projects
- [css](css) and [js](js) are split up by section, so e.g. the music carousel is in [music.css](css/music.css) and [music.js](js/music.js)
- [images/projects](images/projects) has the project screenshots and videos
- the first 14 photos are in the html, the rest are in [photos.js](js/photos.js)

### addiotional notes:
this is still WIP, i might change alot of stuff later idk
AI was used for parts of making this site, like animations and api stuff

## posting on the blog

add a markdown file in [blog/posts](blog/posts) on github, like `2026-12-31-my-portfolio.md`. the date and title in the list come from the filename. use lowercase and dashes. start the post with a # heading. once its on main it shows up on /blog/ without editing any html. vercel updates the [rss feed](https://maarenaurich.com/blog/feed.xml) and post list for me. to preview a new post locally run `node .github/scripts/blog.mjs`.

## tests

`node --test` runs the tests locally. no npm install needed :)

github actions also checks the js syntax, generates the blog feed and checks the links and icons on every pr and push to main. to check the site locally run `python3 tests/site.py`.
