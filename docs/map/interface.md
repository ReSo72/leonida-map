# Map, search and language selection

## Using the interface

Choose **English**, **Русский**, or **Українська** under the title. Initial language is detected from the browser (`ru` / `uk` use the matching locale; all other locales default to English). The choice takes effect immediately and is stored as `leonidaLang` in local storage if available. For example, select **Українська**, open **Місця** and search for `Магазини одягу`. The English and Russian category names find the same entries without switching the interface again.

## Implementation

- [web/index.html](../../web/index.html) defines the language picker, original strings and accessible labels. [web/i18n.js](../../web/i18n.js) selects the language, formats counts and distances, resolves ambiguous terms and builds multilingual search text. The language codes are `ru`, `uk` and `en`.
- [web/i18n_ru.json](../../web/i18n_ru.json) and [web/i18n_uk.json](../../web/i18n_uk.json) each contain 2,652 base entries, 18 unit entries and eight context groups. [tools/build_page.py](../../tools/build_page.py) verifies paired keys and embeds the tables. English uses the original strings.
- [web/map.js](../../web/map.js) preserves user pin names, reuses row elements by item identity and caches SVG templates. The initial list contains up to 200 items. Each expansion appends up to 200 and focuses the first new row. [web/style.css](../../web/style.css) lets the browser defer layout for off-screen catalogue rows and places layers and map controls in the same grid.
- [web/trainer.js](../../web/trainer.js) uses original menu values for actions, translated labels for display and all three languages for search. Unknown dynamic labels and proper names can remain in the source language.

## Verification

**UNIT** [tests/test_ui_i18n.mjs](../../tests/test_ui_i18n.mjs) checks translations, units, plural forms, context and language changes. **INTEGRATION** [tests/test_ui_uk.mjs](../../tests/test_ui_uk.mjs) and [tests/test_ui_browser.mjs](../../tests/test_ui_browser.mjs) use Chromium with the real catalogue and synthetic status, menu and progress responses. All three languages passed geometry checks from 320 through 1,440 CSS pixels, including counts of 12 and 2,116. The Ukrainian preference survived a reload. A failed removal showed an error without first announcing success.

A separate browser check found the same 93 item IDs for `Магазини одягу`, `Магазины одежды` and `Clothing Stores`. Seven expansions reached all 1,550 places on desktop and phone-sized views. The first new row retained visible focus each time. The phone checks used browser emulation.

### Measurements during the list rewrite

Chromium 159 on Linux used a visible 1,280 × 633 viewport, Russian UI, near sorting, repository tiles and catalogue, and a fixed synthetic position of (−1900, 600). The baseline included the existing uncommitted Russian UI. Measurements cover synchronous work through a read of `scrollHeight`. They exclude network delay, first opening, paint and layout deferred until scrolling.

| Operation | Baseline median | Revised median |
| --- | ---: | ---: |
| Refresh 200 visible-list entries | 50.8–53.8 ms | 0.9–1.0 ms |
| Refresh 1,550 expanded entries | 397.3–448.6 ms | 3.2–3.9 ms |
| Change query to `Магаз`, 165 results | 44.5 ms | 5.9 ms |
| Change query to `Заправки`, 45 results | 23.2 ms | 4.6 ms |

Refresh ranges give the medians of two nine-sample runs, each after three warmups. Query timings use nine samples per query after two warmups, alternating the inputs. Absolute times vary with the host. The suite reports timing as a diagnostic and checks actual node reuse, sort order, focus, scroll position and progress.
