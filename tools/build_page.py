#!/usr/bin/env python3
"""Build the web page and the matching C catalogue in build/."""
import argparse
import hashlib
import json
import math
import os
import re
import struct
import time
from pathlib import Path

from icons import ACTS, CATS, P

ROOT = Path(__file__).resolve().parent.parent
BUILD = Path(os.environ.get('LEONIDA_BUILD', ROOT / 'build'))
LEVELS = 7
NO_HEIGHT = -100000
NOTES_MAX = 32768
# The unversioned marks.bin is positional. Only import it for the original catalogue.
LEGACY_ORDER = 'cf6081f60ece055cf9097dbe3312e125cb664dbb32cf870ac4f9a5236e7adcdb'


def read(path):
    return (ROOT / path).read_text(encoding='utf-8')


def translations():
    """Reject lost keys before building a page, including nested context overrides."""
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise SystemExit(f'Duplicate translation key: {key}')
            result[key] = value
        return result

    def compare(ru, uk, path):
        if isinstance(ru, dict) and isinstance(uk, dict):
            missing = set(ru) ^ set(uk)
            if missing:
                raise SystemExit(f'Unpaired translation in {path}: {sorted(missing)[0]}')
            for key in ru:
                compare(ru[key], uk[key], f'{path}.{key}')
        elif not all(isinstance(s, str) and s.strip() for s in (ru, uk)):
            raise SystemExit(f'Invalid translation in {path}')

    tables = {lang: json.loads(read(f'web/i18n_{lang}.json'), object_pairs_hook=unique)
              for lang in ('ru', 'uk')}
    for lang, table in tables.items():
        if not isinstance(table, dict) or set(table) != {'dict', 'units', 'ctx'} or not all(
            isinstance(section, dict) and section for section in table.values()
        ):
            raise SystemExit(f'Invalid translation sections for {lang}')
    compare(tables['ru'], tables['uk'], 'translations')
    return tables


def inline_json(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')


def markers():
    """The game's id of a map marker -> [kind, name, icon], for those that the page shows."""
    own_names = json.loads(read('data/marker_names.json'))
    rides = {'car': 'Car', 'boat': 'Boat', 'plane': 'Plane', 'helicopter': 'Helicopter',
             'motorcycle': 'Motorcycle', 'bicycle': 'Bicycle'}
    ride_icons = {'car': 'car', 'boat': 'boat', 'plane': 'plane', 'helicopter': 'heli'}
    out = {}

    def word(text):
        return text.upper() if len(text) < 3 and text not in ('dr', 'of') else text.capitalize()

    ids = {}
    for line in read('data/marker_ids.txt').splitlines():
        number, full = line.split()
        ids[int(number, 16)] = full.lower()
    for number, full in ids.items():
        name = full.removeprefix('blip_')

        def say(text):
            return own_names.get(full) or ' '.join(word(part) for part in text.split('_'))

        if name == 'mission_unknown':
            out[number] = ['m', 'Unknown', 'ask']
        elif name.startswith('mission_heist'):
            out[number] = ['m', say(name[8:]), 'mask']
        elif name.startswith('mission_cash'):
            out[number] = ['m', say(name[8:]), 'cash']
        elif name.startswith('mission_'):
            out[number] = ['m', say(name[8:]), '']  # the page shows the first letter of the person
        elif name.startswith('heist_'):
            out[number] = ['m', say(name), 'mask']
        elif name.startswith('objective'):
            out[number] = ['m', 'Objective', 'flag']
        elif name.startswith('robbery_'):
            out[number] = ['a', say(name), 'mask']
        elif name.startswith(('activity_', 'ambient_activity_')):
            what = name.replace('ambient_', '').replace('activity_', '')
            out[number] = ['a', say(what), next((v for k, v in ACTS if what.startswith(k)), 'ticket')]
        elif name in rides:
            out[number] = ['v', rides[name], ride_icons.get(name, 'bike')]
        elif name == 'waypoint':
            out[number] = ['w', 'Waypoint', 'pin']
    return out


def tile_ranges():
    with open(ROOT / 'ps5/tiles.bin', 'rb') as file:
        head = file.read(8 + LEVELS * 20)
        file_size = os.fstat(file.fileno()).st_size
    if len(head) != 8 + LEVELS * 20 or head[:5] != b'LMAP1':
        raise SystemExit('ps5/tiles.bin is not the map')
    slots = 0
    ranges = []
    for y0, y1, x0, x1, start in struct.iter_unpack('<5I', head[8:]):
        if start != slots or x1 < x0 or y1 < y0:
            raise SystemExit('ps5/tiles.bin has invalid tile ranges')
        slots += (y1 - y0 + 1) * (x1 - x0 + 1)
        ranges.append((y0, y1, x0, x1))
    if len(head) + slots * 8 > file_size:
        raise SystemExit('ps5/tiles.bin has an incomplete tile index')
    return ranges


def catalogue(places, labels):
    """Keep the wire order separate from the persistent key for each spot."""
    keys, lines = [], []
    for kind in ('places', 'secrets'):
        for name, x, y, z, cat in places[kind]['rows']:
            if type(cat) is not int or not 0 <= cat < len(places[kind]['cats']):
                raise SystemExit(f'Unknown category for {name}')
            if not all(type(v) in (int, float) and math.isfinite(v) for v in (x, y, z if z is not None else 0)):
                raise SystemExit(f'Invalid coordinates for {name}')
            identity = json.dumps([kind, name, float(x), float(y)], ensure_ascii=False, separators=(',', ':'))
            keys.append(hashlib.sha256(identity.encode()).hexdigest()[:16])
            lines.append(f'    {{{x:.2f}f, {y:.2f}f, {NO_HEIGHT if z is None else z:.2f}f}},')
    if len(keys) != len(labels):
        raise SystemExit('data/place_labels.json needs one entry for each place')
    if len(keys) != len(set(keys)):
        raise SystemExit('Two spots share a persistent key. Give them distinct names or coordinates.')
    order = hashlib.sha256(''.join(keys).encode()).hexdigest()
    header = ('/* Generated by tools/build_page.py. */\n#pragma once\n'
              f'#define PLACE_COUNT {len(places["places"]["rows"])}\n'
              f'#define SECRET_COUNT {len(places["secrets"]["rows"])}\n'
              '#define MARK_N (PLACE_COUNT + SECRET_COUNT)\n'
              f'#define NOTES_MAX {NOTES_MAX}\n'
              f'#define CATALOGUE_ID "{order[:16]}"\n'
              f'#define LEGACY_ORDER {int(order == LEGACY_ORDER)}\n')
    return order[:16], {
        'catalogue.h': header,
        'spots.h': '#pragma once\n#include "catalogue.h"\nstatic const float spots[MARK_N][3] = {\n'
                   + '\n'.join(lines) + '\n};\n',
        'mark_keys.h': '#pragma once\n#include "catalogue.h"\nstatic const char mark_keys[MARK_N][17] = {\n'
                       + ''.join(f'    "{key}",\n' for key in keys) + '};\n',
    }


def generate():
    places = json.loads(read('data/places.json'))
    labels = json.loads(read('data/place_labels.json'))
    order, files = catalogue(places, labels)
    unknown = {c for kind in places.values() for c in kind['cats'] if c.split(':')[0] not in CATS}
    if unknown:
        raise SystemExit(f'tools/icons.py has no icon for {unknown}')

    data = {
        'catalogue': order, 'notesMax': NOTES_MAX,
        'data': {kind: {'cats': v['cats'], 'rows': [[n, x, y, cat] for n, x, y, _, cat in v['rows']]}
                 for kind, v in places.items()},
        'tiles': tile_ranges(), 'markers': markers(), 'icons': P, 'kinds': CATS, 'labels': labels,
        'phosphor': json.loads(read('data/phosphor.json')),
    }
    modules = ('i18n', 'progress', 'map', 'row_icons', 'pictures', 'menu_queue', 'trainer')
    script = '\n'.join(read(f'web/{name}.js') for name in modules) + '\nstart();\n'
    page = read('web/index.html')
    for mark, value in (('/*VER*/0', str(int(time.time()))),
                        ('/*CATALOGUE*/', order),
                        ('/*CSS*/', read('web/style.css') + read('web/trainer.css')),
                        ('/*JS*/', script), ('/*TRANSLATIONS*/ null', inline_json(translations())),
                        ('/*PAGE_DATA*/ null', inline_json(data))):
        if page.count(mark) != 1:
            raise SystemExit(f'{mark} has to be in the page once')
        page = page.replace(mark, value)
    return {**files, 'page.html': page}


def check_page(path, expected):
    """Compare generated HTML with a standalone page or a file embedding it."""
    if not path.is_file():
        raise SystemExit(f'Missing file: {path}')
    version = rb'<!--leonida-page [0-9]+-->'
    expected = re.sub(version, b'', expected.encode('utf-8'), count=1)
    data = path.read_bytes()
    if not re.search(version, data) or expected not in re.sub(version, b'', data, count=1):
        raise SystemExit(f'{path} does not contain the page generated by these sources')
    print(f'{path} contains the current page (build timestamp ignored)')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', type=Path, metavar='FILE',
                        help='check the HTML in an existing file without changing the build directory')
    args = parser.parse_args()
    outputs = generate()
    if args.check:
        return check_page(args.check, outputs['page.html'])
    BUILD.mkdir(parents=True, exist_ok=True)
    for filename, content in outputs.items():
        (BUILD / filename).write_text(content, encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()
