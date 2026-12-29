# Command order and preview lifetime

## User-visible behavior

Quick edits to a control are applied in click order. For example, three increments from zero send 1, 2 and 3. Repeated typing in menu search preserves usable result controls. Returning to the same page after switching to the map resumes preview loading.

## Code and interfaces

- [web/menu_queue.js](../../web/menu_queue.js) provides `createMenuQueue()` with `load`, `change` and `reset` for OpenLeonidaMenu's HTTP API (`/menu`, `/set`, `/press`). Urgent user commands execute in strict FIFO order ahead of background scans. Session resets and user edits invalidate older background responses before they can enter the cache.
- [web/trainer.js](../../web/trainer.js) binds controls and search to the queue. A queued command looks up the latest row by `id` at dispatch. A missing row or changed label/kind cancels the edit with a message. Session resets invalidate older results. Invalid responses release the queue so later commands can run.
- [web/pictures.js](../../web/pictures.js) observes visible rows, requests one PNG preview at a time from `/pic`, and enforces a 15-second deadline including body reads via `AbortController`. The cache holds up to 80 blob URLs in LRU order. Eviction and page cleanup revoke URLs.

A pending request can delay the next command until it finishes or times out. The browser cannot undo an action already accepted by the service.

## Verification

**UNIT / SYNTHETIC** [tests/test_ui_queue.mjs](../../tests/test_ui_queue.mjs) checks session resets, strict FIFO ordering, replaced rows, invalid page replies and urgent edits invalidating in-flight background refreshes.

**INTEGRATION / SYNTHETIC** [tests/test_ui_browser.mjs](../../tests/test_ui_browser.mjs) uses local HTTP and Chromium. With a 180 ms response delay, the server receives 1, 2, 3 in order. Dynamic step updates apply to focused controls. A null response leaves the next action usable. The preview check requests 90 distinct PNG images, observes URL revocation and verifies that at most 80 remain active. Navigating away during a stalled response and returning resumes preview requests.

[tests/browser_fixture.mjs](../../tests/browser_fixture.mjs) provides generated PNG previews and deterministic v1.2.0 menu responses. [tests/browser_chrome.mjs](../../tests/browser_chrome.mjs) manages the browser and its temporary profile. Live menu and device latency are outside these tests.
