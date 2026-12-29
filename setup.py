#!/usr/bin/env python3
"""Puts Leonida map on a jailbroken PS5: python setup.py <address of the PS5>

Needs an FTP server and the payload manager (pldmgr) running on the PS5. It gets the newest OpenLeonidaMenu from its own
releases on GitHub. Run it again to update.
"""
import ftplib
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

FILES = Path(__file__).resolve().parent / 'ps5'
FTP_PORTS = (2121, 1337)
MANAGER_PORT = 8084
SLOTS = '/data/pldmgr/payloads/local'
MAP_FOLDER = '/data/leonida-web'
MENU_RELEASE = 'https://api.github.com/repos/jamesst20/OpenLeonidaMenu/releases/latest'
MENU = FILES / 'openleonidamenu.elf'
PAYLOADS = {'leonidaweb': FILES / 'leonida-map.elf', 'openleonidamenu': MENU}


def get_menu():
    try:
        with urllib.request.urlopen(MENU_RELEASE, timeout=30) as answer:
            release = json.load(answer)
        url = next(file['browser_download_url'] for file in release['assets'] if file['name'].endswith('.elf'))
        with urllib.request.urlopen(url, timeout=60) as answer:
            MENU.write_bytes(answer.read())
    except (OSError, StopIteration) as error:
        sys.exit(f'Could not download OpenLeonidaMenu from GitHub: {error!r}')
    print(f'OpenLeonidaMenu {release["tag_name"]}: downloaded')


def connect(address):
    for port in FTP_PORTS:
        ftp = ftplib.FTP()
        try:
            ftp.connect(address, port, timeout=5)
            ftp.login()
            return ftp
        except (OSError, ftplib.Error):
            continue
    sys.exit(f'No FTP server answers on {address}. Start ftpsrv on the PS5 and check the address.')


def size_on_ps5(ftp, path):
    try:
        ftp.voidcmd('TYPE I')
        return ftp.size(path)
    except ftplib.Error:
        return None


def exists(ftp, folder):
    try:
        ftp.cwd(folder)
        return True
    except ftplib.Error:
        return False


def send(ftp, file, path):
    total = file.stat().st_size
    done = 0

    def progress(block):
        nonlocal done
        done += len(block)
        print(f'\r{file.name}: {100 * done // total}%', end='', flush=True)

    with open(file, 'rb') as source:
        ftp.storbinary(f'STOR {path}', source, 1 << 16, progress)
    print()


def add_payload(ftp, address, slot, file):
    """A payload that is there already keeps its folder, as the autoload list may have it."""
    if exists(ftp, f'{SLOTS}/{slot}'):
        return send(ftp, file, f'{SLOTS}/{slot}/{slot}.elf')
    manager = f'http://{address}:{MANAGER_PORT}'
    request = urllib.request.Request(f'{manager}/manage:upload?filename={slot}.elf&mode=new', file.read_bytes(),
                                     {'Origin': manager, 'X-PLDMGR-Request': '1',
                                      'Content-Type': 'application/octet-stream'})
    try:
        urllib.request.urlopen(request, timeout=60).read()
    except (urllib.error.URLError, OSError) as error:
        sys.exit(f'The payload manager did not take {file.name}: {error}')
    print(f'{file.name}: added to the payload manager')


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    address = sys.argv[1]
    ftp = connect(address)
    get_menu()
    if not exists(ftp, MAP_FOLDER):
        ftp.mkd(MAP_FOLDER)
    tiles = FILES / 'tiles.bin'
    if size_on_ps5(ftp, f'{MAP_FOLDER}/tiles.bin') == tiles.stat().st_size:
        print('tiles.bin: already there')
    else:
        send(ftp, tiles, f'{MAP_FOLDER}/tiles.bin')
    for slot, file in PAYLOADS.items():
        add_payload(ftp, address, slot, file)
    ftp.quit()
    print(f'\nDone. Start "leonidaweb" in the payload manager, start GTA VI, then open http://{address}:8113\n'
          'The first time, turn on Settings Menu > Allow external apps in the menu on the TV (R3 + D-pad Right).\n'
          'If it was running before the update, restart the PS5 first.')


if __name__ == '__main__':
    main()
