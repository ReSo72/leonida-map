# Progress shared by multiple browsers

The map stores starred and found flags, personal pins and mission history independently of the game save. A change on one device should keep unrelated edits from another device.

## Code and interfaces

- [tools/build_page.py](../../tools/build_page.py) assigns each spot a key. It takes the first 16 hex digits of the SHA-256 digest of a compact UTF-8 JSON array containing kind, original name, X and Y. A separate digest identifies the ordered keys.
- [src/progress.c](../../src/progress.c) and [src/progress.h](../../src/progress.h) implement file storage. On first use, an existing `marks.bin` can be imported when the legacy order matches. Each available digit must be 0 to 3. Missing trailing positions start at zero. The legacy file stays unchanged.
- [src/progress_api.c](../../src/progress_api.c) and [src/progress_api.h](../../src/progress_api.h) handle the HTTP routes. [src/http_io.c](../../src/http_io.c) and [src/http_io.h](../../src/http_io.h) read fixed-length messages and send tagged replies.
- [web/progress.js](../../web/progress.js) queues independent changes and retries note conflicts. [web/map.js](../../web/map.js) connects the controls, shows errors and refreshes progress on visibility changes and about every 15 seconds while connected and visible.

### Flags

`GET /marks` returns a digit per catalogue position. Bit 1 means starred and bit 2 means found. A POST names the position, one bit, its desired value and the catalogue ID. All browser POST requests include `X-Leonida: 1`.

For example, `POST /mark?n=998&bit=2&v=1&c=cf6081f60ece055c` sets found for Juice Loose in this catalogue. If it was starred, the result is `{"ok":true,"value":3}`. Repeating the request leaves the same flags. A lock protects the read and update. The client orders requests per spot and restores the last confirmed flags on failure.

`marks-v2.txt` has a `LMARK2` header and an `END` footer. Each fixed-width row contains a persistent key, a space, a digit and a newline. The service indexes rows at startup, retains removed keys, appends new keys and writes one digit per change. Invalid or unreadable data disables flag writes. A renamed or moved spot gets a new key. The file limit is 1 MiB.

### Pins and mission history

`GET /notes` returns the JSON object and an `ETag`. `POST /notes` sends a replacement with `If-Match`. A missing revision returns 428. A stale revision returns 412. The client fetches the latest snapshot and reapplies its pending operations, retrying up to four conflicts in a sync. The server serializes revision checks and replaces `notes.json` by renaming a completed temporary file.

Pins use `[name, x, y, id]`. Older three-column pins receive deterministic IDs on import. Two pins can have the same coordinates. Renaming a deleted pin leaves it deleted. For two renames of a surviving pin the last accepted edit wins. The client merges player flags for the same mission and keeps up to 300 mission rows.

Additions and removals trigger an immediate flush. Typing a name coalesces unsent edits for 300 ms. Blur, page hide and switching away also request a flush. A reload can recover pending edits from `sessionStorage` in the same tab. Closing the tab while offline or disabling storage can lose unsent edits. The notes limit is 32,768 UTF-8 bytes. The C side checks size and the outer object delimiters. The browser parses JSON and validates rows. A successful write does not guarantee durability after an abrupt loss of power.

## Host verification

| Coverage | Result |
| --- | --- |
| **UNIT / SYNTHETIC** [tests/test_ui_progress.mjs](../../tests/test_ui_progress.mjs) | Pending edit recovery, rename coalescing, invalid snapshots and failure after two rapid clicks passed. |
| **INTEGRATION / SYNTHETIC** [tests/test_progress.py](../../tests/test_progress.py) | The 2,115-byte legacy fixture kept 101 marked entries and gained one zero. Reordering and adding a place preserved identities. A truncated new file was left untouched. A 32,768-byte object was accepted. One extra byte failed without replacing the previous file. |
| **INTEGRATION / SYNTHETIC** [tests/progress_client.mjs](../../tests/progress_client.mjs) | Two clients merged mission flags to 3. A subsequent edit retained the 201st pin. A simulated failed rename was recovered on reload. |
| **INTEGRATION / SYNTHETIC** [tests/progress_browser.mjs](../../tests/progress_browser.mjs) | Two Chromium tabs using the native handlers retained both flags for Juice Loose and two distinct same-coordinate pins through reloads. |

The catalogue is from the repository. Progress files, requests and game state were generated locally to avoid touching a user's saved data.
