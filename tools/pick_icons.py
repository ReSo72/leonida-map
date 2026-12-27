#!/usr/bin/env python3
"""Fills data/phosphor.json with the icons that web/ uses. Only needed after a change of the icons there.

    python3 tools/pick_icons.py <phosphor>/drawings.tsv

The file has one icon in each line: the name, and its regular outline in the third column."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    rows = (line.rstrip('\n').split('\t') for line in open(sys.argv[1], encoding='utf-8'))
    known = {row[0]: row[2] for row in rows}
    rules = (ROOT / 'web/row_icons.js').read_text(encoding='utf-8')
    names = set(re.findall(r"/, '([a-z]+)'\]", rules)) | {'slidershorizontal'}
    for file in ('map.js', 'trainer.js'):
        names |= set(re.findall(r"ph: '([a-z]+)'", (ROOT / 'web' / file).read_text(encoding='utf-8')))
    missing = sorted(names - known.keys())
    if missing:
        raise SystemExit(f'no such icon: {missing}')
    out = json.dumps({name: known[name] for name in sorted(names)}, indent=1) + '\n'
    (ROOT / 'data/phosphor.json').write_text(out, encoding='utf-8', newline='\n')
    print(len(names), 'icons')


if __name__ == '__main__':
    main()
