"""d20pfsrd.com bestiary scraper for PathMonsterDB.

Standard library only (project rule: no pip packages). Three stages, each
resumable on its own:

  crawl   Read the WordPress sitemap, keep every creature page under
          /bestiary/, download each one into a local gzip cache with
          randomised polite delays, exponential back-off on 429/5xx and
          Retry-After support. Already cached pages are never fetched again
          (use --refresh to re-download).
  parse   Turn every cached page into monsters.json records. A page can hold
          any number of stat blocks; every block is parsed with a label
          tokenizer that does not care whether the site wrapped it in <p>,
          <table>, <div> or plain <br> lines. Records are validated and every
          problem is written to the report.
  merge   Merge the parsed records into data/monsters.json (atomic write,
          backup kept). Matching records are updated in place; new creatures
          are appended. Custom monsters are never touched.

  python scrape/d20pfsrd_scraper.py crawl  [--limit N] [--min-delay S] [--max-delay S]
  python scrape/d20pfsrd_scraper.py parse  [--url URL]
  python scrape/d20pfsrd_scraper.py merge  [--dry-run]
  python scrape/d20pfsrd_scraper.py all

Notes for maintainers live in .agents/scraper.md.
"""
import argparse
import datetime
import gzip
import http.client
import threading
import urllib.parse
import hashlib
import html
import io
import json
import os
import random
import re
import shutil
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, FIRST_COMPLETED, wait as wait_futures
from html.parser import HTMLParser

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(BASE_DIR, 'scrape', '.cache', 'd20pfsrd')
PAGES_DIR = os.path.join(CACHE_DIR, 'pages')
CACHE_INDEX = os.path.join(CACHE_DIR, 'index.json')
URLS_FILE = os.path.join(CACHE_DIR, 'urls.json')
OUT_DIR = os.path.join(BASE_DIR, 'scrape', 'scraped')
OUT_FILE = os.path.join(OUT_DIR, 'd20pfsrd_monsters.json')
REPORT_FILE = os.path.join(OUT_DIR, 'd20pfsrd_report.json')
MONSTERS_FILE = os.path.join(BASE_DIR, 'data', 'monsters.json')
STATUS_FILE = os.path.join(BASE_DIR, 'data', 'scrape_status.json')

SITE = 'https://www.d20pfsrd.com'
SITEMAP_INDEX = SITE + '/wp-sitemap.xml'
MAX_WORKERS = 4   # hard cap: the site is a single origin server
USER_AGENT = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
              '(KHTML, like Gecko) Chrome/131.0 Safari/537.36')

# Sections of /bestiary/ that never hold creature stat blocks.
SKIP_PATH_PARTS = (
    '/bestiary/staging', '/bestiary/rules-for-monsters', '/bestiary/tools',
    '/bestiary/indexes-and-tables', '/bestiary/bestiary-hub',
    '/bestiary/bestiary-by-', '/bestiary/bestiary-alphabetical',
)


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------

LOG_FILE = None   # set by crawl: every line is also appended to scrape/.cache/d20pfsrd/crawl.log
_LOG_LOCK = threading.Lock()


def log(msg):
    stamp = datetime.datetime.now().strftime('%H:%M:%S')
    line = f'[{stamp}] {msg}'
    with _LOG_LOCK:
        try:
            print(line, flush=True)
        except UnicodeEncodeError:
            print(line.encode('ascii', 'replace').decode('ascii'), flush=True)
        if LOG_FILE:
            try:
                with open(LOG_FILE, 'a', encoding='utf-8') as f:
                    f.write(line + '\n')
            except OSError:
                pass


def atomic_write_json(path, data, indent=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=indent)
    os.replace(tmp, path)


def load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_status(status, done, total, extra=None):
    data = {'status': status, 'percentage': round(100.0 * done / total, 1) if total else 0,
            'done': done, 'total': total, 'source': 'd20pfsrd'}
    if extra:
        data.update(extra)
    try:
        atomic_write_json(STATUS_FILE, data)
    except OSError:
        pass


def cache_path(url):
    return os.path.join(PAGES_DIR, hashlib.sha1(url.encode('utf-8')).hexdigest() + '.html.gz')


def read_cached(url):
    path = cache_path(url)
    if not os.path.exists(path):
        return None
    with gzip.open(path, 'rb') as f:
        return f.read().decode('utf-8', errors='replace')


# --------------------------------------------------------------------------
# Stage 1: crawl
# --------------------------------------------------------------------------

class PoliteFetcher:
    """HTTPS client that is fast but never hammers the site.

    d20pfsrd is one nginx/WordPress origin (no CDN) that needs 1-3 s to build a
    page, so speed comes from a few kept-alive connections working in
    parallel, not from shorter pauses. Rules, shared by all worker threads:
      * request *starts* are spaced by a jittered gap (min_delay..max_delay)
        times an adaptive factor, across all workers together;
      * every success lowers the factor a little (never below 1);
      * a slow answer (server under load) raises it by 1.5x;
      * 403/429/5xx or a network error doubles it and pauses every worker
        (Retry-After honoured, 30 s doubling to 15 min);
      * a short break every `long_pause_every` requests;
      * one persistent connection per worker (no TLS handshake per page).
    """

    MAX_FACTOR = 12.0

    def __init__(self, min_delay=0.45, max_delay=0.9, long_pause_every=300, long_pause=(15, 30)):
        self.min_delay = min_delay
        self.max_delay = max(max_delay, min_delay)
        self.long_pause_every = long_pause_every
        self.long_pause = long_pause
        self.requests = 0
        self.consecutive_errors = 0
        self.factor = 1.0
        self.next_slot = 0.0
        self.pause_until = 0.0
        self.latencies = []          # first answers: the server's normal speed
        self.recent = []             # last answers, for the progress line
        self.last_slow_log = 0.0
        self.lock = threading.Lock()
        self.local = threading.local()

    # -- pacing ----------------------------------------------------------
    def _wait_turn(self):
        with self.lock:
            now = time.time()
            if self.requests and self.long_pause_every and self.requests % self.long_pause_every == 0:
                pause = random.uniform(*self.long_pause)
                log(f'  pausing {pause:.0f}s after {self.requests} requests')
                self.pause_until = max(self.pause_until, now + pause)
            start = max(now, self.pause_until, self.next_slot)
            self.next_slot = start + random.uniform(self.min_delay, self.max_delay) * self.factor
            self.requests += 1
        while True:
            with self.lock:
                start = max(start, self.pause_until)   # another worker may have hit a 429 meanwhile
            delay = start - time.time()
            if delay <= 0:
                return
            time.sleep(min(delay, 5.0))

    def _success(self, latency):
        with self.lock:
            self.consecutive_errors = 0
            self.recent = (self.recent + [latency])[-50:]
            if len(self.latencies) < 30:
                self.latencies.append(latency)
                self.factor = max(1.0, self.factor * 0.97)
                return
            base = sorted(self.latencies)[len(self.latencies) // 2]
            if latency > max(3 * base, base + 6):
                self.factor = min(self.MAX_FACTOR, self.factor * 1.5)
                if time.time() - self.last_slow_log > 30:
                    self.last_slow_log = time.time()
                    log(f'  server slow ({latency:.1f}s, normal {base:.1f}s) - slowing down, x{self.factor:.1f}')
            else:
                self.factor = max(1.0, self.factor * 0.97)

    def _penalize(self, wait):
        with self.lock:
            self.factor = min(self.MAX_FACTOR, self.factor * 2)
            self.pause_until = max(self.pause_until, time.time() + wait)

    def stats(self):
        with self.lock:
            avg = sum(self.recent) / len(self.recent) if self.recent else 0.0
            return f'pace x{self.factor:.1f}, answer {avg:.1f}s'

    # -- transport -------------------------------------------------------
    def _drop_conn(self):
        conn = getattr(self.local, 'conn', None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
        self.local.conn = None

    def _request(self, url):
        for _hop in range(4):
            parts = urllib.parse.urlsplit(url)
            if parts.scheme != 'https' or not parts.netloc:
                return 0, '', None
            if getattr(self.local, 'conn', None) is None or getattr(self.local, 'host', '') != parts.netloc:
                self._drop_conn()
                self.local.conn = http.client.HTTPSConnection(parts.netloc, timeout=45)
                self.local.host = parts.netloc
            path = (parts.path or '/') + ('?' + parts.query if parts.query else '')
            try:
                self.local.conn.request('GET', path, headers={
                    'User-Agent': USER_AGENT,
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Accept-Encoding': 'gzip',
                    'Connection': 'keep-alive',
                })
                resp = self.local.conn.getresponse()
                raw = resp.read()
            except Exception:
                self._drop_conn()
                raise
            if (resp.getheader('Connection') or '').lower() == 'close':
                self._drop_conn()
            if resp.status in (301, 302, 303, 307, 308) and resp.getheader('Location'):
                url = urllib.parse.urljoin(url, resp.getheader('Location'))
                continue
            if resp.getheader('Content-Encoding') == 'gzip':
                raw = gzip.decompress(raw)
            return resp.status, raw.decode('utf-8', errors='replace'), resp.getheader('Retry-After')
        return 0, '', None

    def get(self, url, max_attempts=6):
        backoff = 30.0
        for attempt in range(1, max_attempts + 1):
            self._wait_turn()
            t0 = time.time()
            try:
                status, body, retry_after = self._request(url)
            except (http.client.HTTPException, OSError, TimeoutError, ValueError) as e:
                wait = backoff + random.uniform(0, 10)
                log(f'  network error on {url}: {e} - all workers wait {wait:.0f}s (attempt {attempt}/{max_attempts})')
                self._penalize(wait)
                backoff = min(backoff * 2, 900)
                continue
            if status == 200 or status in (404, 410):
                self._success(time.time() - t0)
                return status, body if status == 200 else ''
            if status in (403, 429) or status >= 500 or status == 0:
                wait = float(retry_after) if retry_after and retry_after.isdigit() else backoff
                wait += random.uniform(0, 10)
                log(f'  HTTP {status} on {url} - all workers wait {wait:.0f}s (attempt {attempt}/{max_attempts})')
                self._penalize(wait)
                backoff = min(backoff * 2, 900)
                continue
            return status, ''
        with self.lock:
            self.consecutive_errors += 1
        return 0, ''


def normalize_url(u):
    """Canonical form of a bestiary page url, or '' when it is not one."""
    u = html.unescape(u.strip()).split('#', 1)[0].split('?', 1)[0]
    if u.startswith('/'):
        u = SITE + u
    u = u.replace('http://', 'https://').replace('https://d20pfsrd.com', SITE)
    if not u.startswith(SITE + '/bestiary/') or any(p in u for p in SKIP_PATH_PARTS):
        return ''
    if re.search(r'\.(?:jpe?g|png|gif|webp|pdf|xml|zip)$', u, re.I) or '/feed' in u or '/page/' in u:
        return ''
    return u if u.endswith('/') else u + '/'


LINK_RE = re.compile(r'href=["\']([^"\']+)["\']', re.I)


def page_links(body):
    """Bestiary links found inside the article body of a page."""
    start = body.find('id="article-content"')
    end = body.find('article-edit-link', start if start >= 0 else 0)
    chunk = body[start:end] if start >= 0 and end > start else body
    out = []
    for href in LINK_RE.findall(chunk):
        u = normalize_url(href)
        if u:
            out.append(u)
    return out


def discover_urls(fetcher):
    """Every /bestiary/ page the sitemaps list. A sitemap that fails is
    skipped with a warning: the crawl also follows the links of every page, so
    nothing a sitemap misses is lost."""
    urls = []
    status, body = fetcher.get(SITEMAP_INDEX)
    maps = re.findall(r'<loc>([^<]+)</loc>', body) if status == 200 else []
    maps = [m for m in maps if 'posts-page' in m or 'posts-post' in m]
    for sm in maps:
        status, body = fetcher.get(sm)
        if status != 200:
            log(f'  ! sitemap {sm} answered {status}; link discovery will cover it')
            continue
        urls.extend(re.findall(r'<loc>([^<]+)</loc>', body))
        log(f'  sitemap {sm.rsplit("/", 1)[-1]}: {len(urls)} urls so far')
    result = {normalize_url(u) for u in urls}
    result.discard('')
    result.add(SITE + '/bestiary/')
    return sorted(result)


def crawl(args):
    """Breadth-first crawl: sitemap urls plus every bestiary link seen in a
    page. Resumable: cached pages are read from disk, not fetched."""
    global LOG_FILE
    os.makedirs(PAGES_DIR, exist_ok=True)
    LOG_FILE = os.path.join(CACHE_DIR, 'crawl.log')
    log(f'--- crawl started ({args.workers} connection(s), gap {args.min_delay}-{args.max_delay}s) ---')
    fetcher = PoliteFetcher(args.min_delay, args.max_delay)
    urls = load_json(URLS_FILE, None)
    if not urls or args.rediscover:
        log('Reading sitemaps ...')
        urls = sorted(set(urls or []) | set(discover_urls(fetcher)))
        atomic_write_json(URLS_FILE, urls, indent=0)
    known = set(urls)
    index = load_json(CACHE_INDEX, {})

    # Links of pages that are already cached (cheap, local).
    for u in list(urls):
        body = read_cached(u)
        if body:
            for link in page_links(body):
                if link not in known:
                    known.add(link)
                    urls.append(link)
    log(f'{len(urls)} bestiary urls known')

    def pending(u):
        if os.path.exists(cache_path(u)) and not args.refresh:
            return False
        return index.get(u, {}).get('status') not in (404, 410) or args.refresh

    queue = [u for u in urls if pending(u)]
    workers = max(1, min(int(getattr(args, 'workers', 1) or 1), MAX_WORKERS))
    log(f'{len(queue)} pages to fetch ({len(urls) - len(queue)} cached or gone), {workers} connection(s)')
    fetched = 0
    submitted = 0
    t0 = time.time()
    refreshed = set()
    stopped = False
    running = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        def fill():
            nonlocal submitted
            while queue and len(running) < workers and not stopped:
                if args.limit and submitted >= args.limit:
                    return
                url = queue.pop(0)
                if url in refreshed:
                    continue
                refreshed.add(url)
                running[pool.submit(fetcher.get, url)] = url
                submitted += 1

        fill()
        while running:
            done, _ = wait_futures(list(running), return_when=FIRST_COMPLETED)
            for fut in done:
                url = running.pop(fut)
                status, body = fut.result()
                fetched += 1
                index[url] = {'status': status, 'fetched': datetime.datetime.now().isoformat(timespec='seconds')}
                if status == 200 and body:
                    path = cache_path(url)
                    tmp = path + '.tmp'
                    with gzip.open(tmp, 'wb') as f:
                        f.write(body.encode('utf-8'))
                    os.replace(tmp, path)
                    for link in page_links(body):
                        if link not in known:
                            known.add(link)
                            urls.append(link)
                            queue.append(link)
                else:
                    log(f'  ! {status} {url}')
                if fetched % 25 == 0:
                    atomic_write_json(CACHE_INDEX, index)
                    atomic_write_json(URLS_FILE, sorted(known), indent=0)
                    rate = (time.time() - t0) / fetched
                    eta = datetime.timedelta(seconds=int(rate * (len(queue) + len(running))))
                    log(f'{fetched} fetched, {len(queue) + len(running)} queued, eta {eta} ({fetcher.stats()})')
                    write_status('crawling', fetched, fetched + len(queue) + len(running))
            if fetcher.consecutive_errors >= 5:
                stopped = True
            fill()
    if stopped:
        atomic_write_json(CACHE_INDEX, index)
        atomic_write_json(URLS_FILE, sorted(known), indent=0)
        write_status('stopped', fetched, fetched + len(queue), {'reason': 'too many consecutive errors'})
        raise SystemExit('Stopping: 5 pages in a row failed. The site may be rate limiting; '
                         'run crawl again later, it resumes where it stopped.')
    atomic_write_json(CACHE_INDEX, index)
    atomic_write_json(URLS_FILE, sorted(known), indent=0)
    write_status('crawled' if not queue else 'paused', fetched, fetched + len(queue))
    log(f'Crawl finished: {fetched} fetched, {len(queue)} still queued.')


def _slug(u):
    return u.rstrip('/').rsplit('/', 1)[-1].lower()


def recover(args):
    """Second look at dead links (HTTP 404) whose page is not cached under
    another address. Many were moved ("cat-great/lion/" -> "felines/cat-great/
    lion/"): each is requested once more (redirects are followed), then its
    slug is looked up through the WordPress REST API, which knows the page's
    current address. Found pages are added to urls.json and downloaded by a
    normal crawl afterwards. One connection, slower pacing; stops at the first
    sign of rate limiting."""
    global LOG_FILE
    os.makedirs(PAGES_DIR, exist_ok=True)
    LOG_FILE = os.path.join(CACHE_DIR, 'crawl.log')
    fetcher = PoliteFetcher(max(args.min_delay, 0.9), max(args.max_delay, 1.8))
    urls = load_json(URLS_FILE, [])
    index = load_json(CACHE_INDEX, {})
    known = set(urls)
    ok_slugs = {_slug(u) for u, e in index.items() if e.get('status') == 200}
    dead = [u for u, e in index.items() if e.get('status') in (404, 410)
            and _slug(u) not in ok_slugs and not e.get('recover_checked')]
    log(f'--- recover: {len(dead)} dead links not found under another address ---')

    def once(url):
        fetcher._wait_turn()
        t0 = time.time()
        try:
            status, body, retry = fetcher._request(url)
        except (http.client.HTTPException, OSError, TimeoutError, ValueError) as e:
            log(f'  network error on {url}: {e}')
            return -1, ''
        if status in (403, 429) or status >= 500 or status == 0:
            log(f'  HTTP {status} on {url} (Retry-After {retry}) - recover stops, run it again later')
            return -1, ''
        fetcher._success(time.time() - t0)
        return status, body

    found, revived, stopped = [], 0, False
    rest_ok = None
    for n, u in enumerate(dead, 1):
        status, body = once(u)
        if status == -1:
            stopped = True
            break
        if status == 200 and body:
            path = cache_path(u)
            with gzip.open(path + '.tmp', 'wb') as f:
                f.write(body.encode('utf-8'))
            os.replace(path + '.tmp', path)
            index[u] = {'status': 200, 'fetched': datetime.datetime.now().isoformat(timespec='seconds')}
            revived += 1
            log(f'  second request answered: {u}')
            for link in page_links(body):
                if link not in known:
                    known.add(link)
                    urls.append(link)
            continue
        if rest_ok is not False:
            hits = []
            for kind in ('pages', 'posts'):
                st, js = once(f'{SITE}/wp-json/wp/v2/{kind}?slug={urllib.parse.quote(_slug(u))}&_fields=link')
                if st == -1:
                    stopped = True
                    break
                if st != 200:
                    rest_ok = False if rest_ok is None else rest_ok
                    break
                rest_ok = True
                try:
                    items = json.loads(js)
                except ValueError:
                    items = []
                hits = [normalize_url(it.get('link', '')) for it in items if isinstance(it, dict)]
                hits = [h for h in hits if h]
                if hits:
                    break
            if stopped:
                break
            for h in hits:
                if h not in known and index.get(h, {}).get('status') != 200:
                    known.add(h)
                    urls.append(h)
                    found.append(h)
                    log(f'  moved: {u} -> {h}')
        index.setdefault(u, {})['recover_checked'] = datetime.datetime.now().isoformat(timespec='seconds')
        if n % 25 == 0:
            atomic_write_json(CACHE_INDEX, index)
            atomic_write_json(URLS_FILE, sorted(known), indent=0)
            log(f'  recover: {n}/{len(dead)} checked, {revived} answered on a second request, {len(found)} new addresses')
    atomic_write_json(CACHE_INDEX, index)
    atomic_write_json(URLS_FILE, sorted(known), indent=0)
    if rest_ok is False:
        log('  WordPress REST API not available: only second requests were made')
    log(f'Recover finished: {revived} pages answered on a second request, {len(found)} moved pages found'
        + (' (stopped early, run again later)' if stopped else ''))
    return found, stopped


# --------------------------------------------------------------------------
# Stage 2: parse
# --------------------------------------------------------------------------
#
# A page is first flattened into "lines": (kind, text). kind tells where the
# line came from ('title' = p.title, 'desc' = p.description, 'divider' =
# p.divider, 'h1'..'h6', 'th' = table header row, '' = anything else). The
# text keeps bold and italic as control characters so labels can be told
# from values without trusting the page's block structure:
#
#   B_ON/B_OFF   <b>, <strong>        I_ON/I_OFF   <i>, <em>
#
# Everything after that works on lines, so a stat block inside a <table>, a
# <div class="statblock">, plain <p> runs or <br>-separated text all parse
# the same way.

B_ON, B_OFF, I_ON, I_OFF = '\x02', '\x03', '\x05', '\x06'
MARKS_RE = re.compile('[\x02\x03\x05\x06]')
BLOCK_TAGS = {'p', 'div', 'br', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead',
              'tbody', 'ul', 'ol', 'blockquote', 'hr', 'section', 'dd', 'dt', 'dl', 'pre', 'center'}
SKIP_TAGS = {'script', 'style', 'noscript', 'iframe', 'form', 'button', 'select', 'svg', 'nav'}
SKIP_CLASSES = ('toc_container', 'ogn-childpages', 'product-right', 'shopify', 'breadcrumbs',
                'ogn-npa', 'adbox', 'sharedaddy', 'nitropay')
VOID_TAGS = {'br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'source', 'col', 'area'}


class PageFlattener(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.lines = []
        self.cur = ''
        self.kind = ''
        self.skip_stack = []     # open tags inside a skipped element

    def flush(self):
        text = re.sub(r'[ \t\r\n\xa0​]+', ' ', self.cur).strip()
        if MARKS_RE.sub('', text).strip():
            self.lines.append((self.kind, text))
        self.cur = ''
        self.kind = ''

    def handle_starttag(self, tag, attrs):
        if tag in VOID_TAGS:
            self.handle_startendtag(tag, attrs)
            return
        a = dict(attrs)
        cls = (a.get('class') or '') + ' ' + (a.get('id') or '')
        if self.skip_stack:
            self.skip_stack.append(tag)
            return
        if tag in SKIP_TAGS or (tag in ('div', 'ul', 'p', 'span', 'ins', 'section')
                                and any(c in cls for c in SKIP_CLASSES)):
            self.flush()
            self.skip_stack.append(tag)
            return
        if tag in BLOCK_TAGS:
            self.flush()
        classes = cls.split()
        if tag == 'p' and 'divider' in classes:
            self.kind = 'divider'
        elif tag == 'p' and 'title' in classes:
            self.kind = 'title'
        elif tag == 'p' and 'description' in classes:
            self.kind = 'desc'
        elif tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self.kind = tag
        elif tag == 'th' and not self.kind:
            self.kind = 'th'
        if tag in ('b', 'strong'):
            self.cur += B_ON
        elif tag in ('i', 'em'):
            self.cur += I_ON
        elif tag in ('td', 'th'):
            self.cur += ' | '
        elif tag == 'sup':
            self.cur += ' '

    def handle_startendtag(self, tag, attrs):
        if self.skip_stack:
            return
        if tag in ('br', 'hr'):
            kind = self.kind
            self.flush()
            if kind == 'desc':
                self.kind = kind

    def handle_endtag(self, tag):
        if tag in VOID_TAGS:
            return
        if self.skip_stack:
            if tag in self.skip_stack:
                while self.skip_stack and self.skip_stack.pop() != tag:
                    pass
            return
        if tag in ('b', 'strong'):
            self.cur += B_OFF
        elif tag in ('i', 'em'):
            self.cur += I_OFF
        if tag in BLOCK_TAGS:
            self.flush()

    def handle_data(self, data):
        if not self.skip_stack:
            self.cur += data


def article_html(body):
    start = body.find('id="article-content"')
    if start < 0:
        return ''
    h1 = body.find('<h1', start)
    end = body.find('article-edit-link', start)
    if end < 0:
        end = len(body)
    return body[h1 if 0 <= h1 < end else start:end]


def page_h1(body):
    m = re.search(r'<h1[^>]*>(.*?)</h1>', article_html(body), re.S)
    return plain(normalize_text(html.unescape(re.sub(r'<[^>]+>', '', m.group(1))))) if m else ''


MOJIBAKE = {'â€"': '—', 'â€”': '—', 'â€“': '-', 'â€™': "'", 'â€˜': "'", 'â€œ': '"', 'â€\x9d': '"', 'Â ': ' '}


def normalize_text(t):
    for bad, good in MOJIBAKE.items():                      # UTF-8 read as cp1252 on the site
        t = t.replace(bad, good)
    t = (t.replace('–', '-').replace('−', '-').replace('‑', '-').replace('‐', '-')
         .replace('‘', "'").replace('’', "'").replace('ʼ', "'")
         .replace('“', '"').replace('”', '"').replace('×', 'x')
         .replace('…', '...').replace('�', '-').replace('­', ''))
    t = re.sub(B_OFF + r'(\s*)' + B_ON, r'\1', t)          # <b>Base</b> <b>Atk</b>
    t = re.sub(I_OFF + r'(\s*)' + I_ON, r'\1', t)
    return t


def flatten(body):
    p = PageFlattener()
    try:
        p.feed(article_html(body))
        p.close()
    except Exception:
        pass
    p.flush()
    lines = [(k, normalize_text(t)) for k, t in p.lines]
    # Repair bold runs broken by a <br> inside <b>: "...\x02" + "Init\x03 +7".
    fixed = []
    carry = False
    for k, t in lines:
        if carry:
            t = B_ON + t
        carry = False
        stripped = t.rstrip()
        if stripped.endswith(B_ON):
            t = stripped[:-1]
            carry = True
        first_on, first_off = t.find(B_ON), t.find(B_OFF)
        if first_off >= 0 and (first_on < 0 or first_off < first_on):
            t = B_ON + t
        if MARKS_RE.sub('', t).strip():
            fixed.append((k, t))
    # A line break inside parentheses: "swallow whole (2d6+12 acid, AC 24," + "<b>hp</b> 40)".
    # The tail closes the bracket and is short: glue it back, without its bold label.
    joined = []
    for k, t in fixed:
        if joined and k == joined[-1][0] == '':
            prev = plain(joined[-1][1])
            cur = plain(t)
            head = cur.split(')', 1)[0]
            if prev.count('(') > prev.count(')') and ')' in cur and '(' not in head and len(head) <= 40:
                joined[-1] = (k, joined[-1][1].rstrip() + ' ' + MARKS_RE.sub('', t).strip())
                continue
        joined.append((k, t))
    # "STATISTICS Str 10, Dex 21" - section name glued to the first line of the section.
    split_lines = []
    size_re = '|'.join(SIZES)
    for k, t in joined:
        m = re.match(r'^\s*' + B_ON + r'?\s*(DEFENSE|OFFENSE|TACTICS|STATISTICS|SPECIAL ABILITIES|ECOLOGY)\s*'
                     + B_OFF + r'?\s+(?=\S)', t)
        if k == '' and m and len(MARKS_RE.sub('', t[m.end():]).strip()) > 2:
            split_lines.append(('divider', m.group(1)))
            split_lines.append(('', t[m.end():]))
            continue
        # "N Huge" + "animal": the type line broken in two.
        if split_lines and k == '' and split_lines[-1][0] == '':
            prev = plain(split_lines[-1][1])
            if re.fullmatch(r'(?:[A-Z]{1,2}|Any[\w ]*|(?:Lawful|Chaotic|Neutral)[\w ]*)\s+(?:' + size_re + r')', prev) \
                    and any(plain(t).lower().startswith(ty) for ty in TYPES):
                split_lines[-1] = ('', split_lines[-1][1] + ' ' + t)
                continue
        split_lines.append((k, t))
    joined = split_lines
    # "Wererat (Hybrid Form)" + "CR 2": a title whose CR sits on the next line.
    merged = []
    for k, t in joined:
        pt = plain(t)
        if merged and re.fullmatch(r'CR\s*(?:\d+\s*/\s*\d+|\d+|[-—]+)(?:\s*/\s*MR\s*\d+)?', pt):
            prev_k, prev_t = merged[-1]
            pp = plain(prev_t)
            if pp and len(pp) <= 80 and not re.search(r'\bCR\b', pp) and not match_label(pp)[0] \
                    and not pp.endswith(('.', ':')):
                merged[-1] = ('title' if prev_k in ('', 'title', 'h2', 'h3', 'h4', 'h5', 'h6', 'desc') else prev_k,
                              prev_t + ' ' + pt)
                continue
        if merged and pt and pt == plain(merged[-1][1]) and re.search(r'\bCR\s*\S+$', pt):
            continue                         # the same title printed twice
        merged.append((k, t))
    joined = merged
    # "<b>Defense</b> DR 5/slashing" (Tome of Horrors pages): the real label follows.
    return [(k, re.sub(B_ON + r'Defense' + B_OFF + r'\s*(DR|SR|Immune|Resist|Defensive Abilities)\b',
                       B_ON + r'\1' + B_OFF, t)) for k, t in joined]


def plain(t):
    t = MARKS_RE.sub('', t)
    t = re.sub(r'^\s*\|\s*', '', t)
    t = re.sub(r'\s*\|\s*$', '', t)
    t = re.sub(r'\s+', ' ', t).strip()
    t = re.sub(r'\s+([,;:.)])', r'\1', t)
    t = re.sub(r'([(])\s+', r'\1', t)
    return t


def clean_value(v):
    return plain(v).strip(' ;,')


# --- reference vocabulary ---------------------------------------------------

SIZES = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal']
TYPES = ['aberration', 'animal', 'construct', 'dragon', 'fey', 'humanoid', 'magical beast',
         'monstrous humanoid', 'ooze', 'outsider', 'plant', 'undead', 'vermin']
ALIGNS = ['LG', 'NG', 'CG', 'LN', 'N', 'CN', 'LE', 'NE', 'CE']
ALIGN_WORDS = {
    'lawful good': 'LG', 'neutral good': 'NG', 'chaotic good': 'CG', 'lawful neutral': 'LN',
    'true neutral': 'N', 'chaotic neutral': 'CN', 'lawful evil': 'LE',
    'neutral evil': 'NE', 'chaotic evil': 'CE', 'neutral': 'N',
}
CR_FRACTIONS = {'1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5}
CR_XP_TABLE = {
    '1/8': '50', '1/6': '65', '1/4': '100', '1/3': '135', '1/2': '200', '1': '400', '2': '600',
    '3': '800', '4': '1200', '5': '1600', '6': '2400', '7': '3200', '8': '4800', '9': '6400',
    '10': '9600', '11': '12800', '12': '19200', '13': '25600', '14': '38400', '15': '51200',
    '16': '76800', '17': '102400', '18': '153600', '19': '204800', '20': '307200',
    '21': '409600', '22': '614400', '23': '819200', '24': '1228800', '25': '1638400',
    '26': '2457600', '27': '3276800', '28': '4915200', '29': '6553600', '30': '9830400',
    '31': '13107200', '32': '19660800', '33': '26214400', '34': '39321600', '35': '52428800',
    '36': '78643200', '37': '104857600', '38': '157286400', '39': '209715200', '40': '314572800',
}
CLASS_NAMES = [
    'unchained barbarian', 'unchained monk', 'unchained rogue', 'unchained summoner',
    'arcane archer', 'arcane trickster', 'dragon disciple', 'eldritch knight', 'mystic theurge',
    'pathfinder chronicler', 'hellknight signifer', 'red mantis assassin', 'stalwart defender',
    'master spy', 'nature warden', 'holy vindicator', 'battle herald', 'horizon walker',
    'big game hunter', 'evangelist', 'exalted', 'sentinel', 'hellknight', 'shadowdancer',
    'loremaster', 'duelist', 'assassin',
    'alchemist', 'antipaladin', 'arcanist', 'barbarian', 'bard', 'bloodrager', 'brawler', 'cavalier',
    'cleric', 'druid', 'fighter', 'gunslinger', 'hunter', 'inquisitor', 'investigator', 'kineticist',
    'magus', 'medium', 'mesmerist', 'monk', 'ninja', 'occultist', 'oracle', 'paladin', 'psychic',
    'ranger', 'rogue', 'samurai', 'shaman', 'shifter', 'skald', 'slayer', 'sorcerer', 'spiritualist',
    'summoner', 'swashbuckler', 'vigilante', 'warpriest', 'witch', 'wizard', 'adept', 'aristocrat',
    'commoner', 'expert', 'warrior', 'psion', 'soulknife', 'wilder', 'vitalist', 'aegis', 'cryptic',
    'dread', 'marksman', 'tactician', 'necromancer', 'illusionist', 'conjurer', 'evoker',
    'enchanter', 'abjurer', 'diviner', 'transmuter',
]

# canonical label -> aliases (matched case-insensitively at a word boundary)
LABELS = {
    'XP': ['XP'],
    'Init': ['Init', 'Initiative'],
    'Senses': ['Senses', 'Sense'],
    'Perception': ['Perception'],
    'Aura': ['Aura', 'Auras'],
    'AC': ['AC', 'Armor Class'],
    'hp': ['hp', 'Hit Points'],
    'Fort': ['Fort', 'Fortitude'],
    'Ref': ['Ref', 'Reflex'],
    'Will': ['Will'],
    'Saves': ['Saves', 'Saving Throws'],
    'Defensive Abilities': ['Defensive Abilities', 'Defensive Ability', 'Defenses'],
    'DR': ['DR', 'Damage Reduction'],
    'Immune': ['Immune', 'Immunities', 'Immunity', 'Immunes'],
    'Resist': ['Resist', 'Resistance', 'Resistances', 'Energy Resistance'],
    'SR': ['SR', 'Spell Resistance'],
    'Weaknesses': ['Weaknesses', 'Weakness', 'Vulnerabilities', 'Vulnerability'],
    'Speed': ['Speed', 'Spd', 'SSpeed', 'Spped'],
    'Melee': ['Melee'],
    'Ranged': ['Ranged'],
    'Space': ['Space'],
    'Reach': ['Reach'],
    'Special Attacks': ['Special Attacks', 'Special Attack', 'Atk Options'],
    'Str': ['Str', 'Strength'],
    'Dex': ['Dex', 'Dexterity'],
    'Con': ['Con', 'Constitution'],
    'Int': ['Int', 'Intelligence'],
    'Wis': ['Wis', 'Wisdom'],
    'Cha': ['Cha', 'Charisma'],
    'Base Atk': ['Base Atk', 'Base Attack', 'BAB', 'Base Attack Bonus'],
    'CMB': ['CMB'],
    'CMD': ['CMD'],
    'Feats': ['Feats', 'Feat'],
    'Skills': ['Skills', 'Skill'],
    'Racial Modifiers': ['Racial Modifiers', 'Racial Modifier', 'Racial Mods'],
    'Languages': ['Languages', 'Language'],
    'SQ': ['SQ', 'Special Qualities', 'Special Quality'],
    'Combat Gear': ['Combat Gear'],
    'Other Gear': ['Other Gear', 'Gear', 'Possessions', 'Equipment'],
    'Environment': ['Environment', 'Climate/Terrain'],
    'Organization': ['Organization'],
    'Treasure': ['Treasure'],
    'Advancement': ['Advancement', 'Level Adjustment'],
    'Before Combat': ['Before Combat'],
    'During Combat': ['During Combat'],
    'Morale': ['Morale'],
    'Base Statistics': ['Base Statistics'],
    'Source': ['Source', 'Sources'],
}
ALIAS_TO_LABEL = {}
for _canon, _aliases in LABELS.items():
    for _a in _aliases:
        ALIAS_TO_LABEL[_a.lower()] = _canon
ALIASES_BY_LENGTH = sorted(ALIAS_TO_LABEL, key=len, reverse=True)

SPELL_HEADER_RE = re.compile(
    r"^(?P<label>(?:[A-Za-z'()\-]+\s+){0,5}?"
    r"(?:Spell[- ]?Li\w*ke Abilit(?:y|ies)|Spells Known|Spells Prepared|"
    r"Extracts Prepared|Extracts Known|Formulae Prepared|Psychic Magic|"
    r"Spells|Spellcasting|Wild Talents(?: Known)?|Hexes|Mythic Spell-Like Abilities|Psi-Like Abilities|"
    r"Powers Known|Psionic Powers|Pact Magic|Constellation Aspects?|Spheres? Known|Talents))"
    r"\s*(?P<rest>(?:\(|:|CL\b|$).*)$", re.I)
SPELL_ENTRY_RE = re.compile(
    r"^(?:at[ -]will|constant|\d+x?\s*/\s*(?:day|week|month|year|hour|round|minute)|\d+(?:st|nd|rd|th)\b|0\b|"
    r"\d+\s+PE\b|D\b|M\b|S\b|\*|domains?\b|bloodline|opposition|prohibited|patron|mystery|"
    r"spirit\b|school\b|psychic discipline|implements?\b|curse\b|inquisition|blessings?\b|"
    r"focus\b|(?:once|twice|thrice)\b|unlimited)",
    re.I)
TITLE_RE = re.compile(
    r'^(?P<name>.+?)\s*[-:,]?\s+CR\s*(?P<cr>\d+\s*/\s*\d+|\d+|[-—]+|varies|special)'
    r'(?:\s*/\s*MR\s*(?P<mr>\d+))?\s*$', re.I)
SECTION_NAMES = {
    'defense': 'defense', 'defence': 'defense', 'offense': 'offense', 'offence': 'offense',
    'tactics': 'tactics', 'statistics': 'statistics', 'special abilities': 'special',
    'ecology': 'ecology', 'about': 'ecology', 'habitat & society': 'ecology',
    'habitat and society': 'ecology', 'mythic abilities': 'special', 'special ability': 'special',
}


def section_of(kind, text):
    p = plain(text).lower().strip(' :')
    if p in SECTION_NAMES and (kind in ('divider', 'h2', 'h3', 'h4', 'h5', 'h6') or plain(text).isupper()
                               or MARKS_RE.sub('', text).strip().startswith(p.title()[:1])):
        return SECTION_NAMES[p]
    if kind == 'divider':
        for k, v in SECTION_NAMES.items():
            if p.startswith(k):
                return v
        return 'other:' + p
    return None


def match_label(text):
    """(canonical_label, rest) when text starts with a known label."""
    low = text.lower()
    for alias in ALIASES_BY_LENGTH:
        if low.startswith(alias):
            nxt = low[len(alias):len(alias) + 1]
            if nxt == '' or nxt in ' :.+-0123456789(—':
                rest = text[len(alias):]
                if alias in ('str', 'dex', 'con', 'int', 'wis', 'cha') and rest.strip() and not re.match(r'^\s*:?\s*(?:[-—]|\d)', rest):
                    continue
                return ALIAS_TO_LABEL[alias], rest.lstrip(' :')
    return None, text


def split_top(text, sep):
    """Split on sep outside (), []."""
    out, depth, cur = [], 0, ''
    for ch in text:
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth = max(0, depth - 1)
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return [o for o in out if o.strip()]


CLASS_LINE_HINT = re.compile(r'^(?:Male|Female)\b|\b(?:XP|Init)\b')


def tokenize(text, bold_mode):
    """Split a stat block line into [(label|None, value)].

    bold_mode: labels count only where the site bolded them (d20pfsrd bolds
    every label). Without bold markup labels are taken at the line start and
    after a top-level ';'."""
    fields = []
    if bold_mode and B_ON in text:
        pos = 0
        current_label, current = None, ''
        for m in re.finditer(B_ON + '(.*?)(?:' + B_OFF + '|$)', text):
            inner = re.sub(r'\s*[*:]+$', '', plain(m.group(1)))      # "AC*", "AC:" in bold
            label, rest = match_label(inner)
            before = plain(current + text[pos:m.start()])
            if label and before.count('(') > before.count(')') and not before.rstrip().endswith(';'):
                label = None                 # "split (piercing and slashing, 10 <b>hp</b>)"
            if label and len(inner) - len(rest) <= 40:
                current += text[pos:m.start()]
                if current_label or clean_value(current):
                    fields.append((current_label, current))
                current_label, current = label, rest + ' '
            else:
                current += text[pos:m.end()]
            pos = m.end()
        current += text[pos:]
        if current_label or clean_value(current):
            fields.append((current_label, current))
    else:
        for seg in split_top(plain(text), ';'):
            label, rest = match_label(seg.strip())
            if label:
                fields.append((label, rest))
            elif fields:
                fields[-1] = (fields[-1][0], fields[-1][1] + '; ' + seg)
            else:
                fields.append((None, seg))
    # "Fort +1, Ref +2, Will +0" / "Str 10, Dex 11, ..." that were not split
    out = []
    for label, value in fields:
        if label in ('Defensive Abilities', 'Immune', 'Resist', 'DR'):
            # unbolded "swarm traits, Immune weapon damage" / "ferocity, DR 10/adamantine"
            v = plain(value)
            parts = re.split(r'(?:[,;.]\s*|\s+)(?=(?:Immune|Immunities|DR|SR|Resist|Weakness(?:es)?|Vulnerabilit(?:y|ies))\b'
                             r'\s*(?:[a-z0-9]|to\b))', v)
            parts = [x for x in parts if x.strip()]
            if len(parts) > 1:
                out.append((label, parts[0]))
                for p in parts[1:]:
                    l2, r2 = match_label(p)
                    out.append((l2, r2) if l2 else (label, p))
                continue
        if label in ('Fort', 'Ref', 'Will', 'hp', 'Str', 'Dex', 'Con', 'Int', 'Wis', 'Base Atk', 'CMB', 'Init', 'Senses'):
            v = plain(value)
            if label in ('hp', 'Will'):
                look = r'(?i:Fort|Fortitude|Ref|Reflex|Will)\b\s*:?\s*[-+\d—]|(?:DR|SR)\s+\d'
            else:
                look = r'(?:Ref|Reflex|Will|Dex|Con|Int|Wis|Cha|CMB|CMD)\b\s*:?\s*[-+\d—]'
            parts = re.split(r'(?:[,;.]\s*|\s+)(?=' + look + r')'
                             r'|[,;]\s*(?=(?:Senses|Perception|Aura)\b)'
                             + (r'|\s+(?=(?:Senses|Aura)\b)' if label == 'Init' else ''), v)
            if len(parts) > 1:
                out.append((label, parts[0]))
                for p in parts[1:]:
                    l2, r2 = match_label(p)
                    out.append((l2, r2 if l2 else p))
                continue
        out.append((label, value))
    resplit = []
    for label, v in out:
        segs = split_top(plain(v), ';') if ';' in v else [v]
        cur_label, cur = label, segs[0] if segs else ''
        for seg in segs[1:]:
            l2, r2 = match_label(seg.strip())
            if l2 and l2 != 'Perception' or (l2 == 'Perception' and cur_label == 'Senses'):
                resplit.append((cur_label, cur))
                cur_label, cur = l2, r2
            else:
                cur += ';' + seg
        resplit.append((cur_label, cur))
    out = resplit
    result = []
    for label, v in out:
        v = clean_value(v)
        if label:
            v = re.sub(r'^[:*]+\s*', '', v)     # "AC: 21", "AC* 29"
        if not label:
            l2, r2 = match_label(v)
            if l2:
                label, v = l2, r2
        elif label in ('AC', 'hp', 'Init', 'Speed', 'CMB', 'CMD', 'XP', 'Feats', 'Skills', 'Languages', 'SQ'):
            dup = re.match(r'^' + re.escape(label) + r'\s*:?\s+(?=\S)', v, re.I)
            if dup:
                v = v[dup.end():]
        result.append((label, v))
    return result


def num_str(v):
    """'+7,' -> '+7'; '- 1' -> '-1'; '—' -> '-'."""
    v = clean_value(v)
    m = re.match(r'^([+-]?\s*\d+)', v)
    if m:
        return m.group(1).replace(' ', '')
    if re.match(r'^[-—]', v):
        return '-'
    return v


def format_cr(raw):
    raw = re.sub(r'\s+', '', raw or '')
    if raw in CR_FRACTIONS:
        return raw
    if re.fullmatch(r'\d+', raw):
        return str(int(raw))
    return ''


# --- stat block parsing -----------------------------------------------------

def find_blocks(lines):
    """Indices of lines that start a creature stat block."""
    starts = []
    for i, (kind, text) in enumerate(lines):
        p = plain(text)
        if len(p) > 140 or re.match(r'^cr\b', p, re.I):
            continue
        m = TITLE_RE.match(p)
        if not m:
            continue
        # A real stat block has an XP/Init line and an AC/hp line soon after.
        window = [plain(t).lower() for _, t in lines[i + 1:i + 18]]
        has_head = any(w.startswith(('xp', 'init')) or re.search(r'\binit(?:iative)?\s*:?\s*[+-]?\d', w) for w in window)
        has_def = any(re.match(r'^(?:ac\b|armor class|hp\b|hit points)', w) for w in window)
        if has_head and has_def:
            starts.append(i)
    return starts


def mark_untitled_forms(lines):
    """Give a CR to second stat blocks whose title has none.

    "Werebat (Hybrid Form)", "Spriggan (enlarged)" after a titled block get the CR
    of their XP line (or of the block before); "Commander's Warhorse / Horse animal
    companion" gets "CR -" so it is skipped like other companion blocks instead of
    mixing its numbers into its owner's."""
    out = list(lines)
    last_cr = None
    for i, (k, t) in enumerate(out):
        p = plain(t)
        tm = TITLE_RE.match(p) if len(p) <= 140 else None
        if tm:
            last_cr = tm.group('cr')
            continue
        if last_cr is None or not p or len(p) > 60 or k == 'divider' or section_of(k, t):
            continue
        if re.search(r'\bCR\b', p) or p.endswith(('.', ':', ',', ';')) or match_label(p)[0]:
            continue
        if is_class_line(p) or parse_type_line(p):
            continue
        prev = [plain(x) for _, x in out[max(0, i - 2):i]]
        if any(TITLE_RE.match(x) or re.match(r'^XP\b', x) for x in prev):
            continue
        win = [plain(x) for _, x in out[i + 1:i + 6]]
        if any(len(w) <= 140 and TITLE_RE.match(w) for w in win[:2]):
            continue     # a heading right above the real title line
        xp = next((w for w in win if re.match(r'^XP\b', w)), None)
        typ = any(parse_type_line(w) for w in win[:4])
        init = any(re.match(r'^Init(?:iative)?\b', w) for w in win)
        if not (init and (xp or typ)):
            continue
        ahead = [plain(x) for _, x in out[i + 1:i + 16]]
        if not any(re.match(r'^(?:AC|hp)\b', w) or w.upper() == 'DEFENSE' for w in ahead):
            continue
        if re.search(r'\b(?:companion|familiar|mount|eidolon|cohort|steed)\b', ' '.join([p] + win[:3]), re.I) \
                or (not xp and not re.search(r'\b(?:form|shape|enlarged|reduced|aspect|phase)\b', p, re.I)) \
                or re.search(r'\((?:Su|Ex|Sp)\)\s*$', p):
            cr = '—'     # companion / familiar / ability-made creature: split off and skip
        else:
            cr = None
            if xp:
                n = re.sub(r'\D', '', xp.split('(')[0])
                cr = next((c for c, v in CR_XP_TABLE.items() if v == n), None)
            cr = cr or last_cr
        out[i] = ('title', t + ' CR ' + cr)
    return out


TYPE_ALIASES = {'elemental': 'outsider'}      # Tome of Horrors "Large elemental (...)"


def parse_type_line(p):
    """'CG Large outsider (azata, chaotic)' -> dict or None."""
    p = re.sub(r'\b(swarm|troop) of (?:(?:' + '|'.join(SIZES) + r')\s+)?', '', p, flags=re.I)  # "Large swarm of Diminutive vermin"
    p = re.sub(r'\b(humanoid|aberration|animal|construct|dragon|outsider|plant|vermin|beast|elemental)s\b', r'\1', p, flags=re.I)
    if re.search(r'\belemental\b', p, re.I) and not re.search(
            r'\b(?:' + '|'.join(TYPES) + r')\b', re.sub(r'\([^)]*\)', '', p), re.I):
        if re.search(r'\belemental\s*\(', p, re.I):
            p = re.sub(r'\belemental(?=\s*\()', 'outsider', p, count=1, flags=re.I)
        else:
            p = re.sub(r'\belemental\b', 'outsider (elemental)', p, count=1, flags=re.I)
    m = re.match(r'^(?P<align>.*?)\s*\b(?P<size>' + '|'.join(SIZES) + r')\b\s+(?P<rest>.+)$', p, re.I)
    if not m:
        # no size word: "N humanoid (human)", "NG undead (incorporeal)", "True Neutral construct"
        m2 = re.match(r'^(?P<align>(?:[LNC][GNE]?|N|Any[\w ]*|(?:Lawful|Chaotic|Neutral|True)[\w ]*?))\s+'
                      r'(?P<rest>(?:' + '|'.join(TYPES) + r')\b.*)$', p, re.I)
        if not m2:
            return None
        res = parse_type_line(m2.group('align') + ' Medium ' + m2.group('rest'))
        if res:
            res['size'] = ''
        return res
    if len(m.group('align')) > 60:
        return None
    rest = m.group('rest').strip()
    tm = None
    # Template words may sit between size and type: "Large mighty humanoid",
    # "Medium advanced construct", "Gargantuan unique dragon".
    words = rest.split()
    for skip in range(0, 3):
        cand = ' '.join(words[skip:])
        for t in sorted(TYPES, key=len, reverse=True):
            if cand.lower().startswith(t) and (len(cand) == len(t) or not cand[len(t)].isalpha()):
                tm = t
                break
        if tm:
            rest = cand
            break
        if skip < len(words) and (not re.fullmatch(r"[A-Za-z'\-]+", words[skip]) or '(' in words[skip]):
            break
    if not tm:
        return None
    after = rest[len(tm):].strip()
    # a description sentence that happens to contain "small animal" / "Large as a dragon"
    if re.match(r"^(?:This|These|The|A|An|You|Its|It|Falling|Clever|Once|When|With)\b", m.group('align').strip()):
        return None
    if p.rstrip().endswith('.') and len(re.sub(r'\([^)]*\)', '', after).split()) > 4:
        return None
    subs = []
    sm = re.match(r'^\((.*)\)', after)
    if sm:
        subs = [s.strip() for s in split_top(sm.group(1), ',') if s.strip()]
        after = after[sm.end():].strip()
    return {'align_raw': m.group('align').strip(' ,'), 'size': m.group('size').capitalize(),
            'type': tm, 'subtypes': subs, 'tail': after}


def normalize_alignment(raw):
    a = raw.strip()
    if not a:
        return ''
    if a.lower().startswith('any'):
        return 'Any' if a.lower() in ('any', 'any alignment') else a[0].upper() + a[1:]
    a2 = re.sub(r'^(?:always|usually|often|typically|mostly|generally)\s+', '', a, flags=re.I)
    up = a2.upper()
    if up in ALIGNS:
        return up
    low = a2.lower()
    if low in ALIGN_WORDS:
        return ALIGN_WORDS[low]
    codes = re.findall(r'\b(LG|NG|CG|LN|N|CN|LE|NE|CE)\b', a2)
    if codes:
        codes = list(dict.fromkeys(codes))
        return codes[0] if len(codes) == 1 else ' or '.join(codes)
    for w, c in ALIGN_WORDS.items():
        if w in low:
            return c
    return a


def parse_class_line(p):
    """'Female half-orc ranger 4/rogue 2' -> race, [(class, level, archetype)]."""
    parts = [x.strip() for x in re.split(r'\s*/\s*(?=[A-Za-z])', p) if x.strip()]
    classes, race = [], ''
    for idx, part in enumerate(parts):
        part = re.sub(r'\s*\((?:CR|level)[^)]*\)\s*$', '', part, flags=re.I)
        m = re.match(r'^(?P<words>[A-Za-z][A-Za-z\'\- ]*?)\s*(?P<arch>\([^)]*\))?\s+(?P<lvl>\d+)\s*$', part)
        if not m:
            return '', []
        words = m.group('words').strip()
        low = words.lower()
        cls_name = None
        for cn in CLASS_NAMES:
            if low == cn or low.endswith(' ' + cn):
                cls_name = cn
                break
        if not cls_name:
            cls_name = low.split()[-1]
        pre = words[:len(words) - len(cls_name)].strip()
        if idx == 0:
            race = re.sub(r'^(?:male|female|advanced|young|old)\s+', '', pre, flags=re.I).strip()
            race = re.sub(r'^(?:male|female)\s+', '', race, flags=re.I).strip()
        classes.append((cls_name, m.group('lvl'), (m.group('arch') or '').strip('() ')))
    return race, classes


def is_class_line(p):
    if parse_type_line(p):
        return False
    if not re.search(r'\d+\s*(?:\([^)]*\))?\s*$', p) or len(p) > 140:
        return False
    race, classes = parse_class_line(p)
    return bool(classes) and any(c[0] in CLASS_NAMES for c in classes)


class _Swap:
    """Match whose groups are (note, number): present them as (number, note)."""
    def __init__(self, m):
        self.m = m

    def group(self, i):
        return self.m.group({1: 2, 2: 1}.get(i, i))


def parse_speed(rec, value):
    rec['Speed'] = value
    base = re.match(r'^(\d+)\s*(?:ft|feet|\'|$|,)', value.strip())
    rec['Base_Speed'] = base.group(1) if base else ''
    rec['Speed_Land'] = '1' if base else '0'
    for kind, key, flag in (('fly', 'Fly_Speed', 'Fly'), ('climb', 'Climb_Speed', 'Climb'),
                            ('swim', 'Swim_Speed', 'Swim'), ('burrow', 'Burrow_Speed', 'Burrow')):
        m = re.search(r'\b' + kind + r'(?:ing)?\s*:?\s+(\d+)\s*(?:ft\.?|feet|\')?(?:\s*\(([^)]*)\))?', value, re.I) \
            or re.search(r'\b' + kind + r'\s*\(([^)]*)\)\s*(\d+)\s*(?:ft\.?|feet)?', value, re.I) \
            or re.search(r'\b(\d+)\s*(?:ft\.?|feet)\s+' + kind + r'\b(?:\s*\(([^)]*)\))?', value, re.I)
        if m and not m.group(1).isdigit():
            m = _Swap(m)
        rec[key] = m.group(1) if m else ''
        rec[flag] = '1' if m else '0'
        if kind == 'fly':
            man = ''
            if m and m.group(2):
                mm = re.search(r'\b(clumsy|poor|average|good|perfect)\b', m.group(2), re.I)
                man = mm.group(1).lower() if mm else ''
            rec['Maneuverability'] = man
    specials = [s.strip() for s in split_top(value, ',')
                if not re.match(r'^\s*(?:\d+\s*(?:ft|feet)|fly|climb|swim|burrow)\b', s.strip(), re.I)]
    rec['Speed_Special'] = ', '.join(specials)


def parse_ac(rec, value):
    value = value.replace('—', '-').replace('*', '')
    value = re.sub(r'\b(touch|flat[- ]?footed)\s*:', r'\1', value, flags=re.I)
    glued = re.search(r'[;,]?\s*\b(?:hp|hit points)\s*:?\s*(\d+.*)$', value, re.I)
    if glued:
        parse_hp(rec, glued.group(1))
        value = value[:glued.start()]
    m = re.match(r'^(-?\d+)\s*[,;]?\s*touch\s*(-?\d+)\s*[,;]?\s*flat[- ]?footed\s*(-?\d+)\s*(.*)$', value, re.I)
    if not m:
        n = re.match(r'^(\d+)(.*)$', value)
        rec['AC'] = n.group(1) if n else value
        rec['AC_Mods'] = clean_value(n.group(2)).strip('()') if n else ''
        return
    rec['AC'], rec['AC_Touch'], rec['AC_Flat-footed'] = m.group(1), m.group(2), m.group(3)
    rest = m.group(4).strip()
    mods = ''
    if rest.startswith('('):
        depth = 0
        for i, ch in enumerate(rest):
            depth += ch == '('
            depth -= ch == ')'
            if depth == 0:
                mods, rest = rest[1:i], rest[i + 1:]
                break
    extra = clean_value(rest)
    rec['AC_Mods'] = mods.strip() + ('; ' + extra if extra else '')


def parse_hp(rec, value):
    if re.search(r'\d+d\d+', rec.get('HD', '') or '') and not re.search(r'\d+\s*d\s*\d+', value):
        return       # a later "hp 52" (companion, familiar, raging numbers) never replaces the creature's own
    value = re.sub(r'^[+:\s]+', '', value)                  # "hp +96 (10d10+30)"
    value = re.sub(r'^(\d+)\s*hp\b\s*', r'\1 ', value, flags=re.I)  # "135 hp (10d10+80)"
    value = re.sub(r'^(\d{1,3}),(\d{3})\b', r'\1\2', value)  # "1,025 (50d12+700)"
    value = re.sub(r'^(\d+)\s+(\d+d\d+(?:\s*[+-]\s*\d+)*)(?=\s|;|$)', r'\1 (\2)', value)   # "25 3d10+9"
    if value.count('(') > value.count(')'):                   # "100 (8d10+60"
        value = re.sub(r'^(\d+\s*\([^()]*)$', r'\1)', value)
    m = re.match(r'^(\d+)\s*(?:each\s*)?(?:\((?P<hd>(?:[^()]|\([^()]*\))*)\))?\s*(?P<rest>.*)$', value)
    if not m:
        rec['HP'] = value
        return
    rec['HP'] = m.group(1)
    hd = re.sub(r'\+\s*\+', '+', (m.group('hd') or '').strip())
    if re.fullmatch(r'[\dd+\-\s]+', hd or 'x'):
        hd = re.sub(r'\s+', '', hd)
    rec['HD'] = hd
    rec['HP_Mods'] = clean_value(m.group('rest'))


def parse_save(value):
    """'+7 (+2 vs. poison)' -> ('+7', '+2 vs. poison')."""
    v = clean_value(value)
    v = re.sub(r'^([+-])\s*[Oo]\b', r'\g<1>0', v)          # "Will +O"
    v = re.sub(r'^\+\s*\+', '+', v)                         # "Ref ++22"
    m = re.match(r'^([+-]?\s*\d+|[-—])\s*(.*)$', v)
    if not m:
        return v, ''
    num = m.group(1).replace(' ', '')
    if num == '—':
        num = '-'
    if num != '-' and not num.startswith(('+', '-')):
        num = '+' + num
    rest = m.group(2).strip()
    if rest.startswith('(') and rest.endswith(')'):
        rest = rest[1:-1]
    return num, clean_value(rest)


DASH_FIX_RE = re.compile(
    r'^((?:at[ -]will|constant|\d+x?(?:/\w+)+|talents|\d+(?:st|nd|rd|th)(?:\s+level)?(?:\s*\([^)]*\))?|'
    r'0(?:\s+level)?(?:\s*\([^)]*\))?))(?:\s*[-:]\s*|\s+(?=[a-z]))(?=\S)', re.I)


def spell_block_text(header_plain, entry_lines):
    lines = [header_plain] + [plain(e) for e in entry_lines]
    out = []
    for l in lines:
        if not l:
            continue
        # a spell list wrapped onto the next line: "..., shield," + "true strike", "prismatic wall" + "(DC 27)"
        if len(out) > 1 and '—' in out[-1] and '—' not in l and not DASH_FIX_RE.match(l) \
                and (out[-1].endswith(',') or l[:1] == '(' or l[:1].islower()):
            out[-1] = out[-1] + ' ' + l
            continue
        l = DASH_FIX_RE.sub(lambda mm: mm.group(1) + '—', l)
        l = re.sub(r'\s*—\s*', '—', l, count=1)
        l = re.sub(r',\s*\*\s*(?=,|$)', '', l)
        l = re.sub(r'(?:,\s*){2,}', ', ', l).rstrip(', ')
        out.append(l)
    return '\n'.join(out)


SECTION_ORDER = ('header', 'defense', 'offense', 'tactics', 'statistics', 'special', 'ecology', 'other')


def parse_block(lines):
    """Parse the lines of one stat block (title line first) into a record."""
    rec = {}
    title_plain = plain(lines[0][1])
    tm = TITLE_RE.match(title_plain)
    name = re.sub(r'\s*\(CR\s*[^)]*\)\s*$', '', tm.group('name').strip(' -:,|'), flags=re.I).strip(' |')
    rec['Name'] = name
    rec['CR'] = format_cr(tm.group('cr'))
    rec['_cr_raw'] = tm.group('cr')
    if tm.group('mr'):
        rec['MR'] = tm.group('mr')
        rec['Mythic'] = '1'

    bold_count = sum(len(re.findall(B_ON + r'\s*(?:XP|Init|AC|hp|Fort|Speed|Melee|Str|Feats|Skills)\b', t))
                     for _, t in lines)
    bold_mode = bold_count >= 4

    section = 'header'
    sections = {k: [] for k in SECTION_ORDER}
    ignoring = False
    for kind, text in lines[1:]:
        sec = section_of(kind, text)
        if sec == 'defense' and section not in ('header', 'defense') and sections['defense']:
            # a second DEFENSE heading without a title: numbers of another creature
            # (companion, transformed shape). Skip them up to SPECIAL ABILITIES / ECOLOGY.
            if not ignoring:
                rec.setdefault('_fixes', []).append('second untitled stat block (companion or other shape) left out')
            ignoring = True
            continue
        if ignoring:
            if sec in ('special', 'ecology'):
                ignoring = False
            else:
                continue
        if sec:
            if sec.startswith('other:'):
                section = 'other'
                sections['other'].append(('h4', plain(text).title()))
            else:
                section = sec
            continue
        # Pages without dividers: switch on the first label of a section.
        if section in ('header', 'defense', 'offense', 'statistics') and B_ON in text or not bold_mode:
            first, _ = match_label(plain(text))
            if section == 'header' and (first == 'AC' or (first == 'hp' and any(
                    parse_type_line(plain(t)) or match_label(plain(t))[0] == 'Init' for _, t in sections['header']))):
                section = 'defense'      # a stray "hp 195" above the type line stays in the header
            elif section in ('header', 'defense') and first in ('Speed', 'Melee', 'Ranged'):
                section = 'offense'
            elif section in ('header', 'defense', 'offense') and first in ('Str',):
                section = 'statistics'
            elif section == 'statistics' and first in ('Speed', 'Melee', 'Ranged') and not any(
                    match_label(plain(t))[0] == 'Str' for _, t in sections['statistics']):
                section = 'offense'      # OFFENSE heading misprinted as a second STATISTICS
        sections[section].append((kind, text))

    description, lore = [], []

    # ---- header ----
    type_found = False
    class_lines = []
    for kind, text in sections['header']:
        p = plain(text)
        # Some pages put the whole header in p.description paragraphs; those are stat lines.
        if kind == 'desc' and B_ON not in text and not parse_type_line(p) and not CLASS_LINE_HINT.search(p):
            description.append(p)
            continue
        fields = tokenize(text, bold_mode)
        # The type line can share a line with Init ("CE Large aberration Init +11; ...").
        if not type_found and fields and fields[0][0] is None:
            tl = parse_type_line(fields[0][1])
            if tl:
                type_found = True
                rec['_align_raw'] = tl['align_raw']
                rec['Alignment'] = normalize_alignment(tl['align_raw'])
                rec['Size'], rec['Type'], rec['_subtypes'] = tl['size'], tl['type'], tl['subtypes']
                rec['_size_missing'] = not tl['size']
                fields = fields[1:]
                if not fields:
                    continue
        if all(lbl is None for lbl, _ in fields):
            if not type_found and len(p) > 60 and re.search(r'[.!]$', p) and not is_class_line(p):
                description.append(p)
            elif not type_found and len(p) < 140:
                class_lines.append(p)
            elif text.lstrip().startswith(I_ON) and len(p) > 30:
                description.append(p)
            else:
                lore.append(p)
            continue
        for label, value in fields:
            if label == 'XP':
                xp = re.match(r'^([\d,]+)', value)
                rec['XP'] = xp.group(1).replace(',', '') if xp else ''
                tail = clean_value(value[xp.end():]) if xp else value
                tail = re.sub(r'^each\b', '', tail, flags=re.I).strip()
                if tail:
                    tl = parse_type_line(tail)
                    if tl and not type_found:
                        type_found = True
                        rec['_align_raw'] = tl['align_raw']
                        rec['Alignment'] = normalize_alignment(tl['align_raw'])
                        rec['Size'], rec['Type'], rec['_subtypes'] = tl['size'], tl['type'], tl['subtypes']
                        rec['_size_missing'] = not tl['size']
                    elif not type_found:
                        class_lines.append(tail)
            elif label == 'Init':
                rec['Init'] = num_str(value)
                if rec['Init'][:1].isdigit():
                    rec['Init'] = '+' + rec['Init']
            elif label == 'Senses':
                parts = [s.strip() for s in split_top(value, ';')]
                rec['Senses'] = '; '.join(s for s in parts if not re.match(r'^perception\b', s, re.I)).strip(' ,;')
            elif label == 'Perception':
                pass
            elif label == 'Aura':
                rec['Aura'] = value
            elif label == 'Source':
                rec['_source_line'] = value
            elif label in ('DR', 'Immune', 'Resist', 'SR', 'Weaknesses'):
                rec[label] = value
            elif label == 'Defensive Abilities':
                rec['DefensiveAbilities'] = value
            elif label == 'hp':
                rec['_header_hp'] = value
            elif label is None:
                if not type_found and value:
                    class_lines.append(value)
            else:
                rec.setdefault('_unknown', []).append(f'header:{label}')

    for cl in class_lines:
        am = re.match(r'^(LG|NG|CG|LN|N|CN|LE|NE|CE)\s+(?=[A-Z])', cl)
        if am and is_class_line(cl[am.end():]):          # "CE Female drow witch 7"
            if not rec.get('Alignment'):
                rec['Alignment'] = am.group(1)
            cl = cl[am.end():]
        if is_class_line(cl):
            race, classes = parse_class_line(cl)
            rec['Race'] = race[:1].upper() + race[1:] if race else ''
            for n, (cname, lvl, arch) in enumerate(classes[:2], 1):
                rec[f'Class{n}'] = cname.title()
                rec[f'Class{n}_Lvl'] = lvl
            rec['ClassArchetypes'] = ', '.join(a for _, _, a in classes if a)
            rec['CharacterFlag'] = '1'
            rec['_class_line'] = cl
            break
    if type_found and not rec.get('Alignment'):
        # alignment printed on its own line ("LE", "N (NG for aloja)", "Any alignment
        # (same as creator)", "NE (social identity)/CE (vigilante identity)"), at the end
        # of the type line ("Medium humanoid (human) N") or before a class line
        # ("N Mongrelfolk rogue 1").
        al_re = re.compile(r'^(?:(?:Always|Usually|Often)\s+)?(LG|NG|CG|LN|N|CN|LE|NE|CE|Any alignment|Any)(?=$|[\s(/,])')
        for kind, text in sections['header']:
            pl = plain(text).strip()
            if re.match(r'^(?:XP|Init|Aura|Senses)\b', pl):
                continue
            tl = parse_type_line(pl)
            if tl and tl['tail']:
                m = re.match(r'^(LG|NG|CG|LN|N|CN|LE|NE|CE)\b', tl['tail'])
            elif tl:
                continue
            else:
                m = al_re.match(pl) if len(pl) < 80 else None
            if m:
                rec['_align_raw'] = pl if not tl else m.group(1)
                rec['Alignment'] = normalize_alignment(m.group(1))
                rec.setdefault('_fixes', []).append(f"alignment '{rec['Alignment']}' taken from '{pl[:50]}'")
                break
    if rec.pop('_size_missing', False):
        small = re.search(r'\b(gnome|svirfneblin|halfling|goblin|kobold)\b',
                          (rec.get('Race', '') + ' ' + ' '.join(class_lines)).lower())
        rec['Size'] = 'Small' if small else 'Medium'
        rec.setdefault('_fixes', []).append(f"size missing on the type line, {rec['Size']} assumed")
    if not type_found and rec.get('Race'):
        # NPC with a class line but no type line: the race tells the type
        race = rec['Race'].lower()
        known = {'human': 'human', 'elf': 'elf', 'drow': 'elf', 'half-elf': 'elf, human', 'dwarf': 'dwarf',
                 'duergar': 'dwarf', 'gnome': 'gnome', 'svirfneblin': 'gnome', 'halfling': 'halfling',
                 'half-orc': 'human, orc', 'orc': 'orc', 'goblin': 'goblinoid', 'hobgoblin': 'goblinoid',
                 'bugbear': 'goblinoid', 'kobold': 'reptilian', 'tengu': 'tengu', 'aasimar': 'native',
                 'tiefling': 'native', 'ifrit': 'native', 'oread': 'native', 'sylph': 'native', 'undine': 'native'}
        last = race.split()[-1] if race.split() else ''
        if last in known:
            rec['Type'] = 'outsider' if known[last] == 'native' else 'humanoid'
            rec['_subtypes'] = [x.strip() for x in known[last].split(',')]
            rec['Size'] = 'Small' if last in ('gnome', 'svirfneblin', 'halfling', 'goblin', 'kobold') else 'Medium'
            rec.setdefault('_fixes', []).append(
                f"no type line: {rec['Size']} {rec['Type']} ({known[last]}) from race '{race}'")

    # ---- defense ----
    save_mods = []

    def defense_line(text):
        for label, value in tokenize(text, bold_mode):
            if label == 'Dex' and 'Ref' not in rec and re.match(r'^[+-]\d', value):
                label = 'Ref'                        # "Fort +11, Dex +8, Will +10" (site typo)
                rec.setdefault('_fixes', []).append('save labelled Dex read as Ref')
            if label == 'Speed':
                parse_speed(rec, value)
                continue
            if label == 'AC':
                parse_ac(rec, value)
            elif label == 'hp':
                parse_hp(rec, value)
            elif label in ('Fort', 'Ref', 'Will'):
                num, extra = parse_save(value)
                if re.fullmatch(r'[+-]\d+', rec.get(label, '') or ''):
                    continue             # second save line on the page (companion / base statistics)
                rec[label] = num
                if extra:
                    save_mods.append(extra if label == 'Will' else f'{label} {extra}')
            elif label == 'Saves':
                for lab in ('Fort', 'Ref', 'Will'):
                    mm = re.search(lab + r'\w*\s*([+-]?\d+)', value, re.I)
                    if mm:
                        rec[lab] = mm.group(1) if mm.group(1)[0] in '+-' else '+' + mm.group(1)
            elif label == 'Defensive Abilities':
                rec['DefensiveAbilities'] = value
            elif label in ('DR', 'Immune', 'Resist', 'SR', 'Weaknesses'):
                rec[label] = (rec[label] + ', ' + value) if rec.get(label) else value
            elif label is None:
                if len(value) > 3:
                    if 'HP' in rec and 'Fort' not in rec:
                        rec['HP_Mods'] = clean_value(rec.get('HP_Mods', '') + '; ' + value)
                    else:
                        rec.setdefault('_stray', []).append('defense: ' + value[:80])
            elif label == 'SQ':
                rec['SQ'] = clean_value(rec.get('SQ', '') + ', ' + value)
            elif label in ('Space', 'Reach'):
                rec[label] = value
            else:
                rec['DefensiveAbilities'] = clean_value(rec.get('DefensiveAbilities', '') + ', ' + f'{label.lower()} {value}')
                rec.setdefault('_unknown', []).append(f'defense:{label}')

    for kind, text in sections['defense']:
        defense_line(text)
    # no DEFENSE divider: "AC 15, touch 11 ..." lines sit under OFFENSE
    if not rec.get('AC'):
        moved = []
        for kind, text in sections['offense']:
            if match_label(plain(text))[0] in ('AC', 'hp', 'Fort', 'Ref', 'Will', 'Saves', 'DR', 'Immune', 'Resist',
                                                'SR', 'Defensive Abilities', 'Weaknesses'):
                defense_line(text)
                moved.append((kind, text))
        if moved:
            sections['offense'] = [x for x in sections['offense'] if x not in moved]
            rec.setdefault('_fixes', []).append('defense lines found under OFFENSE (no DEFENSE heading)')
    rec['SaveMods'] = '; '.join(save_mods)

    # ---- offense ----
    sla_parts, spell_parts = [], []
    off = sections['offense']
    i = 0
    while i < len(off):
        kind, text = off[i]
        p = plain(text)
        sh = SPELL_HEADER_RE.match(p) if not match_label(p)[0] else None
        nxt = plain(off[i + 1][1]) if i + 1 < len(off) else ''
        if sh and (re.search(r'\(\s*(?:CL|caster level|ML|manifester level|BL|binder level|PP)', p, re.I) or SPELL_ENTRY_RE.match(nxt)
                   or SPELL_ENTRY_RE.match(sh.group('rest').lstrip(':( '))):
            header, entries = p, []
            hm = re.match(r'^(.*?\((?:CL|caster level|ML|manifester level|BL|PP)[^)]*\))\s*[:.]?\s*(.+)$', p, re.I)
            if hm and SPELL_ENTRY_RE.match(hm.group(2)):
                header, entries = hm.group(1), [hm.group(2)]
            j = i + 1
            while j < len(off):
                pj = plain(off[j][1])
                lbl, _ = match_label(pj)
                if SPELL_HEADER_RE.match(pj) and (re.search(r'\((?:CL|caster level|ML|manifester level|BL|PP)', pj, re.I)
                                                  or (j + 1 < len(off) and SPELL_ENTRY_RE.match(plain(off[j + 1][1])))):
                    break
                if lbl in ('Melee', 'Ranged', 'Space', 'Reach', 'Special Attacks', 'Speed', 'Before Combat'):
                    break
                entries.append(off[j][1])
                j += 1
            block = spell_block_text(header, entries)
            (sla_parts if re.search(r'spell[- ]?li\w*ke|psychic magic|psi-like', header, re.I) else spell_parts).append(block)
            i = j
            continue
        if SPELL_ENTRY_RE.match(p) and '—' in p and not match_label(p)[0]:
            # "3/day—control water" with no "Spell-Like Abilities" header line
            entries = []
            j = i
            while j < len(off) and SPELL_ENTRY_RE.match(plain(off[j][1])) and not match_label(plain(off[j][1]))[0]:
                entries.append(off[j][1])
                j += 1
            sla_parts.append(spell_block_text('Spell-Like Abilities', entries))
            rec.setdefault('_fixes', []).append('spell-like ability lines without a header grouped as Spell-Like Abilities')
            i = j
            continue
        alt = re.match(r'^([A-Z][\w\'-]*(?: [A-Z\w][\w\'-]*)? Statistics)\b', p)
        if alt or (re.match(r'^Tactics\b', p)):
            # alternate numbers (rage, wild shape, ...) or a tactics paragraph inside OFFENSE
            rec['_extra_tactics'] = rec.get('_extra_tactics', []) + [p]
            i += 1
            continue
        for label, value in tokenize(text, bold_mode):
            if label == 'Speed':
                parse_speed(rec, value)
            elif label in ('Melee', 'Ranged'):
                rec[label] = (rec[label] + ' or ' + value) if rec.get(label) else value
            elif label in ('Space', 'Reach'):
                glued = re.match(r'^(.*?ft\.?)\s*Reach\s*(.+)$', value) if label == 'Space' else None
                if glued:
                    rec['Space'], rec['Reach'] = glued.group(1), glued.group(2)
                else:
                    rec[label] = value
            elif label == 'Special Attacks':
                rec['SpecialAttacks'] = (rec['SpecialAttacks'] + ', ' + value) if rec.get('SpecialAttacks') else value
            elif label == 'SQ':
                rec['SQ'] = value
            elif label is None:
                sz = re.match(r'^Size\s+(\d.*)$', value)
                sab = re.match(r'^Special Abilities\s+(.+)$', value)
                if sz:
                    rec['Space'] = sz.group(1)
                elif sab:
                    rec['SpecialAttacks'] = (rec['SpecialAttacks'] + ', ' + sab.group(1)) if rec.get('SpecialAttacks') else sab.group(1)
                elif re.search(r'[+-]\d+(?:/[+-]\d+)*\s*(?:touch\s*)?\(\d*d\d+', value):
                    rec['Melee'] = (rec['Melee'] + ', ' + value) if rec.get('Melee') else value
                    rec.setdefault('_fixes', []).append(f'attack line without label added to Melee: {value[:40]}')
                elif len(value) > 3:
                    rec.setdefault('_stray', []).append('offense: ' + value[:80])
            elif label in ('AC', 'hp', 'Fort', 'Ref', 'Will', 'Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha',
                           'CMB', 'CMD', 'Base Atk') and rec.get('AC') and rec.get('HP'):
                # a second set of numbers (variant form); keep the line, not the field
                rec['_extra_tactics'] = rec.get('_extra_tactics', []) + [p]
                break
            else:
                rec['SpecialAttacks'] = clean_value(rec.get('SpecialAttacks', '') + ', ' + f'{label.lower()} {value}')
                rec.setdefault('_unknown', []).append(f'offense:{label}')
        i += 1
    rec['SpellLikeAbilities'] = '\n'.join(sla_parts)
    rec['Spells'] = '\n'.join(spell_parts)

    # ---- tactics ----
    tactics = []
    tactic_labels = ('Before Combat', 'During Combat', 'Morale', 'Base Statistics')
    for kind, text in sections['tactics']:
        for label, value in tokenize(text, bold_mode):
            if not value and not label:
                continue
            if label in tactic_labels:
                tactics.append(f'{label} {value}'.strip())
            elif label:     # "AC 26, touch 12; hp 130" inside Base Statistics
                if tactics:
                    tactics[-1] += ('; ' if tactics[-1][-1:] not in ':' else ' ') + f'{label} {value}'
                else:
                    tactics.append(f'{label} {value}')
            elif tactics and (value[:1].islower() or tactics[-1].endswith(':') or tactics[-1].startswith('Base Statistics')):
                tactics[-1] += ' ' + value
            elif plain(value).strip(':') in tactic_labels:
                tactics.append(plain(value).strip(':'))
            else:
                tactics.append(value)
    tactics += rec.pop('_extra_tactics', [])
    rec['Tactics'] = '\n'.join(tactics)

    # ---- statistics ----
    footnotes = []
    tail = None          # None, 'lore' or 'base' once the stat lines are over
    TAIL_START = re.compile(r"^(?:\|\s*)?(?:.{0,40}\bCompanions?\s*$|.{0,30}\bCharacters\s*$|Editor'?s Note|Starting Statistics"
                            r"|\d+(?:st|nd|rd|th)-Level Adv|Variants?|Other Forms|CONVERSION\b|Base Creature"
                            r"|Template Base|Base template)\b", re.I)
    for kind, text in sections['statistics']:
        p = plain(text)
        lbl0 = match_label(p)[0]
        if re.match(r'^Base Statistics\b', p):
            tail = 'base'
            rec['Tactics'] = (rec.get('Tactics', '') + '\n' + p).strip()
            continue
        if tail == 'base':
            if lbl0 in ('Combat Gear', 'Other Gear', 'Environment', 'Organization', 'Treasure', 'Source', 'SQ',
                        'Languages', 'Feats', 'Skills') and lbl0 not in ('AC', 'hp'):
                tail = None
            else:
                rec['Tactics'] = rec['Tactics'] + ('; ' if rec['Tactics'][-1:] not in ':' else ' ') + p
                continue
        if tail is None and not lbl0 and (TAIL_START.match(p) or kind in ('title', 'h2', 'h3', 'h4', 'h5', 'h6')):
            tail = 'lore'
        if tail == 'lore':
            if lbl0 in ('Environment', 'Organization', 'Treasure', 'Advancement'):
                for label, value in tokenize(text, bold_mode):
                    if label in ('Environment', 'Organization', 'Treasure', 'Advancement'):
                        rec[label] = value
                continue
            if lbl0 == 'Source':
                rec['_source_line'] = match_label(p)[1]
                continue
            lore.append(p)
            continue
        fields = tokenize(text, bold_mode)
        if all(l is None for l, _ in fields):
            if p.startswith('*') or re.match(r'^[A-Z]{1,4}\s+(?:See|from)\b', p):
                footnotes.append(p)
            elif len(p) > 60 or kind in ('h3', 'h4', 'h5', 'h6'):
                lore.append(p)
            elif re.match(r'^PC Gear\b', p):
                rec['OtherGear'] = (rec.get('OtherGear', '') + '; ' + p).strip('; ')
            elif len(p) > 3 and kind not in ('h3', 'h4', 'h5', 'h6'):
                rec.setdefault('_stray', []).append('statistics: ' + p[:80])
            continue
        for label, value in fields:
            if label == 'Will' and not rec.get('Wis') and re.fullmatch(r'\d+', num_str(value)):
                label = 'Wis'                    # "Int 17, Will 18, Cha 15" (site typo)
            if label in ('Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'):
                v = num_str(value)
                rec[label] = v if re.fullmatch(r'\d+', v) else '-'
            elif label == 'Base Atk':
                rec['BaseAtk'] = num_str(value)
                if rec['BaseAtk'][:1].isdigit():
                    rec['BaseAtk'] = '+' + rec['BaseAtk']
            elif label in ('CMB', 'CMD', 'Feats', 'Skills', 'Languages', 'SQ'):
                rec[label] = value
            elif label == 'Racial Modifiers':
                rec['RacialMods'] = value
            elif label == 'Combat Gear':
                rec['Gear'] = value
            elif label == 'Other Gear':
                rec['OtherGear'] = (rec['OtherGear'] + ', ' + value) if rec.get('OtherGear') else value
            elif label is None and re.match(r'^PC Gear\b', value):
                rec['OtherGear'] = (rec.get('OtherGear', '') + '; ' + value).strip('; ')
            elif label in ('Environment', 'Organization', 'Treasure', 'Advancement'):
                rec[label] = value
            elif label == 'Source':
                rec['_source_line'] = value
            elif label is None:
                if value:
                    rec.setdefault('_stray', []).append('statistics: ' + value[:80])
            else:
                rec['SQ'] = clean_value(rec.get('SQ', '') + ', ' + f'{label.lower()} {value}')
                rec.setdefault('_unknown', []).append(f'statistics:{label}')
    rec['Footnotes'] = '\n'.join(footnotes)
    # Unbolded or glued ability scores ("Wis12", "STATISTICS Str 10"): read them from the plain text.
    stat_text = ' '.join(plain(t) for _, t in sections['statistics'])
    for ab in ('Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'):
        if not rec.get(ab):
            mm = re.search(r'\b' + ab + r'\s*:?\s*(\d+|[-—](?=[\s,;]|$))', stat_text)
            if mm:
                rec[ab] = mm.group(1) if mm.group(1).isdigit() else '-'
                rec.setdefault('_fixes', []).append(f'{ab} read from unlabelled text')
    def_text = ' '.join(plain(t) for _, t in sections['defense'])
    for sv in ('Fort', 'Ref', 'Will'):
        if not re.fullmatch(r'[+-]\d+|-', rec.get(sv, '') or ''):
            mm = re.search(r'\b' + sv + r'\w*\s*:?\s*([+-]\s*\d+)', def_text)
            if mm:
                rec[sv] = mm.group(1).replace(' ', '')
                rec.setdefault('_fixes', []).append(f'{sv} save read from unlabelled text')

    # ---- special abilities ----
    abilities = []
    for kind, text in sections['special'] + sections['other']:
        p = plain(text)
        if not p:
            continue
        if ' | ' in text:
            if abilities:
                abilities[-1]['desc'].append(p)
            continue
        if kind in ('h3', 'h4', 'h5', 'h6') and len(p) < 100:
            abilities.append({'name': p.rstrip(':.'), 'desc': []})
            continue
        lead = re.match(r'^\s*' + B_ON + r'(.*?)' + B_OFF + r'\s*[:.]?\s*(.*)$', text)
        if lead:
            nm = plain(lead.group(1)).rstrip(':.')
            rest = plain(lead.group(2))
            if 2 <= len(nm) <= 90 and not SPELL_ENTRY_RE.match(nm) and (
                    re.search(r'\((?:Ex|Su|Sp)\b', nm) or not rest or len(nm.split()) <= 6):
                abilities.append({'name': nm, 'desc': [rest] if rest else []})
                continue
        typed = re.match(r'^([A-Z][^.:()]{1,60}?\s*\((?:Ex|Su|Sp)(?:\s*(?:,|or|and)\s*(?:Ex|Su|Sp))*\))[:.]?\s+(.+)$', p)
        if typed:
            abilities.append({'name': typed.group(1), 'desc': [typed.group(2)]})
            continue
        if abilities:
            abilities[-1]['desc'].append(p)
        else:
            abilities.append({'name': '', 'desc': [p]})
    rec['SpecialAbilitiesList'] = []
    for ab in abilities:
        desc = '\n\n'.join(d for d in ab['desc'] if d)
        if ab['name'] or desc:
            rec['SpecialAbilitiesList'].append({'name': ab['name'], 'desc': desc})

    # ---- ecology ----
    lore_started = False
    for kind, text in sections['ecology']:
        p = plain(text)
        if p.lower().startswith('section 15'):
            break
        if ' | ' in text or kind == 'th':
            continue
        if kind == 'desc':
            description.append(p)
            continue
        if not lore_started:
            fields = tokenize(text, bold_mode)
            if any(l in ('Environment', 'Organization', 'Treasure', 'Advancement') for l, _ in fields):
                for label, value in fields:
                    if label in ('Environment', 'Organization', 'Treasure', 'Advancement'):
                        rec[label] = value
                    elif value:
                        lore.append(value)
                continue
        lore_started = True
        lore.append(p)

    rec['_description'] = description
    rec['_lore'] = lore
    return rec


def extract_source(lines):
    """(book title, publisher) from the page's 'Section 15' notice."""
    for i, (kind, text) in enumerate(lines):
        if plain(text).lower().startswith('section 15'):
            for _, t in lines[i + 1:i + 10]:
                p = plain(t)
                if not p or re.search(r'open game license|system reference document|^ogl\b|wizards of the coast', p, re.I):
                    continue
                m = re.match(r'^(.*?)\s*(?:\.\s*)?(?:©|\(c\)|copyright)\s*(?:\d{4}(?:\s*-\s*\d{4})?)?\s*,?\s*(.*)$', p, re.I)
                if not m:
                    return p.strip(' .,;'), ''
                title = m.group(1).strip(' .,;')
                publisher = re.split(r'[;:.]\s*(?:Authors?|Lead Designer|Design(?:ers?)?|Written|Developers?)\b',
                                     m.group(2))[0].strip(' .,;')
                return title, publisher
    return '', ''


THIRD_PARTY_MARKERS = ('3pp', 'tohc', 'tome of horrors', 'frog god', 'necromancer games', 'kobold press',
                       'legendary games', 'rite publishing', 'super genius', 'rogue genius', 'dreamscarred',
                       'open design', 'jon brazer', 'fat goblin', 'purple duck', 'little red goblin',
                       'alluria', 'lost spheres', 'misfit studios', 'rusted iron', 'louis porter',
                       'total party kill', 'tpk games', 'drop dead studios', 'everyman gaming',
                       'flaming crab', 'aaw games', 'adventureaweek', 'mythos monsters', 'alien codex')


def source_info(url, page_lines, rec):
    title, publisher = extract_source(page_lines)
    if not title and rec.get('_source_line'):
        title = rec['_source_line']
    hay = ' '.join([url.lower(), title.lower(), publisher.lower()])
    is_3pp = any(mk in hay for mk in THIRD_PARTY_MARKERS) or (bool(publisher) and 'paizo' not in publisher.lower())
    if '/fan-conversions/' in url or '/community-creations/' in url:
        is_3pp = True
    if not title:
        if '-tohc' in url:
            title = 'Tome of Horrors Complete'
        elif '/fan-conversions/' in url:
            title = 'd20pfsrd - Fan Conversions'
        elif '/community-creations/' in url:
            title = 'd20pfsrd - Community Creations'
        elif '/unique-monsters/' in url:
            title = 'd20pfsrd - Unique Monsters'
        elif is_3pp:
            title = 'd20pfsrd - 3rd Party'
        else:
            title = 'd20pfsrd.com'
    if is_3pp and not title.lower().startswith(('3pp', 'd20pfsrd')):
        title = '3pp - ' + title
    return title, publisher, is_3pp


# --- page assembly ------------------------------------------------------------

# Field order of a record: the schema data/monsters.json already uses, then the
# fields this scraper adds (see .agents/scraper.md for what each one holds).
RECORD_KEYS = [
    'Name', 'CR', 'XP', 'Race', 'Class1', 'Class1_Lvl', 'Class2', 'Class2_Lvl', 'Alignment', 'Size',
    'Type', 'subtype1', 'subtype2', 'subtype3', 'subtype4', 'subtype5', 'subtype6', 'AC', 'AC_Touch',
    'AC_Flat-footed', 'HP', 'HD', 'Fort', 'Ref', 'Will', 'Melee', 'Ranged', 'Space', 'Reach', 'Str',
    'Dex', 'Con', 'Int', 'Wis', 'Cha', 'Feats', 'Skills', 'RacialMods', 'Languages', 'SQ',
    'Environment', 'Organization', 'Treasure', 'Group', 'Is3pp', 'Gear', 'OtherGear', 'CharacterFlag',
    'CompanionFlag', 'Speed', 'Base_Speed', 'Fly_Speed', 'Maneuverability', 'Climb_Speed',
    'Swim_Speed', 'Burrow_Speed', 'Speed_Special', 'Speed_Land', 'Init', 'BaseAtk', 'CMB', 'CMD',
    'DefensiveAbilities', 'DR', 'Immune', 'SR', 'Weaknesses', 'Fly', 'Climb', 'Burrow', 'Swim',
    'VariantParent', 'ClassArchetypes', 'CompanionFamiliarLink', 'AlternateNameForm', 'id',
    'UniqueMonster', 'MR', 'Mythic', 'MT', 'Source', 'Senses', 'Resist', 'SpecialAttacks',
    'Special Abilities', 'SpellLikeAbilities',
    # added by this scraper
    'Aura', 'AC_Mods', 'HP_Mods', 'SaveMods', 'Spells', 'Tactics', 'Description', 'Ecology',
    'Advancement', 'Footnotes', 'SpecialAbilitiesList', 'URL',
]
ZERO_FLAGS = ('Is3pp', 'CharacterFlag', 'CompanionFlag', 'Fly', 'Climb', 'Burrow', 'Swim', 'UniqueMonster',
              'MR', 'Mythic', 'MT', 'Speed_Land')


def is_heading(kind):
    return kind in ('h1', 'h2', 'h3')


def block_ranges(lines, starts):
    """(start, end) for each block. A block ends at the next title, at the
    Section 15 notice, or at an h1-h3 heading once its ecology has started."""
    ranges = []
    for n, s in enumerate(starts):
        limit = starts[n + 1] if n + 1 < len(starts) else len(lines)
        end = limit
        seen_tail = False
        for j in range(s + 1, limit):
            kind, text = lines[j]
            p = plain(text).lower()
            if p.startswith('section 15'):
                end = j
                break
            sec = section_of(kind, text)
            if sec in ('ecology', 'special'):
                seen_tail = True
            if (kind in ('h1', 'h2') or (kind == 'h3' and seen_tail)) and not sec:
                end = j
                break
        ranges.append((s, end))
    return ranges


def leading_description(lines, lo, hi):
    """Appearance text found between lo and hi (before a stat block)."""
    out = []
    for kind, text in lines[lo:hi]:
        p = plain(text)
        if kind == 'desc':
            out.append(p)
        elif kind == '' and len(p) > 30 and text.strip().startswith(I_ON) and text.strip().endswith(I_OFF) \
                and text.count(I_ON) == 1:
            out.append(p)
    return out


def leading_lore(lines, lo, hi):
    """Plain prose paragraphs found before a stat block (family pages)."""
    out = []
    for kind, text in lines[lo:hi]:
        p = plain(text)
        if kind == '' and len(p) > 120 and ' | ' not in text and not p.lower().startswith(('section 15', 'contents')):
            out.append(p)
    return out


_EXISTING_INDEX = None


def existing_index():
    global _EXISTING_INDEX
    if _EXISTING_INDEX is None:
        _EXISTING_INDEX = {}
        for m in load_json(MONSTERS_FILE, []):
            cr = str(m.get('CR', ''))
            cr = {'0.50': '1/2', '0.33': '1/3', '0.25': '1/4', '0.17': '1/6', '0.13': '1/8'}.get(cr, cr)
            _EXISTING_INDEX.setdefault((re.sub(r'[^a-z0-9]+', ' ', str(m.get('Name', '')).lower()).strip(), cr), m)
    return _EXISTING_INDEX


FILLABLE = {
    'Str': r'\d+|-', 'Dex': r'\d+|-', 'Con': r'\d+|-', 'Int': r'\d+|-', 'Wis': r'\d+|-', 'Cha': r'\d+|-',
    'Fort': r'[+-]\d+', 'Ref': r'[+-]\d+', 'Will': r'[+-]\d+', 'AC_Touch': r'-?\d+', 'AC_Flat-footed': r'-?\d+',
    'Init': r'[+-]\d+', 'BaseAtk': r'[+-]\d+', 'Speed': r'\S.*', 'HD': r'.*\d+d\d+.*',
}


def fill_from_existing(out, fixes):
    key = (re.sub(r'[^a-z0-9]+', ' ', out['Name'].lower()).strip(), out['CR'])
    old = existing_index().get(key)
    if not old:
        return
    for field, pattern in FILLABLE.items():
        if re.fullmatch(pattern, out.get(field, '') or ''):
            continue
        val = str(old.get(field, '') or '').strip()
        if field in ('Fort', 'Ref', 'Will', 'Init', 'BaseAtk') and re.fullmatch(r'\d+', val):
            val = '+' + val
        if re.fullmatch(pattern, val) and val.lower() != 'none':
            out[field] = val
            if field == 'Speed':
                tmp = {}
                parse_speed(tmp, val)
                out.update(tmp)
            fixes.append(f'{field} missing on the page, taken from the existing record ({val})')


OVERRIDES_FILE = os.path.join(BASE_DIR, 'scrape', 'd20pfsrd_overrides.json')
_OVERRIDES = None


def overrides_for(url, name):
    """Manual corrections: {"<page url>": {"<creature name or *>": {"Field": "value"}}}."""
    global _OVERRIDES
    if _OVERRIDES is None:
        _OVERRIDES = load_json(OVERRIDES_FILE, {})
    page = _OVERRIDES.get(url) or {}
    merged = {**page.get('*', {}), **page.get(name, {})}
    return {k: v for k, v in merged.items() if not k.startswith('_')}   # "_why" keys are notes


def finish_record(rec, url, page_lines, h1, nblocks):
    """Fill every schema key, derive flags, apply fixes. Returns (record, errors, warnings, fixes)."""
    errors, warnings, fixes = [], [], list(rec.get('_fixes', []))
    out = {k: '' for k in RECORD_KEYS}
    for k in ZERO_FLAGS:
        out[k] = '0'
    out['SpecialAbilitiesList'] = []
    for k, v in rec.items():
        if not k.startswith('_'):
            out[k] = v

    subs = rec.get('_subtypes', [])
    for n in range(6):
        out[f'subtype{n + 1}'] = subs[n] if n < len(subs) else ''
    if len(subs) > 6:
        out['subtype6'] = ', '.join(subs[5:])

    title, publisher, is_3pp = source_info(url, page_lines, rec)
    out['Source'] = title
    out['Is3pp'] = '1' if is_3pp else '0'
    npc = out['CharacterFlag'] == '1' or '/npc-s/' in url
    out['CharacterFlag'] = '1' if npc else '0'
    out['Group'] = '3pp' if is_3pp else ('NPC' if npc else 'Paizo')
    out['UniqueMonster'] = '1' if '/unique-monsters/' in url else '0'
    if any(s.lower() == 'mythic' for s in subs) or out.get('MR', '0') not in ('', '0'):
        out['Mythic'] = '1'
        out['MR'] = out['MR'] if out['MR'] not in ('', '0') else '0'
    out['URL'] = url
    if h1 and nblocks == 1 and npc and len(out['Name'].split()) == 1 \
            and re.search(r'\b' + re.escape(out['Name']) + r'\b', h1, re.I):
        # NPC page titled with its class only ("Cleric CR 8" on "Desert Cleric of Destruction")
        full = re.sub(r'\s*\((?:CR\s*)?[^()]*(?:\([^()]*\)[^()]*)*\)\s*$', '', h1).strip(' ,')
        if full and full.lower() != out['Name'].lower():
            fixes.append(f"name '{out['Name']}' taken from the page heading: '{full}'")
            out['Name'] = full
    if h1 and nblocks == 1 and h1.lower().strip() != out['Name'].lower().strip():
        out['AlternateNameForm'] = h1
    out['Description'] = '\n\n'.join(dict.fromkeys(p for p in rec.get('_description', []) if p))
    out['Ecology'] = '\n\n'.join(dict.fromkeys(p for p in rec.get('_lore', []) if p))
    for a in out['SpecialAbilitiesList']:
        # heading of a following companion block caught at the end of the last ability
        a['desc'] = re.sub(r"\n\n(?:[A-Z][\w' -]{0,30} )?(?:Companion|Familiar|Eidolon|Mount|Cohort)s?$", '',
                           a['desc'], flags=re.I).rstrip()
    out['Special Abilities'] = '\n'.join(
        (f"{a['name']} {a['desc']}".strip() if a['name'] else a['desc']).replace('\n\n', ' ')
        for a in out['SpecialAbilitiesList'])

    # ---- automatic fixes ----
    if out['CR'] and out['CR'] in CR_XP_TABLE:
        want = CR_XP_TABLE[out['CR']]
        if not out['XP']:
            out['XP'] = want
            fixes.append('XP filled from CR table')
        elif out['XP'] != want:
            fixes.append(f"XP {out['XP']} corrected to {want} (CR {out['CR']})")
            out['XP'] = want
    for k in ('Fort', 'Ref', 'Will', 'Init', 'BaseAtk'):
        v = out[k]
        if re.fullmatch(r'\d+', v):
            out[k] = '+' + v
            fixes.append(f'{k} sign added')
    if out['Alignment'] and out['Alignment'] not in ALIGNS and out['Alignment'] != rec.get('_align_raw', ''):
        fixes.append(f"Alignment '{rec.get('_align_raw')}' normalised to '{out['Alignment']}'")
    if out['HD'] and '++' in out['HD']:
        out['HD'] = out['HD'].replace('++', '+')
        fixes.append('HD double sign')
    if out['AC'] and (not out['AC_Touch'] or not out['AC_Flat-footed']) and out['AC_Mods']:
        mods = {}
        for amt, kind in re.findall(r'([+-]\d+)\s+([A-Za-z]+)', out['AC_Mods'].split(';')[0]):
            mods[kind.lower()] = mods.get(kind.lower(), 0) + int(amt)
        ac = int(out['AC'])
        if not out['AC_Touch']:
            out['AC_Touch'] = str(ac - mods.get('armor', 0) - mods.get('shield', 0) - mods.get('natural', 0))
        if not out['AC_Flat-footed']:
            out['AC_Flat-footed'] = str(ac - max(0, mods.get('dex', 0)) - mods.get('dodge', 0))
        fixes.append('touch / flat-footed AC computed from the AC modifiers')
    if not out['Space']:
        out['Space'] = {'Fine': '1/2 ft.', 'Diminutive': '1 ft.', 'Tiny': '2-1/2 ft.', 'Small': '5 ft.',
                        'Medium': '5 ft.', 'Large': '10 ft.', 'Huge': '15 ft.', 'Gargantuan': '20 ft.',
                        'Colossal': '30 ft.'}.get(out['Size'], '')
        if out['Space'] and out['Size'] not in ('Small', 'Medium'):
            fixes.append(f"Space filled from size ({out['Size']})")
    if not out['Reach']:
        tall = out['Size'] in ('Large', 'Huge', 'Gargantuan', 'Colossal')
        out['Reach'] = {'Fine': '0 ft.', 'Diminutive': '0 ft.', 'Tiny': '0 ft.', 'Small': '5 ft.',
                        'Medium': '5 ft.', 'Large': '10 ft.' if not tall else '10 ft.', 'Huge': '15 ft.',
                        'Gargantuan': '20 ft.', 'Colossal': '30 ft.'}.get(out['Size'], '')
        if out['Reach'] and out['Size'] not in ('Small', 'Medium'):
            warnings.append(f"Reach not on the page, assumed {out['Reach']} for a {out['Size']} creature")

    fill_from_existing(out, fixes)
    if not out['Speed'] and out['Type'] == 'humanoid' and out['Race']:
        slow = re.search(r'\b(dwarf|duergar|gnome|svirfneblin|halfling)\b', out['Race'].lower())
        tmp = {}
        parse_speed(tmp, '20 ft.' if slow else '30 ft.')
        out.update(tmp)
        fixes.append(f"Speed missing on the page, {out['Speed']} from race '{out['Race']}'")
    for field, value in overrides_for(url, out['Name']).items():
        out[field] = value
        fixes.append(f'{field} set by scrape/d20pfsrd_overrides.json')

    # ---- validation ----
    if not out['Name']:
        errors.append('no name')
    if not out['CR']:
        errors.append(f"CR not numeric ({rec.get('_cr_raw')})")
    if out['Size'] not in SIZES:
        errors.append('size/type line not found')
    if out['Type'] not in TYPES:
        errors.append('creature type not recognised')
    if not re.fullmatch(r'-?\d+', out['AC']):
        errors.append(f"AC missing or not numeric ({out['AC'][:30]})")
    if not re.fullmatch(r'\d+', out['HP']):
        errors.append(f"hp missing or not numeric ({out['HP'][:30]})")
    if not re.search(r'\d', out['HD']):
        if out['HD'] and re.fullmatch(r'\d+', out['HP']):
            warnings.append(f"hit dice not given ({out['HD']})")
        else:
            errors.append('hit dice missing')
    for k in ('Fort', 'Ref', 'Will'):
        if not re.fullmatch(r'[+-]\d+|-', out[k]):
            errors.append(f'{k} save missing ({out[k][:20]})')
    for k in ('Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'):
        if not re.fullmatch(r'\d+|-', out[k]):
            errors.append(f'{k} missing')
    if not out['Speed']:
        errors.append('speed missing')
    if not out['Init']:
        warnings.append('init missing')
    if not out['Alignment']:
        warnings.append('alignment missing')
    elif out['Alignment'] not in ALIGNS and not out['Alignment'].startswith('Any') and ' or ' not in out['Alignment']:
        warnings.append(f"unusual alignment '{out['Alignment']}'")
    if not (out['BaseAtk'] and out['CMB'] and out['CMD']):
        warnings.append('Base Atk / CMB / CMD incomplete')
    if not out['AC_Touch'] or not out['AC_Flat-footed']:
        warnings.append('touch / flat-footed AC missing')
    if not any(out[k] for k in ('Melee', 'Ranged', 'SpecialAttacks', 'SpellLikeAbilities', 'Spells')):
        warnings.append('no attacks of any kind')
    for block in (out['SpellLikeAbilities'], out['Spells']):
        for line in block.split('\n')[1:]:
            if SPELL_HEADER_RE.match(line) or (line.endswith('.') and ' ' in line) or re.match(r'^power point', line, re.I):
                continue
            if '—' not in line and not re.match(r'^(?:D\b|M\b|S\b|\*|domains?|bloodline|opposition|prohibited|patron|mystery|spirit|school|psychic|implements?|curse|inquisition|blessings?|focus)', line, re.I):
                warnings.append(f'spell line without dash: {line[:60]}')
    for s in rec.get('_stray', []):
        warnings.append('unplaced text - ' + s)
    for u in rec.get('_unknown', []):
        warnings.append('unknown label ' + u)
    if not out['Description'] and not out['Ecology']:
        warnings.append('no description or ecology text on the page')
    return out, errors, warnings, fixes


def parse_page(url, body):
    """All creature records of one page: (records, skipped, page_note)."""
    if '/summoned-creature' in url:
        # Summon cards: an existing creature with celestial/fiendish and Augment
        # Summoning numbers in brackets. The base creature has its own page.
        return [], [], 'summon card (duplicate of the base creature)'
    lines = mark_untitled_forms(flatten(body))
    starts = find_blocks(lines)
    h1 = page_h1(body)
    if not starts:
        return [], [], 'no stat block'

    results, skipped = [], []
    ranges = block_ranges(lines, starts)
    page_desc = leading_description(lines, 0, starts[0])
    page_lore = leading_lore(lines, 0, starts[0])
    first_lore, first_desc = None, None
    prev_end = 0
    for n, (s, e) in enumerate(ranges):
        rec = parse_block(lines[s:e])
        own_desc = leading_description(lines, prev_end, s) if n else page_desc
        rec['_description'] = own_desc + [d for d in rec['_description'] if d not in own_desc]
        if n == 0 and page_lore and len(ranges) == 1:
            rec['_lore'] = page_lore + rec['_lore']
        if n == 0:
            first_desc, first_lore = rec['_description'], rec['_lore']
        elif '/monster-listings/' in url:
            if not rec['_description'] and first_desc:
                rec['_description'] = list(first_desc)
            if not rec['_lore'] and first_lore:
                rec['_lore'] = list(first_lore)
        prev_end = e
        if not rec['CR']:
            skipped.append({'url': url, 'name': rec['Name'], 'reason': f"no numeric CR ({rec.get('_cr_raw')})"})
            continue
        if not rec.get('Type') and not rec.get('AC') and not any(rec.get(a) for a in ('Str', 'Dex', 'Con')):
            # "Fossil Armor CR 13 / XP / hp 122": an item or hazard with a CR, not a creature
            skipped.append({'url': url, 'name': rec['Name'], 'reason': 'not a creature stat block (no type, AC or abilities)'})
            continue
        out, errors, warnings, fixes = finish_record(rec, url, lines, h1, len(ranges))
        results.append({'record': out, 'errors': errors, 'warnings': warnings, 'fixes': fixes})
    return results, skipped, ''


def record_signature(r):
    return (r['Name'].lower(), r['CR'], r['HP'], r['AC'])


def parse_all(args):
    urls = load_json(URLS_FILE, [])
    if args.url:
        urls = [normalize_url(args.url) or args.url]
    records, errors, warnings, fixes, skipped, no_block, missing = [], [], [], [], [], [], []
    seen = {}
    page_text = {}      # url -> (description, lore) for family/parent pages
    page_eco = {}       # url -> Environment / Organization / Treasure of family pages
    for n, url in enumerate(urls, 1):
        body = read_cached(url)
        if body is None:
            missing.append(url)
            continue
        try:
            results, skip, note = parse_page(url, body)
        except Exception as e:     # a parser bug must not lose the other pages
            errors.append({'url': url, 'name': '', 'errors': [f'parser crash: {e!r}']})
            continue
        skipped.extend(skip)
        if note:
            no_block.append(url)
            lines = flatten(body)
            page_text[url] = ('\n\n'.join(leading_description(lines, 0, len(lines))),
                              '\n\n'.join(leading_lore(lines, 0, len(lines))))
            eco = {}
            for _, t in lines:
                lm = re.match(r'^(Environment|Organization|Treasure)\s*:?\s+(\S.{0,300})$', plain(t))
                if lm and lm.group(1) not in eco:
                    eco[lm.group(1)] = clean_value(lm.group(2))
            page_eco[url] = eco
        elif results:
            first = results[0]['record']
            page_text[url] = (first['Description'], first['Ecology'])
            page_eco[url] = {k: first[k] for k in ('Environment', 'Organization', 'Treasure') if first.get(k)}
        for res in results:
            r = res['record']
            sig = record_signature(r)
            if res['errors']:
                errors.append({'url': url, 'name': r['Name'], 'errors': res['errors']})
                continue
            if sig in seen:
                # The same creature printed on two pages: keep the page that is about it.
                other = seen[sig]
                if len(url) > len(other['URL']):
                    continue
                records.remove(other)
            seen[sig] = r
            records.append(r)
            if res['warnings']:
                warnings.append({'url': url, 'name': r['Name'], 'warnings': res['warnings']})
            if res['fixes']:
                fixes.append({'url': url, 'name': r['Name'], 'fixes': res['fixes']})
        if n % 500 == 0:
            log(f'  parsed {n}/{len(urls)} pages, {len(records)} creatures')
    # Variant pages (".../ceroptor/ceroptor-bodied/") often skip the appearance
    # text the parent page gives; inherit it from the nearest parent that has it.
    inherited = 0
    for r in records:
        eco_keys = ('Environment', 'Organization', 'Treasure')
        if r['Description'] and r['Ecology'] and all(r.get(k) for k in eco_keys):
            continue
        parent = r['URL'].rstrip('/').rsplit('/', 1)[0] + '/'
        eco_done = False
        while '/bestiary/monster-listings/' in parent and parent.count('/') > 6:
            pe = page_eco.get(parent, {})
            if not eco_done and pe:
                # dragon age pages: "Environment warm coastlines" is printed once on the family page
                got = [k for k in eco_keys if not r.get(k) and pe.get(k)]
                for k in got:
                    r[k] = pe[k]
                if got:
                    fixes.append({'url': r['URL'], 'name': r['Name'],
                                  'fixes': [f"{', '.join(got)} inherited from {parent}"]})
                eco_done = True
            d, e = page_text.get(parent, ('', ''))
            if (d or e) and not (r['Description'] and r['Ecology']):
                got = []
                if not r['Description'] and d:
                    r['Description'] = d
                    got.append('description')
                if not r['Ecology'] and e:
                    r['Ecology'] = e
                    got.append('ecology')
                if got:
                    inherited += 1
                    fixes.append({'url': r['URL'], 'name': r['Name'],
                                  'fixes': [f"{' and '.join(got)} inherited from {parent}"]})
                    for w in warnings:
                        if w['url'] == r['URL'] and w['name'] == r['Name']:
                            w['warnings'] = [x for x in w['warnings'] if not x.startswith('no description')]
                break
            parent = parent.rstrip('/').rsplit('/', 1)[0] + '/'
    warnings = [w for w in warnings if w['warnings']]
    records.sort(key=lambda r: (r['Name'].lower(), r['URL']))
    report = {
        'generated': datetime.datetime.now().isoformat(timespec='seconds'),
        'pages_known': len(urls), 'pages_missing_from_cache': len(missing),
        'pages_without_stat_block': len(no_block), 'creatures': len(records),
        'rejected': len(errors), 'with_warnings': len(warnings), 'auto_fixed': len(fixes),
        'skipped_blocks': len(skipped),
        'rejected_list': errors, 'warning_list': warnings, 'fix_list': fixes,
        'skipped_list': skipped, 'missing_pages': missing,
    }
    if args.url:
        import pprint
        for r in records:
            pprint.pprint(r, width=140, sort_dicts=False)
        pprint.pprint({k: v for k, v in report.items() if k.endswith('_list') and v}, width=140)
        return records, report
    atomic_write_json(OUT_FILE, records, indent=1)
    atomic_write_json(REPORT_FILE, report, indent=1)
    log(f"{len(records)} creatures parsed, {len(errors)} rejected, {len(warnings)} with warnings, "
        f"{len(fixes)} auto-fixed, {len(skipped)} CR-less blocks skipped, {len(missing)} pages not cached.")
    log(f'Output: {OUT_FILE}')
    log(f'Report: {REPORT_FILE}')
    return records, report


# --------------------------------------------------------------------------
# Stage 3: merge into data/monsters.json
# --------------------------------------------------------------------------

def name_key(name):
    n = name.lower().replace('’', "'")
    n = re.sub(r'\(3pp\)|\[3pp\]|\(tohc\)', '', n)
    return re.sub(r'[^a-z0-9]+', ' ', n).strip()


def token_key(name):
    return ' '.join(sorted(name_key(name).split()))


def official_key(m):
    """Same as server/data_manager.get_monster_key for an official monster."""
    name = str(m.get('Name', '')).lower()
    source = str(m.get('Source', '')).lower()
    return f'official:{name}:{source}' if source else f'official:{name}'


GENERIC_SOURCES = ('d20pfsrd.com', 'd20pfsrd - 3rd party')
EMPTY_VALUES = ('', '-', '—', '0', 'none', 'null', '[]', '{}')
# Fields of the old import that were derived or broken, never real data on their own.
LOSS_IGNORE = {'Fly', 'Swim', 'Burrow', 'Climb', 'Fly_Speed', 'Swim_Speed', 'Burrow_Speed', 'Climb_Speed',
               'Maneuverability', 'Speed_Special', 'Speed_Land', 'Base_Speed', 'CompanionFamiliarLink', 'VariantParent', 'Is3pp',
               'Group', 'Source', 'XP', 'CharacterFlag', 'UniqueMonster', 'Mythic', 'MR', 'MT', 'CompanionFlag'}
LIST_FIELDS = {'Immune', 'Resist', 'DR', 'SR', 'Ranged', 'Treasure', 'Weaknesses', 'Languages', 'Environment',
               'Organization', 'Senses', 'DefensiveAbilities', 'SQ', 'Aura', 'RacialMods', 'Speed', 'Melee',
               'SpecialAttacks', 'Special Attacks', 'Feats', 'Skills', 'Gear', 'OtherGear', 'Race'}
FIELD_ALIASES = {'Special Attacks': 'SpecialAttacks'}


def _filled(v):
    if isinstance(v, (list, dict)):
        return bool(v)
    return str(v if v is not None else '').strip().lower() not in EMPTY_VALUES


def _old_junk(field, value, old):
    """Text the old import put in the wrong field (a sentence of an ability
    description, a heading, the creature name as race)."""
    v = str(value).strip()
    if field == 'Race' and name_key(v) == name_key(str(old.get('Name', ''))):
        return True
    if field == 'CMB' and v == '+0' or field == 'CMD' and v == '10':
        return True       # placeholder numbers of the old import
    if field == 'IsFavorite' or field == 'Languages' and 'Fluctuation' in v:
        return True
    if field == 'Senses' and re.fullmatch(r'Perception\s*[+-]\d+(?:\s+DEFENSE)?', v):
        return True       # Perception lives in Skills; the new import does not repeat it
    if field in LIST_FIELDS:
        if v.isupper() and len(v) > 3:                         # "SPECIAL ABILITIES"
            return True
        if re.match(r'^(?:to|the|that|this|of|and|a|an|or|attack|touch|overrun|energy)\b', v) and field != 'Race':
            return True                                        # cut out of a sentence
        if len(v) > 60 and re.search(r'[a-z]\. [A-Z]', v):     # several sentences
            return True
    return False


def data_loss(old, new):
    """Fields where the scraped record has less real data than the existing one.

    Lost: the old record had a value and the new one is empty, or a list-like
    text shrank below half its length (ignoring spaces before commas the old
    import left). Old values that were junk of the earlier import do not count."""
    lost = []
    every = ' '.join(str(v) for v in new.values()).lower() + ' ' + ' '.join(
        k for k, v in new.items() if _filled(v)).lower() + ' immune immunity weakness weaknesses vulnerability'
    every_words = set(re.findall(r'[a-z0-9]+', every))
    for k, ov in old.items():
        if k.startswith('_') or k == 'id' or k in LOSS_IGNORE or not _filled(ov):
            continue
        if isinstance(ov, str) and _old_junk(k, ov, old):
            continue
        if k == 'Ecology' and isinstance(ov, str):
            # the old import glued "Environment xOrganization yTreasure z" and "Subpages" in front
            ov = re.sub(r'^Environment\b.*?(?:\n\n|$)', '', ov, flags=re.S)
            ov = re.sub(r'\bSubpages\b', '', ov).strip()
            if not ov:
                continue
        nk = FIELD_ALIASES.get(k, k)
        nv = new.get(nk)
        if str(nv).strip() in ('-', '—') and k in ('CMB', 'CMD', 'Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'):
            continue          # swarms have no CMB/CMD, undead no Con: the old number was wrong
        if k == 'Name' and name_key(str(ov)) in (name_key(str(new.get('AlternateNameForm', ''))),
                                                 name_key(re.sub(r'\s*\(CR [^)]*\)', '', str(ov)))):
            continue
        if isinstance(ov, str) and not re.fullmatch(r'[\d+\-/ ]+', ov):
            words = re.findall(r'[a-z0-9]+', ov.lower())
            if words and sum(w in every_words for w in words) >= 0.85 * len(words):
                continue      # the same text is in the new record, maybe in another field
        if not _filled(nv):
            lost.append(k)
        elif k in LIST_FIELDS and isinstance(ov, str) and isinstance(nv, str):
            o2 = re.sub(r'\s+([,;)])', r'\1', ov)
            if len(o2) >= 30 and len(nv) < len(o2) * 0.5:
                lost.append(k + ' (shorter)')
        elif k == 'Name' and len(str(nv)) < len(str(ov)) * 0.5 and name_key(str(nv)) not in name_key(str(ov)):
            lost.append('Name')
    return lost


def other_version(old, new):
    """True when old and new are two different printings of a creature with the
    same name and CR (Tome of Horrors vs Bestiary, two 3pp books): the core
    numbers disagree, so neither may replace the other."""
    diff = 0
    for k in ('AC', 'HP', 'Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha', 'Fort', 'Ref', 'Will', 'Init'):
        a = re.sub(r'[^\d-]', '', str(old.get(k, '')))
        b = re.sub(r'[^\d-]', '', str(new.get(k, '')))
        if re.fullmatch(r'-?\d+', a) and re.fullmatch(r'-?\d+', b) and a != b:
            diff += 1      # only two real numbers count ('-' is a missing score of the old import)
    return diff >= 5


def merge(args):
    scraped = load_json(OUT_FILE, None)
    if not scraped:
        raise SystemExit('Run "parse" first: no scraped records found.')
    existing = load_json(MONSTERS_FILE, [])
    log(f'{len(existing)} existing official monsters, {len(scraped)} scraped creatures')

    by_url, by_name_cr, by_name, by_tokens = {}, {}, {}, {}
    for idx, m in enumerate(existing):
        if m.get('URL'):
            by_url.setdefault(normalize_url(m['URL']) or m['URL'], []).append(idx)
        nk = name_key(m.get('Name', ''))
        cr = format_cr(str(m.get('CR', '')).replace('0.50', '1/2').replace('0.33', '1/3').replace('0.25', '1/4')
                       .replace('0.17', '1/6').replace('0.13', '1/8'))
        by_name_cr.setdefault((nk, cr), []).append(idx)
        by_name.setdefault(nk, []).append(idx)
        by_tokens.setdefault(token_key(m.get('Name', '')), []).append(idx)

    used = set()
    key_map = {}
    merged, added, updated = [], 0, 0
    kept_old = []
    other_versions = []

    def take(cands):
        free = [c for c in cands if c not in used]
        return free[0] if len(free) >= 1 else None

    for r in scraped:
        nk = name_key(r['Name'])
        idx = take(by_url.get(r['URL'], []))
        if idx is None:
            idx = take(by_name_cr.get((nk, r['CR']), []))
        if idx is None and len([c for c in by_name.get(nk, []) if c not in used]) == 1:
            idx = take(by_name.get(nk, []))
        if idx is None and r.get('AlternateNameForm'):
            idx = take(by_name_cr.get((name_key(r['AlternateNameForm']), r['CR']), [])) \
                or take(by_tokens.get(token_key(r['AlternateNameForm']), []))
        if idx is None:
            idx = take(by_tokens.get(token_key(r['Name']), []))
        rec = dict(r)
        if idx is not None:
            used.add(idx)
            old = existing[idx]
            if not by_url.get(r['URL']) and other_version(old, rec):
                # another printing with the same name: add it, leave the old one alone
                used.discard(idx)
                other_versions.append({'Name': r['Name'], 'CR': r['CR'], 'URL': r['URL'],
                                       'old_source': old.get('Source', '')})
                added += 1
                merged.append(rec)
                continue
            for k in ('Environment', 'Organization', 'Treasure', 'Alignment'):
                if not _filled(rec.get(k)) and _filled(old.get(k)) and not _old_junk(k, old[k], old) \
                        and len(str(old[k])) < 120:
                    rec[k] = old[k]      # same creature, the page just does not print it
            lost = data_loss(old, rec)
            if lost:
                # the new record would have less data: keep the existing one untouched
                kept_old.append({'Name': old.get('Name'), 'CR': old.get('CR'), 'URL': r['URL'], 'lost': lost})
                keep = dict(old)
                for k in [k for k in keep if k.startswith('_m_') or k == '_global_index']:
                    keep.pop(k, None)
                merged.append(keep)
                continue
            if old.get('id'):
                rec['id'] = old['id']
            old_src = str(old.get('Source', ''))
            if rec['Source'].lower() in GENERIC_SOURCES and old_src and 'section 15' not in old_src.lower():
                rec['Source'] = old_src
            old_key, new_key = official_key(old), official_key(rec)
            if old_key != new_key:
                key_map[old_key] = new_key
            updated += 1
        else:
            added += 1
        merged.append(rec)

    kept = [m for i, m in enumerate(existing) if i not in used]
    if args.drop_unmatched:
        dropped, kept_final = kept, []
    else:
        dropped, kept_final = [], kept
    for m in kept_final:
        for k in [k for k in m if k.startswith('_m_') or k == '_global_index']:
            m.pop(k, None)
    final = merged + kept_final
    final.sort(key=lambda m: str(m.get('Name', '')).lower())

    atomic_write_json(os.path.join(OUT_DIR, 'merge_kept_old.json'), kept_old, indent=1)
    atomic_write_json(os.path.join(OUT_DIR, 'merge_other_versions.json'), other_versions, indent=1)
    log(f'{len(other_versions)} scraped creatures added next to an existing one of the same name '
        f'(different printing, merge_other_versions.json)')
    log(f'{len(kept_old)} existing records kept because the new one has less data (merge_kept_old.json)')
    log(f'{updated} updated, {added} new, {len(kept_final)} existing records kept unmatched'
        + (f', {len(dropped)} unmatched dropped' if dropped else ''))
    unmatched_report = [{'Name': m.get('Name'), 'CR': m.get('CR'), 'Source': m.get('Source')} for m in kept]
    atomic_write_json(os.path.join(OUT_DIR, 'merge_unmatched_existing.json'), unmatched_report, indent=1)
    atomic_write_json(os.path.join(OUT_DIR, 'merge_key_map.json'), key_map, indent=1)
    if args.dry_run:
        log('Dry run: nothing written.')
        return

    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    backup_dir = os.path.join(OUT_DIR, 'backups', stamp)
    os.makedirs(backup_dir, exist_ok=True)
    for f in ('monsters.json', 'favorites.json', 'folders.json'):
        src = os.path.join(BASE_DIR, 'data', f)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(backup_dir, f))
    atomic_write_json(MONSTERS_FILE, final)
    log(f'data/monsters.json written ({len(final)} monsters). Backup: {backup_dir}')

    # Favourites and folders store official monsters as "official:<name>:<source>".
    # Rewrite keys whose name/source changed so nobody loses a saved monster.
    if key_map:
        fav_path = os.path.join(BASE_DIR, 'data', 'favorites.json')
        favs = load_json(fav_path, None)
        if isinstance(favs, dict):
            changed = 0
            for user, keys in favs.items():
                if isinstance(keys, list):
                    new = [key_map.get(k, k) for k in keys]
                    changed += sum(1 for a, b in zip(keys, new) if a != b)
                    favs[user] = list(dict.fromkeys(new))
            if changed:
                atomic_write_json(fav_path, favs, indent=2)
                log(f'{changed} favourite keys migrated')
        fold_path = os.path.join(BASE_DIR, 'data', 'folders.json')
        folders = load_json(fold_path, None)
        if isinstance(folders, dict):
            changed = 0
            for user, lst in folders.items():
                for f in lst if isinstance(lst, list) else []:
                    keys = f.get('monster_keys') or []
                    new = [key_map.get(k, k) for k in keys]
                    changed += sum(1 for a, b in zip(keys, new) if a != b)
                    f['monster_keys'] = list(dict.fromkeys(new))
            if changed:
                atomic_write_json(fold_path, folders, indent=2)
                log(f'{changed} folder keys migrated')
    write_status('merged', len(final), len(final))


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser(description='Scrape the d20pfsrd.com bestiary into PathMonsterDB.')
    sub = ap.add_subparsers(dest='cmd', required=True)

    c = sub.add_parser('crawl', help='download bestiary pages into the local cache')
    c.add_argument('--limit', type=int, default=0)
    c.add_argument('--min-delay', type=float, default=0.45,
                    help='gap between request starts, all connections together (seconds)')
    c.add_argument('--max-delay', type=float, default=0.9)
    c.add_argument('--workers', type=int, default=3,
                    help=f'parallel kept-alive connections (1-{MAX_WORKERS})')
    c.add_argument('--refresh', action='store_true', help='re-download cached pages')
    c.add_argument('--rediscover', action='store_true', help='re-read the sitemaps')

    r = sub.add_parser('recover', help='look again for dead links (second request + slug lookup), then crawl')
    r.add_argument('--min-delay', type=float, default=0.9)
    r.add_argument('--max-delay', type=float, default=1.8)
    r.add_argument('--workers', type=int, default=3)

    p = sub.add_parser('parse', help='parse cached pages into scrape/scraped/d20pfsrd_monsters.json')
    p.add_argument('--url', default='', help='parse a single cached page and print the result')

    m = sub.add_parser('merge', help='merge the parsed creatures into data/monsters.json')
    m.add_argument('--dry-run', action='store_true', help='report only, write nothing')
    m.add_argument('--drop-unmatched', action='store_true',
                   help='remove existing official monsters that no scraped page matched')

    a = sub.add_parser('all', help='crawl, parse and merge')
    a.add_argument('--limit', type=int, default=0)
    a.add_argument('--min-delay', type=float, default=0.45,
                    help='gap between request starts, all connections together (seconds)')
    a.add_argument('--max-delay', type=float, default=0.9)
    a.add_argument('--workers', type=int, default=3,
                    help=f'parallel kept-alive connections (1-{MAX_WORKERS})')
    a.add_argument('--refresh', action='store_true')
    a.add_argument('--rediscover', action='store_true')
    a.add_argument('--dry-run', action='store_true')
    a.add_argument('--drop-unmatched', action='store_true')

    args = ap.parse_args(argv)
    if args.cmd == 'crawl':
        crawl(args)
    elif args.cmd == 'recover':
        found, stopped = recover(args)
        if not stopped:
            args.limit, args.refresh, args.rediscover = 0, False, False
            args.min_delay, args.max_delay = 0.45, 0.9
            crawl(args)        # downloads the moved pages and anything else still pending
    elif args.cmd == 'parse':
        parse_all(args)
    elif args.cmd == 'merge':
        merge(args)
    elif args.cmd == 'all':
        crawl(args)
        args.url = ''
        parse_all(args)
        merge(args)


if __name__ == '__main__':
    main()
