# Leonida Map data flow

## Build and compatibility

[tools/build_page.py](../tools/build_page.py) validates the place and secret rows, labels, icons, tile ranges and both translation tables. It combines the markup, styles, scripts and catalogue into `build/page.html`. The page requests fonts, tiles, live data and progress from the service.

The same build writes `catalogue.h` with the counts, storage limit and order ID, `spots.h` with the coordinates and `mark_keys.h` with persistent keys. [src/main.c](../src/main.c) and [src/progress.c](../src/progress.c) use those generated headers. The [Makefile](../Makefile) tracks `ps5/tiles.bin` alongside the web and catalogue inputs.

| Local task | Command |
| --- | --- |
| Generate the page and headers | `make page` |
| Generate in a separate directory | `LEONIDA_BUILD=/tmp/map-preview make page` |
| Compare the default HTML to the sources | `make check-page` |
| Compare an existing file containing HTML | `make check-page PAGE_FILE=/path/to/file` |
| Run host checks | `make test` |

The comparison ignores the page timestamp and checks the embedded HTML bytes only. It cannot verify compiled code or device compatibility. The current source uses progress protocol 2. [src/page_check.h](../src/page_check.h) checks the timestamp, protocol, catalogue ID and closing HTML tag before the new service accepts a page override. Older services cannot provide the new progress API.

## Runtime

1. [src/main.c](../src/main.c) routes requests. [src/http_io.c](../src/http_io.c) retains body bytes received with the headers and reads the remainder up to `Content-Length`. A complete fixed-length response can finish with the connection still open.
2. [Progress](map/progress.md) connects the browser to a file store through the C handlers. Flag changes are independent. Pin edits and mission history use a content revision.
3. [Map and languages](map/interface.md) covers lookup by context, search across three languages, accessible controls and incremental list updates.
4. [Menu and previews](map/menu.md) covers FIFO command order, session invalidation, bounded LRU preview caching and cancellation of preview requests.

## Verification

Use Python 3.10 or later, a POSIX C compiler with pthreads, Node.js 22 or later and a local Chrome or Chromium executable. `HOST_CC` and `CHROME_BIN` select the host compiler and browser. The test suite uses temporary directories, local sockets and fresh browser profiles.

- **INTEGRATION with repository data** — [tests/test_build.py](../tests/test_build.py) checked 1,550 places, 566 secrets, and all 31,022 tile entries for bounds and JPEG start and end markers. The check does not decode each JPEG.
- **SYNTHETIC negatives** — the build rejected duplicate spot keys, category and coordinate errors, mismatched labels, an incomplete tile index, missing dictionary sections, duplicate or empty translations and missing context entries. Changing the embedded page body made comparison fail. A timestamp-only change passed.
- **INTEGRATION with synthetic messages** — [tests/test_progress.py](../tests/test_progress.py) checked that a seven-byte body in two writes completed before socket shutdown. An early end after two bytes failed. Truncated and incompatible page overrides were refused.

The host suite passes 21 Python and 27 Node.js tests. The portable C modules run on Linux and the full PS5 ELF compiles cleanly with the PS5 Payload SDK.
