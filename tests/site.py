"""Check static links against the local checkout, including SVG sprite IDs."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://maarenaurich.com/"
errors = []


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.path = path
        self.ids = set()
        self.urls = []
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key == "id":
                if value in self.ids:
                    errors.append(f"{self.path}: duplicate id {value}")
                self.ids.add(value)
            if value and key in ("href", "src", "poster"):
                self.urls.append(value)


pages = {}
for path in ("index.html", "404.html", "photos/index.html", "blog/index.html", "guestbook/index.html", "guestbook/review/index.html"):
    pages[path] = Page(ROOT / path)

icons = {node.get("id") for node in ElementTree.parse(ROOT / "images/icons/sprite.svg").iter()}
for path, page in pages.items():
    for url in page.urls:
        target = urlsplit(urljoin(ORIGIN + path, url))
        if target.hostname != "maarenaurich.com":
            continue
        file = unquote(target.path).lstrip("/")
        if target.path.endswith("/"):
            file += "index.html"
        fragment = unquote(target.fragment)
        if not (ROOT / file).is_file():
            errors.append(f"{path}: missing file {url}")
        elif fragment and file == "images/icons/sprite.svg" and fragment not in icons:
            errors.append(f"{path}: missing icon {url}")
        elif fragment and file in pages and fragment not in pages[file].ids:
            errors.append(f"{path}: missing anchor {url}")

ElementTree.parse(ROOT / "blog/feed.xml")
sitemap = ElementTree.parse(ROOT / "sitemap.xml")
locations = {node.text for node in sitemap.findall(".//{*}loc")}
expected = {ORIGIN + file.removesuffix("index.html") for file in pages if file not in ("404.html", "guestbook/review/index.html")}
if expected != locations:
    errors.append(f"sitemap mismatch: {locations ^ expected}")

if errors:
    raise SystemExit("\n".join(errors))
print(f"Checked {len(pages)} pages, RSS and sitemap")
