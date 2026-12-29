import test from 'node:test';
import assert from 'node:assert/strict';
import { startFixture, stopFixture } from './browser_fixture.mjs';

let mock;
let chrome;
test.before(async () => {
  ({ mock, chrome } = await startFixture());
});
test.after(() => stopFixture(chrome, mock));

async function waitForRequest(started, description) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('No request for ' + description)), 5000);
  });
  try {
    return await Promise.race([started, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

test('1. Trainer preserves FIFO 1->2->3 under delay, handles mid-queue parameter changes, and ignores stale delayed responses', async () => {
  mock.resetPages();
  mock.state.rowLog = [];
  mock.state.menuLog = [];
  mock.state.rowDelayMs = 180;
  mock.state.onAction = null;
  mock.state.onMenu = null;

  const page = await chrome.newPage(1280, 720);
  try {
    await page.goto(`${mock.url}/#trainer`, `localStorage.leonidaLang = 'ru';`);
    await page.client.eval(`new Promise((resolve, reject) => {
      const t0 = Date.now();
      const poll = () => {
        if (document.querySelector('#rows li .stepper button:last-child')) return resolve();
        if (Date.now() - t0 > 5000) return reject(new Error('Trainer rows did not render'));
        setTimeout(poll, 30);
      };
      poll();
    })`);

    /* Click '+' three times rapidly (0 -> 1 -> 2 -> 3) and blur immediately */
    const afterClicks = await page.client.eval(`(() => {
      const row = document.querySelector('#rows li');
      const inc = row.querySelector('.stepper button:last-child');
      const val = row.querySelector('.value');
      const seenValues = [];
      inc.focus();
      inc.click(); seenValues.push(val.textContent);
      inc.click(); seenValues.push(val.textContent);
      inc.click(); seenValues.push(val.textContent);
      inc.blur();
      return seenValues;
    })()`);
    assert.deepEqual(afterClicks, ['1', '2', '3']);

    /* Sample displayed value while request 1 has finished (~240ms) and request 2/3 are still running */
    await new Promise((r) => setTimeout(r, 240));
    const midValue = await page.client.eval(`document.querySelector('#rows li .value').textContent`);
    assert.equal(midValue, '3', 'Delayed response 1 must not revert UI back to 1');

    /* Wait for all 3 delayed responses */
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(
      mock.state.rowLog.map((x) => x.value),
      [1, 2, 3],
      'Server must receive 1 -> 2 -> 3 in strict FIFO order',
    );
    const finalValue = await page.client.eval(`document.querySelector('#rows li .value').textContent`);
    assert.equal(finalValue, '3');

    /* Test dynamic step change (1 -> 2) on existing focused DOM control */
    mock.state.rowLog = [];
    mock.state.rowDelayMs = 60;
    let changedStep = false;
    mock.state.onAction = ({ row, value, page: p }) => {
      const target = p.rows.find((r) => r.id === row);
      if (target && value !== undefined) target.value = value;
      if (row === 'speed' && !changedStep) {
        changedStep = true;
        target.step = 2;
      }
      return { ok: true };
    };

    /* Click '+' twice rapidly: click 1 sends 4 & returns step=2; click 2 sends 5 */
    await page.client.eval(`(() => {
      const inc = document.querySelector('#rows li .stepper button:last-child');
      inc.focus();
      inc.click();
      inc.click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mock.state.rowLog.length, 2);
    assert.deepEqual(mock.state.rowLog.map((x) => x.value), [4, 5]);

    /* Next click on same focused button must use updated step=2 without reload (5 + 2 = 7) */
    mock.state.rowLog = [];
    await page.client.eval(`(() => {
      const row0 = document.querySelectorAll('#rows li')[0];
      const inc = row0.querySelector('.stepper button:last-child');
      inc.click();
      const actBtn = document.querySelectorAll('#rows li')[1].querySelector('button');
      actBtn.click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mock.state.rowLog[0].row, 'speed');
    assert.equal(mock.state.rowLog[0].value, 7, 'Step must have updated from 1 to 2 (5 + 2 = 7)');
    assert.equal(mock.state.rowLog[1].row, 'trigger_a');

    /* Distinct one-shot actions A->B->C execute in FIFO order */
    mock.state.rowLog = [];
    mock.state.menuLog = [];
    mock.state.rowDelayMs = 40;
    mock.state.menuDelayMs = 40;
    mock.state.onAction = null;
    await page.client.eval(`(() => {
      const rows = document.querySelectorAll('#rows li');
      rows[1].querySelector('button').click();
      rows[2].querySelector('button').click();
      rows[3].querySelector('button').click();
    })()`);
    await new Promise((r) => setTimeout(r, 320));
    assert.deepEqual(
      mock.state.rowLog.map((x) => x.row),
      ['trigger_a', 'trigger_b', 'trigger_c'],
      'Distinct one-shot action clicks must all be preserved in FIFO order',
    );

    /* Test delayed stale background refresh cannot overwrite a newer user toggle edit */
    mock.state.rowLog = [];
    mock.state.rowDelayMs = 30;
    let releaseSlowMenu;
    const slowMenuStarted = new Promise((resolve) => {
      mock.state.onMenu = async (p) => {
        if (p === '') {
          resolve();
          await new Promise((r) => (releaseSlowMenu = r));
          return {
            ...mock.state.pages[''],
            rows: mock.state.pages[''].rows.map((row) =>
              row.id === 'god_mode' ? { ...row, value: false } : row,
            ),
          };
        }
        return null;
      };
    });
    /* Wait for periodic 2s refresh to start */
    await waitForRequest(slowMenuStarted, 'periodic menu refresh');
    await page.client.eval(`(() => {
      const toggle = document.querySelectorAll('#rows li')[4].querySelector('input[type="checkbox"]');
      toggle.click();
    })()`);
    releaseSlowMenu();
    mock.state.onMenu = null;
    await new Promise((r) => setTimeout(r, 250));
    const toggleChecked = await page.client.eval(
      `document.querySelectorAll('#rows li')[4].querySelector('input[type="checkbox"]').checked`,
    );
    assert.equal(toggleChecked, true, 'Stale delayed background refresh must not revert toggle back to false');

    /* Test null JSON response does not wedge runNext(): next queued command still resolves and executes */
    mock.state.rowLog = [];
    mock.state.rowDelayMs = 40;
    let firstNull = true;
    mock.state.onAction = ({ row }) => {
      if (row === 'trigger_a' && firstNull) {
        firstNull = false;
        return null;
      }
      return undefined;
    };
    await page.client.eval(`(() => {
      const rows = document.querySelectorAll('#rows li');
      rows[1].querySelector('button').click();
      rows[2].querySelector('button').click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    mock.state.onAction = null;
    assert.deepEqual(
      mock.state.rowLog.map((x) => x.row),
      ['trigger_a', 'trigger_b'],
      'Queue must recover from null response and run the next command',
    );
    const btn1Enabled = await page.client.eval(`!document.querySelectorAll('#rows li')[1].querySelector('button').disabled`);
    assert.equal(btn1Enabled, true, 'Caller awaiting failed null task must resolve and re-enable button');
  } finally {
    await page.close();
  }
});

test('Trainer search can update the same result group and use a matching row', async () => {
  mock.resetPages();
  mock.state.rowDelayMs = 0;
  mock.state.rowLog = [];
  mock.state.onMenu = null;
  mock.state.onAction = null;
  const page = await chrome.newPage();
  try {
    await page.goto(mock.url + '/#trainer', "localStorage.leonidaLang = 'en';");
    const result = await page.client.eval(String.raw`(async () => {
      const errors = [];
      window.addEventListener('error', (e) => errors.push(e.message));
      window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
      const waitFor = async (selector) => {
        for (let i = 0; i < 100; i++) {
          const el = document.querySelector(selector);
          if (el) return el;
          await new Promise((r) => setTimeout(r, 30));
        }
        throw Error('Did not find ' + selector);
      };
      await waitFor('#rows .stepper');
      const search = document.getElementById('tq');
      for (const q of ['Spe', 'Spee', 'Speed']) {
        search.value = q;
        search.dispatchEvent(new Event('input'));
      }
      const heading = await waitFor('#rows li.heading');
      (await waitFor('#rows .stepper button:last-child')).click();
      await new Promise((r) => setTimeout(r, 120));
      return { errors, heading: heading.textContent, value: document.querySelector('#rows .value').textContent };
    })()`);
    assert.deepEqual(result.errors, []);
    assert.equal(result.heading, 'Main Menu');
    assert.equal(result.value, '1');
    assert.deepEqual(mock.state.rowLog, [{ op: 'set', path: '', row: 'speed', value: 1 }]);
  } finally {
    await page.close();
  }
});

test('2. EN->RU switch without reload enables Russian search, fixes homonyms, syncs lang/ARIA, and avoids overlaps 320-1440', async () => {
  mock.resetPages();
  mock.state.rowDelayMs = 0;
  mock.state.menuDelayMs = 0;
  mock.state.onAction = null;

  const page = await chrome.newPage(1280, 720);
  try {
    /* Boot in EN via localStorage */
    await page.goto(`${mock.url}/`, `localStorage.leonidaLang = 'en'; localStorage.leonida = JSON.stringify({ tab: 'live', sort: 'near', hide: false, cats: [], who: 0, off: [] });`);
    await new Promise((r) => setTimeout(r, 250));

    const enState = await page.client.eval(`({
      lang: document.documentElement.lang,
      tabsAria: document.getElementById('tabs').getAttribute('aria-label'),
      mapAria: document.getElementById('map').getAttribute('aria-label'),
      clearBtn: document.getElementById('none').textContent,
    })`);
    assert.equal(enState.lang, 'en', 'Saved EN must set <html lang="en"> on load');
    assert.equal(enState.tabsAria, 'What to show');
    assert.equal(enState.clearBtn, 'Clear');

    /* Switch EN -> RU WITHOUT reload via accessible <select id="lang"> */
    await page.client.eval(`(() => {
      const sel = document.getElementById('lang');
      sel.value = 'ru';
      sel.dispatchEvent(new Event('change'));
    })()`);
    const ruState = await page.client.eval(`(() => {
      document.querySelector('[data-t="places"]').click();
      const q = document.getElementById('q');
      q.value = 'Заправки';
      q.dispatchEvent(new Event('input'));
      const ruCount = shown.length;
      q.value = 'Gas Stations';
      q.dispatchEvent(new Event('input'));
      const enCount = shown.length;
      q.value = '';
      q.dispatchEvent(new Event('input'));
      const repairChip = [...document.querySelectorAll('#quickn button')].map((b) => b.textContent.trim());
      return {
        lang: document.documentElement.lang,
        tabsAria: document.getElementById('tabs').getAttribute('aria-label'),
        catsAria: document.getElementById('cats').getAttribute('aria-label'),
        clearBtn: document.getElementById('none').textContent,
        ruCount,
        enCount,
        repairChip,
      };
    })()`);
    assert.equal(ruState.lang, 'ru');
    assert.equal(ruState.tabsAria, 'Разделы');
    assert.equal(ruState.catsAria, 'Категории');
    assert.equal(ruState.clearBtn, 'Сбросить', 'Filter clear button must say Сбросить, not Ясно');
    assert.equal(ruState.ruCount, 45, 'Russian search "Заправки" after EN->RU must return 45 places');
    assert.equal(ruState.enCount, 45, 'English search "Gas Stations" must still return 45 places');
    assert.ok(ruState.repairChip.includes('Починка'), `Repair chip must say Починка, got ${ruState.repairChip}`);

    /* Verify contextual homonyms in Trainer DOM after EN->RU */
    await page.client.eval(`document.querySelector('[data-m="trainer"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    const trainerHomonyms = await page.client.eval(`(async () => {
      const clickPage = (txt) => {
        const b = [...document.querySelectorAll('#rows button.open')].find((el) => el.textContent.includes(txt));
        b.click();
      };
      const waitRows = () => new Promise((r) => setTimeout(r, 80));
      clickPage('Тюнинг оружия');
      await waitRows();
      const weaponLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent);
      document.getElementById('tback').click();
      await waitRows();
      clickPage('Погода');
      await waitRows();
      const weatherLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent);
      const weatherOpts = [...document.querySelectorAll('#rows select option')].map((o) => o.textContent);
      document.getElementById('tback').click();
      await waitRows();
      clickPage('Транспорт');
      await waitRows();
      const vehLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent);
      const vehOpts = [...document.querySelectorAll('#rows select option')].map((o) => o.textContent);
      document.querySelector('[data-m="map"]').click();
      return { weaponLabels, weatherLabels, weatherOpts, vehLabels, vehOpts };
    })()`);
    assert.deepEqual(trainerHomonyms.weaponLabels, ['Ствол', 'Фонарик']);
    assert.equal(trainerHomonyms.weatherLabels[0], 'Ясно');
    assert.equal(trainerHomonyms.weatherOpts[0], 'Лёгкий');
    assert.equal(trainerHomonyms.vehLabels[0], 'Починить');
    assert.equal(trainerHomonyms.vehOpts[1], 'Маслкар');

    /* Verify layout geometry (no #lay/.ctl overlap, no header/#hud overlap, no tab clipping, #lang fits) across 320..1440 in RU, UK, and EN */
    await page.client.eval(`document.querySelector('[data-t="live"]').click()`);
    const widths = [320, 359, 360, 400, 401, 480, 760, 761, 768, 940, 941, 1024, 1280, 1440];
    for (const lang of ['ru', 'uk', 'en']) {
      await page.client.eval(`(() => {
        const sel = document.getElementById('lang');
        if (sel.value !== '${lang}') {
          sel.value = '${lang}';
          sel.dispatchEvent(new Event('change'));
        }
      })()`);
      for (const w of widths) {
        await page.setViewport(w, 720);
        await new Promise((r) => setTimeout(r, 40));
        const geom = await page.client.eval(`(() => {
          const rect = (el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height };
          };
          const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
          const layBtns = [...document.querySelectorAll('#lay button')].map(rect);
          const ctlBtns = [...document.querySelectorAll('.ctl button')].map(rect);
          let maxLayCtlOverlap = 0;
          for (const a of layBtns) for (const b of ctlBtns) maxLayCtlOverlap = Math.max(maxLayCtlOverlap, overlap(a, b));
          const headLeft = rect(document.querySelector('header > div:first-child'));
          const hud = rect(document.getElementById('hud'));
          const headOverlap = document.getElementById('hud').hidden ? 0 : overlap(headLeft, hud);
          // Force counts wide enough to reveal wrapping and clipping on a small phone.
          document.getElementById('lc').textContent = '12';
          document.getElementById('sc').textContent = '2116';
          const tabChecks = [...document.querySelectorAll('#tabs button')].map((b) => ({
            text: b.textContent.trim(),
            overflow: Math.ceil(b.scrollWidth - b.clientWidth),
            rect: rect(b),
          }));
          let tabOverlap = 0;
          for (let i = 1; i < tabChecks.length; i++) {
            tabOverlap = Math.max(tabOverlap, overlap(tabChecks[i - 1].rect, tabChecks[i].rect));
          }
          const asideRect = rect(document.querySelector('aside'));
          const langRect = rect(document.getElementById('lang'));
          return {
            visibleLayers: layBtns.filter((r) => r.w && r.h).length,
            maxLayCtlOverlap,
            headOverlap,
            hudOverflow: hud.r - asideRect.r,
            langOverflow: langRect.r - asideRect.r,
            tabOverlap,
            clippedTabs: tabChecks.filter((t) => t.overflow > 1),
          };
        })()`);
        assert.equal(geom.visibleLayers, 6);
        assert.equal(geom.maxLayCtlOverlap, 0, `${lang}@${w}px: #lay overlaps .ctl`);
        assert.equal(geom.headOverlap, 0, `${lang}@${w}px: header overlaps #hud`);
        assert.ok(geom.hudOverflow <= 1, `${lang}@${w}px: #hud overflows aside by ${geom.hudOverflow}px`);
        assert.ok(geom.langOverflow <= 1, `${lang}@${w}px: #lang overflows aside by ${geom.langOverflow}px`);
        assert.equal(geom.tabOverlap, 0, `${lang}@${w}px: tabs overlap`);
        assert.deepEqual(geom.clippedTabs, [], `${lang}@${w}px: clipped tabs: ${JSON.stringify(geom.clippedTabs)}`);
      }
    }
  } finally {
    await page.close();
  }
});

test('3. Map list reuses DOM nodes, appends incrementally, preserves focus/scroll/progress, and improves 1550-row refresh speed', async (t) => {
  const page = await chrome.newPage(1280, 633);
  try {
    await page.goto(`${mock.url}/`, `localStorage.leonidaLang = 'ru'; localStorage.leonida = JSON.stringify({ tab: 'places', sort: 'near', hide: false, cats: [], who: 0, off: [] });`);
    await new Promise((r) => setTimeout(r, 250));

    const reuseCheck = await page.client.eval(`(() => {
      const box = document.getElementById('list');
      const initial200 = [...box.children].slice(0, 200);
      box.scrollTop = 360;
      const moreBtn = box.querySelector('button.more');
      moreBtn.click();
      const after400 = [...box.children].slice(0, 400);
      let preservedOnMore = 0;
      for (let i = 0; i < 200; i++) if (initial200[i] === after400[i]) preservedOnMore++;
      const focusedAfterMore = document.activeElement === shown[200].el.firstElementChild;

      /* Expand all 1550 places */
      while (box.querySelector('button.more')) box.querySelector('button.more').click();
      const allNodes = [...box.children];
      const focusTarget = allNodes[15].firstElementChild;
      focusTarget.focus();
      box.scrollTop = 512;

      /* Benchmark filter(true) + scrollHeight on 1550 rendered places (same scenario as leonida-review.md) */
      for (let i = 0; i < 3; i++) { filter(true); void box.scrollHeight; }
      const samples = [];
      for (let i = 0; i < 9; i++) {
        const t0 = performance.now();
        filter(true);
        void box.scrollHeight;
        samples.push(performance.now() - t0);
      }
      samples.sort((a, b) => a - b);
      const medianMs = samples[Math.floor(samples.length / 2)];

      let preservedAll = 0;
      for (let i = 0; i < allNodes.length; i++) if (box.children[i] === allNodes[i]) preservedAll++;
      const focusPreserved = document.activeElement === focusTarget;
      const scrollPreserved = box.scrollTop === 512;

      /* Test RU category sort alphabetical order */
      document.getElementById('sort').value = 'cat';
      document.getElementById('sort').dispatchEvent(new Event('change'));
      const catNames = shown.slice(0, 50).map((p) => i18n.trCat(p.c));
      let sortedOk = true;
      for (let i = 1; i < catNames.length; i++) {
        if (catNames[i - 1].localeCompare(catNames[i], 'ru') > 0) sortedOk = false;
      }

      /* Test Progress tab */
      document.querySelector('[data-t="prog"]').click();
      const progText = document.querySelector('#list .sum b')?.textContent || '';
      const progRowsCount = document.querySelectorAll('#list li:not(.hd)').length;

      return {
        preservedOnMore,
        focusedAfterMore,
        totalNodes: allNodes.length,
        preservedAll,
        focusPreserved,
        scrollPreserved,
        medianMs,
        sortedOk,
        progText,
        progRowsCount,
      };
    })()`);

    assert.equal(reuseCheck.preservedOnMore, 200, 'Clicking Show more must not recreate existing 200 rows');
    assert.equal(reuseCheck.focusedAfterMore, true, 'Focus must move to first newly revealed row');
    assert.equal(reuseCheck.totalNodes, 1550);
    assert.equal(reuseCheck.preservedAll, 1550, 'filter(true) must reuse all 1550 DOM nodes');
    assert.equal(reuseCheck.focusPreserved, true, 'filter(true) must keep keyboard focus');
    assert.equal(reuseCheck.scrollPreserved, true, 'filter(true) must keep scrollTop');
    t.diagnostic(`1550-row filter(true) + scrollHeight median: ${reuseCheck.medianMs.toFixed(2)} ms`);
    assert.equal(reuseCheck.sortedOk, true, 'Category sort must be alphabetical in RU');
    assert.match(reuseCheck.progText, /0 из 566 найдено/);
    assert.ok(reuseCheck.progRowsCount > 10);
  } finally {
    await page.close();
  }
});

test('4. pictures.js caps Blob URLs via LRU revokeObjectURL and cancels stale preview queue on page switch', async () => {
  mock.resetPages();
  mock.state.picLog = [];
  mock.state.picDelayMs = 0;

  const page = await chrome.newPage(1280, 720);
  try {
    const spyScript = `
      localStorage.leonidaLang = 'ru';
      window.__blobStats = { created: 0, revoked: 0, active: new Set() };
      const origCreate = URL.createObjectURL.bind(URL);
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (b) => {
        const u = origCreate(b);
        window.__blobStats.created++;
        window.__blobStats.active.add(u);
        return u;
      };
      URL.revokeObjectURL = (u) => {
        window.__blobStats.revoked++;
        window.__blobStats.active.delete(u);
        return origRevoke(u);
      };
    `;
    await page.goto(`${mock.url}/#trainer`, spyScript);
    await new Promise((r) => setTimeout(r, 200));

    /* Load 90 distinct pictures -> LRU must evict and keep active <= 80 */
    const blobStats = await page.client.eval(`(async () => {
      const dummySign = document.createElement('span');
      for (let i = 0; i < 90; i++) {
        const name = '0x' + (0x2000 + i).toString(16);
        pictures.look({ label: 'Item ' + i, picture: name }, dummySign);
        await new Promise((r) => setTimeout(r, 25));
      }
      await new Promise((r) => setTimeout(r, 300));
      return {
        created: window.__blobStats.created,
        revoked: window.__blobStats.revoked,
        activeCount: window.__blobStats.active.size,
      };
    })()`);
    assert.ok(blobStats.created >= 85, `Expected >= 85 blobs created, got ${blobStats.created}`);
    assert.ok(blobStats.revoked >= 5, `Expected LRU revocation, got revoked=${blobStats.revoked}`);
    assert.ok(blobStats.activeCount <= 80, `Active Blob URLs must be capped at 80, got ${blobStats.activeCount}`);

    /* Queue reset test: open Pictures List with slow pic responses, then immediately navigate back */
    mock.state.picLog = [];
    mock.state.picDelayMs = 250;
    mock.state.onPic = null;
    await page.client.eval(`(() => {
      const btns = [...document.querySelectorAll('#rows li button.open')];
      const picPage = btns.find((b) => b.textContent.includes('Pictures List'));
      picPage.click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    await page.client.eval(`document.getElementById('tback').click()`);
    const countRightAfterBack = mock.state.picLog.length;
    assert.ok(countRightAfterBack > 0, 'A preview request must have started before navigating back');
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(
      mock.state.picLog.length,
      countRightAfterBack,
      `Stale preview queue continued fetching after navigating away (${countRightAfterBack} -> ${mock.state.picLog.length})`,
    );

    /* Test map -> trainer return with same shownKey restores picture observation & handles stalled body cleanly */
    mock.state.picLog = [];
    mock.state.picDelayMs = 0;
    let stalledRes = null;
    let stalledOnce = false;
    mock.state.onPic = (n, _req, res, tiny) => {
      if (!stalledOnce) {
        stalledOnce = true;
        stalledRes = res;
        /* Send headers immediately and stall the response body */
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(tiny.length) });
        res.write(tiny.subarray(0, 8));
        return true;
      }
      return false;
    };
    await page.client.eval(`(() => {
      const btns = [...document.querySelectorAll('#rows li button.open')];
      btns.find((b) => b.textContent.includes('Pictures List')).click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(stalledOnce, true, 'The preview must be waiting for the rest of the body');
    /* Switch trainer -> map (resets watcher & aborts stalled body) -> back to trainer with SAME shownKey */
    await page.client.eval(`document.querySelector('[data-m="map"]').click()`);
    await new Promise((r) => setTimeout(r, 80));
    try {
      stalledRes?.destroy();
    } catch {}
    mock.state.onPic = null;
    mock.state.picLog = [];
    await page.client.eval(`document.querySelector('[data-m="trainer"]').click()`);
    await new Promise((r) => setTimeout(r, 350));
    assert.ok(
      mock.state.picLog.length > 0,
      'Returning map -> trainer with same shownKey must restore picture observation and load visible items',
    );
  } finally {
    mock.state.onPic = null;
    await page.close();
  }
});
