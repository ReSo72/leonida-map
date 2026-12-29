import json
import shutil
import socket
import socketserver
import subprocess
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from progress_fixture import ROOT, ProgressServer, build


class ProgressTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.catalogue = Path(folder.name)
        build(cls.catalogue)

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        self.server = ProgressServer(self.folder, self.catalogue)
        self.legacy = self.folder / 'marks.bin'
        self.file = self.folder / 'marks-v2.txt'

    def test_import_short_file_keeps_every_readable_mark(self):
        old = bytes(51 if i % 21 == 0 else 48 for i in range(2115))
        self.legacy.write_bytes(old)
        self.assertEqual(self.server.api.progress_open(), 1)
        self.assertEqual(self.server.request('/marks')[2], old + b'0')
        self.assertEqual(self.legacy.read_bytes(), old)
        self.assertEqual(self.server.mark(2115, 1, 1)[0], 200)
        self.assertEqual(self.legacy.read_bytes(), old)

    def test_invalid_legacy_is_not_overwritten(self):
        self.legacy.write_bytes(b'01234')
        self.assertEqual(self.server.api.progress_open(), 0)
        self.assertEqual(self.server.request('/marks')[0], 500)
        self.assertEqual(self.server.mark(0, 1, 1)[0], 500)
        self.assertEqual(self.legacy.read_bytes(), b'01234')
        self.assertFalse(self.file.exists())

    def test_invalid_new_file_never_falls_back_to_old_data(self):
        self.legacy.write_bytes(b'3210')
        self.file.write_bytes(b'LMARK2\npart')
        self.assertEqual(self.server.api.progress_open(), 0)
        self.assertEqual(self.file.read_bytes(), b'LMARK2\npart')

    def test_cut_at_whole_record_is_not_mistaken_for_catalogue_growth(self):
        self.assertEqual(self.server.api.progress_open(), 1)
        data = self.file.read_bytes()
        truncated = data[:data.index(b'\n', 8) + 1]
        other = ProgressServer(self.folder / 'reopened', self.catalogue)
        target = other.path / self.file.name
        target.write_bytes(truncated)
        self.assertEqual(other.api.progress_open(), 0)
        self.assertEqual(target.read_bytes(), truncated)

    def test_override_requires_complete_compatible_page(self):
        page = (self.catalogue / 'page.html').read_bytes()
        key = self.server.catalogue.encode()
        check = self.server.api.check_page
        self.assertGreater(check(page, len(page)), 0)
        for wrong in (page[:-10], page[:24], page.replace(key, b'0' * 16, 1),
                      page.replace(b'leonida-progress 2', b'leonida-progress 1', 1)):
            self.assertEqual(check(wrong, len(wrong)), 0)

    def test_independent_flags_and_idempotent_retry(self):
        self.assertEqual(self.server.api.progress_open(), 1)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda bit: self.server.mark(998, bit, 1), [1, 2]))
        self.assertEqual([r[0] for r in results], [200, 200])
        self.assertEqual(self.server.request('/marks')[2][998:999], b'3')
        self.assertEqual(json.loads(self.server.mark(998, 1, 1)[2])['value'], 3)
        self.assertEqual(json.loads(self.server.mark(998, 1, 0)[2])['value'], 2)
        self.assertEqual(self.server.request('/mark?n=998&v=0', b'')[0], 400)
        self.assertEqual(self.server.request('/marks')[2][998:999], b'2')

    def test_reordered_catalogue_preserves_identity(self):
        self.assertEqual(self.server.api.progress_open(), 1)
        self.assertEqual(self.server.mark(0, 1, 1)[0], 200)
        self.assertEqual(self.server.mark(1550, 2, 1)[0], 200)
        source = self.folder / 'source'
        for name in ('data', 'tools', 'web'):
            shutil.copytree(ROOT / name, source / name)
        (source / 'ps5').mkdir()
        (source / 'ps5/tiles.bin').symlink_to(ROOT / 'ps5/tiles.bin')
        path = source / 'data/places.json'
        places = json.loads(path.read_text())
        rows = places['places']['rows']
        rows[0], rows[1] = rows[1], rows[0]
        rows.append(['New place', 1, 2, 3, 0])
        path.write_text(json.dumps(places))
        path = source / 'data/place_labels.json'
        labels = json.loads(path.read_text())
        labels[0], labels[1] = labels[1], labels[0]
        labels.insert(1550, 0)
        path.write_text(json.dumps(labels))
        new_build = self.folder / 'changed'
        build(new_build, source)
        changed = ProgressServer(self.folder / 'restarted', new_build)
        shutil.copy(self.file, changed.path)
        self.assertEqual(changed.api.progress_open(), 1)
        flags = changed.request('/marks')[2]
        self.assertEqual(len(flags), 2117)
        self.assertEqual(flags[:2], b'01')
        self.assertEqual(flags[1550:1552], b'02')
        self.assertEqual(changed.request(f'/mark?n=1&bit=1&v=0&c={self.server.catalogue}', b'')[0], 400)

    def test_conflict_and_retry(self):
        status, headers, data = self.server.request('/notes')
        self.assertEqual((status, data), (200, b'{}'))
        clients = [b'{"pins":[["A",2,3]]}', b'{"pins":[["B",8,9]]}']
        with ThreadPoolExecutor(max_workers=2) as pool:
            replies = list(pool.map(lambda body: self.server.request('/notes', body, {'If-Match': headers['ETag']}),
                                    clients))
        self.assertEqual(sorted(r[0] for r in replies), [200, 412])
        i = int(replies[1][0] == 200)
        _, current, saved = self.server.request('/notes')
        self.assertEqual(saved, clients[i])
        self.assertEqual(current['ETag'], replies[i][1]['ETag'])
        merged = b'{"pins":[["A",2,3],["B",8,9]]}'
        self.assertEqual(self.server.request('/notes', merged, {'If-Match': current['ETag']})[0], 200)
        self.assertEqual(self.server.request('/notes')[2], merged)
        self.assertEqual(self.server.request('/notes', b'{}')[0], 428)
        self.assertEqual(self.server.request('/notes')[2], merged)

    def test_failed_file_replacement_keeps_notes_and_version(self):
        notes = self.folder / 'notes.json'
        original = b'{"pins":[["House",1,2]]}'
        notes.write_bytes(original)
        tag = self.server.request('/notes')[1]['ETag']
        (self.folder / 'notes.json.new').mkdir()
        self.assertEqual(self.server.request('/notes', b'{}', {'If-Match': tag})[0], 500)
        self.assertEqual(notes.read_bytes(), original)
        self.assertEqual(self.server.request('/notes')[1]['ETag'], tag)

    def test_readable_notes_keep_whitespace_and_bad_files_survive_failed_saves(self):
        notes = self.folder / 'notes.json'
        original = b'\n { "pins": [] }\r\n'
        notes.write_bytes(original)
        status, headers, body = self.server.request('/notes')
        self.assertEqual((status, body), (200, original))
        for damaged in (b'', b'{"pins":', b'{\x00}', b' ' * 32769):
            notes.write_bytes(damaged)
            self.assertEqual(self.server.request('/notes')[0], 500)
            self.assertEqual(self.server.request('/notes', b'{}', {'If-Match': headers['ETag']})[0], 500)
            self.assertEqual(notes.read_bytes(), damaged)

    def test_client_and_server(self):
        self.run_client('progress_client.mjs')

    def test_two_browser_tabs_and_native_progress(self):
        self.run_client('progress_browser.mjs')
        self.assertEqual(self.server.request('/marks')[2][998:999], b'3')
        notes = json.loads((self.folder / 'notes.json').read_bytes())
        self.assertEqual(sorted(p[0] for p in notes['pins']), ['Точка А', 'Точка Б'])

    def run_client(self, script):
        self.assertEqual(self.server.api.progress_open(), 1)
        api = self.server.api
        html = (self.catalogue / 'page.html').read_bytes()
        font = (ROOT / 'web/archivo-latin.woff2').read_bytes()

        class Handler(socketserver.BaseRequestHandler):
            def handle(self):
                api.handle_test_page(self.request.fileno(), html, len(html), font, len(font))

        with socketserver.ThreadingTCPServer(('127.0.0.1', 0), Handler) as server:
            worker = threading.Thread(target=server.serve_forever)
            worker.start()
            try:
                subprocess.run(['node', f'tests/{script}', str(server.server_address[1]),
                                self.server.catalogue], cwd=ROOT, check=True, timeout=30)
            finally:
                server.shutdown()
                worker.join()

    def test_note_size_limit_preserves_previous_file(self):
        tag = self.server.request('/notes')[1]['ETag']
        body = b'{"data":"' + b'a' * (32768 - 11) + b'"}'
        status, headers, _ = self.server.request('/notes', body, {'If-Match': tag})
        self.assertEqual(status, 200)
        self.assertEqual(self.server.request('/notes', body[:10] + b'a' + body[10:],
                                             {'If-Match': headers['ETag']})[0], 400)
        self.assertEqual(self.server.request('/notes')[2], body)

    def test_complete_response_does_not_require_eof(self):
        client, host = socket.socketpair()
        with client, host, ThreadPoolExecutor(max_workers=1) as pool:
            done = pool.submit(self.server.api.read_message, host.fileno())
            try:
                client.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n{"x"')
                client.sendall(b':1}')
                self.assertEqual(done.result(timeout=1), 7)
            finally:
                client.shutdown(socket.SHUT_WR)

    def test_incomplete_response_is_rejected(self):
        client, host = socket.socketpair()
        with client, host:
            client.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n{}')
            client.shutdown(socket.SHUT_WR)
            self.assertEqual(self.server.api.read_message(host.fileno()), 0)
