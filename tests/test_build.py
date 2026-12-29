"""Build contract tests for the real catalogue and synthetic invalid inputs."""
import copy
import json
import mmap
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from progress_fixture import ROOT, build


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary.cleanup)
        cls.source = Path(temporary.name)
        for name in ('tools', 'web', 'data'):
            shutil.copytree(ROOT / name, cls.source / name)
        (cls.source / 'ps5').mkdir()
        cls.tiles = cls.source / 'ps5/tiles.bin'
        cls.tiles.symlink_to(ROOT / 'ps5/tiles.bin')

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = Path(folder.name) / 'generated'

    def run_tool(self, *args):
        return subprocess.run([sys.executable, '-B', 'tools/build_page.py', *args], cwd=self.source,
                              env={**os.environ, 'LEONIDA_BUILD': str(self.out)}, capture_output=True, text=True)

    def test_compare_standalone_and_embedded_html(self):
        build(self.out, self.source)
        page = (self.out / 'page.html').read_bytes()
        alternate = re.sub(rb'leonida-page [0-9]+', b'leonida-page 123', page, count=1)
        self.assertNotEqual(page, alternate)
        container = self.out / 'embedded'
        container.write_bytes(b'header\x00' + alternate + b'\x00footer')
        for path in (container, self.out / 'page.html'):
            result = self.run_tool('--check', path)
            self.assertEqual(result.returncode, 0, result.stderr)
        container.write_bytes(alternate.replace(b'<body>', b'<body >', 1))
        failure = self.run_tool('--check', container)
        self.assertNotEqual(failure.returncode, 0)
        self.assertIn('does not contain', failure.stderr)
        self.assertEqual((self.out / 'page.html').read_bytes(), page)

    def test_bad_catalogue_is_rejected_before_writing(self):
        path = self.source / 'data/places.json'
        original = path.read_bytes()
        self.addCleanup(path.write_bytes, original)
        places = json.loads(original)
        for error, mutate in [
            ('share a persistent key', lambda r: r.__setitem__(1, r[0])),
            ('one entry for each place', lambda r: r.pop()),
            ('Unknown category', lambda r: r[0].__setitem__(4, -1)),
            ('Invalid coordinates', lambda r: r[0].__setitem__(2, None)),
        ]:
            with self.subTest(error=error):
                modified = copy.deepcopy(places)
                mutate(modified['places']['rows'])
                path.write_text(json.dumps(modified))
                result = self.run_tool()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)
                self.assertFalse(self.out.exists())

    def test_translation_regressions_stop_the_build(self):
        path = self.source / 'web/i18n_uk.json'
        original = path.read_text()
        self.addCleanup(path.write_text, original)
        data = json.loads(original)
        del data['ctx']['filter']['Clear']
        cases = [
            ('Duplicate translation key', original.replace('"dict": {', '"dict": { "Map": "Інша карта",', 1)),
            ('Unpaired translation', json.dumps(data)),
            ('Invalid translation', original.replace('"Карта Леоніди"', '"  "', 1)),
        ]
        for message, broken in cases:
            with self.subTest(message=message):
                path.write_text(broken)
                result = self.run_tool()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse(self.out.exists())

    def test_incomplete_tile_index(self):
        original = self.tiles
        with original.open('rb') as src:
            header = src.read(148)
        # Replace only the fixture symlink. Never write through it to the real map.
        original.unlink()
        self.addCleanup(original.symlink_to, ROOT / 'ps5/tiles.bin')
        self.addCleanup(original.unlink, missing_ok=True)
        original.write_bytes(header)
        result = self.run_tool()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('incomplete tile index', result.stderr)
        self.assertFalse(self.out.exists())

    def test_matching_but_incomplete_locales_are_rejected(self):
        for lang in ('ru', 'uk'):
            path = self.source / f'web/i18n_{lang}.json'
            self.addCleanup(path.write_bytes, path.read_bytes())
            data = json.loads(path.read_text())
            data.pop('units')
            path.write_text(json.dumps(data))
        result = self.run_tool()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Invalid translation sections', result.stderr)
        self.assertFalse(self.out.exists())

    def test_real_tile_table_and_jpeg_boundaries(self):
        with self.tiles.open('rb') as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
            self.assertEqual(data[:5], b'LMAP1')
            count = 0
            for y0, y1, x0, x1, slot in struct.iter_unpack('<5I', data[8:148]):
                self.assertEqual(slot, count)
                count += (y1 - y0 + 1) * (x1 - x0 + 1)
            end = 148 + 8 * count
            self.assertGreater(count, 0)
            self.assertLess(end, len(data))
            for start, size in struct.iter_unpack('<II', data[148:end]):
                if not size:
                    continue
                self.assertGreaterEqual(start, end)
                self.assertLessEqual(size, 400000)
                self.assertLessEqual(start + size, len(data))
                self.assertEqual(data[start:start + 2], b'\xff\xd8')
                self.assertEqual(data[start + size - 2:start + size], b'\xff\xd9')
