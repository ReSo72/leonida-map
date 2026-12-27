#!/usr/bin/env python3
"""Lets a payload start on firmware that the PS5 payload SDK v0.50 does not know yet, such as 14.40.

The start code of the SDK compares the firmware with those it knows, and gives up on others:

    cmp ebx, 0x14220000
    je  known
    jmp unknown

This turns the last jump into one to `known`.
"""
import re
import struct
import sys
from pathlib import Path

LAST_CHECK = re.compile(rb'\x81\xfb\x00\x00\x22\x14\x0f\x84(....)\xe9(....)', re.S)
JUMP_SIZE = 5

path = Path(sys.argv[1])
code = bytearray(path.read_bytes())
found = list(LAST_CHECK.finditer(code))
if len(found) != 1:
    sys.exit(f'{path}: found the firmware check {len(found)} times. A newer SDK may not need this.')
to_known, = struct.unpack('<i', found[0][1])
code[found[0].start(2):found[0].end(2)] = struct.pack('<i', to_known - JUMP_SIZE)
path.write_bytes(code)
