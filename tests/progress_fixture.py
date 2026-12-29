"""Host-side fixture. No PS5 SDK or network connection is needed."""
import ctypes
import http.client
import os
import re
import socket
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(directory, source=ROOT):
    subprocess.run([sys.executable, '-B', 'tools/build_page.py'], check=True, cwd=source,
                   env={**os.environ, 'LEONIDA_BUILD': str(directory)})


class ProgressServer:
    def __init__(self, directory, catalogue=None):
        self.path = directory
        self.path.mkdir(exist_ok=True)
        if not catalogue:
            catalogue = directory / 'generated'
            build(catalogue)
        header = (catalogue / 'catalogue.h').read_text()
        self.catalogue = re.search(r'CATALOGUE_ID "(.+)"', header)[1]
        lib = directory / 'progress.so'
        subprocess.run([os.environ.get('HOST_CC', 'cc'), '-std=gnu17', '-Wall', '-Wextra', '-Werror',
                        '-O2', '-shared', '-fPIC', '-pthread', '-Isrc', f'-I{catalogue}',
                        f'-DMAP_DIRECTORY="{directory}"', 'src/progress.c', 'src/progress_api.c',
                        'src/http_io.c', 'tests/progress_socket.c', '-o', str(lib)], cwd=ROOT, check=True)
        self.api = ctypes.CDLL(str(lib))
        self.api.handle_progress.restype = None
        self.api.handle_test_page.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_size_t,
                                              ctypes.c_char_p, ctypes.c_size_t]
        self.api.handle_test_page.restype = None
        self.api.read_message.restype = ctypes.c_size_t
        self.api.check_page.argtypes = [ctypes.c_char_p, ctypes.c_size_t]
        self.api.check_page.restype = ctypes.c_long

    def request(self, path, body=None, headers=None):
        method = 'GET' if body is None else 'POST'
        body = body or b''
        fields = {'Host': '127.0.0.1', 'X-Leonida': '1', 'Content-Length': str(len(body)), **(headers or {})}
        lines = [f'{method} {path} HTTP/1.1', *(f'{k}: {v}' for k, v in fields.items()), '', '']
        client, host = socket.socketpair()
        with client, host:
            client.settimeout(2)
            client.sendall('\r\n'.join(lines).encode() + body)
            client.shutdown(socket.SHUT_WR)
            self.api.handle_progress(host.fileno())
            host.shutdown(socket.SHUT_WR)
            with http.client.HTTPResponse(client) as response:
                response.begin()
                return response.status, response.headers, response.read()

    def mark(self, index, bit, value):
        return self.request(f'/mark?n={index}&bit={bit}&v={value}&c={self.catalogue}', b'')
