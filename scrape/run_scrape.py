#!/usr/bin/env python3
"""One-click d20pfsrd bestiary scrape for PathMonsterDB.

Run it any way you like (IDE "Run", double-click, or a terminal):

    python scrape/run_scrape.py              download missing pages, look again for dead links,
                                             convert, print the error summary
    python scrape/run_scrape.py --parse-only convert the pages already downloaded, print the summary
    python scrape/run_scrape.py --workers 2  gentler download if the site answers 503/429 often

Stop it any time (Ctrl+C or close the window): nothing is lost, the next run
continues where this one stopped. data/monsters.json is never touched here;
merging is a separate step once the summary shows no rejected creatures:

    python scrape/d20pfsrd_scraper.py merge --dry-run
    python scrape/d20pfsrd_scraper.py merge

Outputs:
    scrape/scraped/d20pfsrd_monsters.json   converted creatures
    scrape/scraped/d20pfsrd_report.json     rejected / warnings / auto-fixes / skipped
    scrape/.cache/d20pfsrd/crawl.log        download log
"""
import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.setdefault('PYTHONIOENCODING', 'utf-8')
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

import d20pfsrd_scraper as scraper   # noqa: E402

# Fastest settings measured to be safe for d20pfsrd (single origin server, no CDN).
# The fetcher slows itself down automatically on 503/429/slow answers.
WORKERS = 3
MIN_GAP = 0.45
MAX_GAP = 0.9


def summary():
    report = scraper.load_json(scraper.REPORT_FILE, None)
    if not report:
        print('No report yet.')
        return 1
    print()
    print('=' * 64)
    print(f"Creatures converted : {report['creatures']}")
    print(f"Rejected            : {report['rejected']}")
    print(f"With warnings       : {report['with_warnings']}")
    print(f"Auto-fixed          : {report['auto_fixed']}")
    print(f"Pages not downloaded: {report['pages_missing_from_cache']}")
    print('=' * 64)
    for r in report.get('rejected_list', [])[:40]:
        print(f"  REJECTED {r['name']}: {'; '.join(r['errors'])}\n           {r['url']}")
    kinds = collections.Counter()
    for w in report.get('warning_list', []):
        for m in w.get('warnings', []):
            kinds[m.split(':')[0][:70]] += 1
    if kinds:
        print('\nMost common warnings:')
        for k, n in kinds.most_common(15):
            print(f'  {n:5d}  {k}')
    print(f'\nFull report: {scraper.REPORT_FILE}')
    return 0 if report['rejected'] == 0 else 2


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--parse-only', action='store_true', help='skip downloading')
    ap.add_argument('--no-recover', action='store_true', help='do not look again for dead (404) links')
    ap.add_argument('--workers', type=int, default=WORKERS)
    ap.add_argument('--min-delay', type=float, default=MIN_GAP)
    ap.add_argument('--max-delay', type=float, default=MAX_GAP)
    args = ap.parse_args()

    if not args.parse_only:
        print('[1/2] Downloading bestiary pages (resumable) ...', flush=True)
        try:
            scraper.main(['crawl', '--workers', str(args.workers),
                          '--min-delay', str(args.min_delay), '--max-delay', str(args.max_delay)])
        except KeyboardInterrupt:
            print('\nStopped. Run again to continue; converting what is downloaded so far.')
        except SystemExit as e:
            if e.code not in (None, 0):
                print(f'\nDownload stopped early: {e.code}\nConverting what is downloaded so far.')
                args.no_recover = True
        if not args.no_recover:
            print('\n[1b] Second look at dead links (moved pages) ...', flush=True)
            try:
                scraper.main(['recover', '--workers', str(args.workers)])
            except KeyboardInterrupt:
                print('\nStopped. Converting what is downloaded so far.')
            except SystemExit as e:
                if e.code not in (None, 0):
                    print(f'\nStopped early: {e.code}')
    print('\n[2/2] Converting pages into PathMonsterDB records ...', flush=True)
    scraper.main(['parse'])
    return summary()


if __name__ == '__main__':
    sys.exit(main())
