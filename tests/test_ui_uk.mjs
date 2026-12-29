import test from 'node:test';
import assert from 'node:assert/strict';
import { startFixture, stopFixture } from './browser_fixture.mjs';

let mock;
let chrome;
test.before(async () => {
  ({ mock, chrome } = await startFixture({
    notes: {
      seen: [['Old Job', 2, -1700, 500, 0, 'L', '']],
      pins: [
        ['Clear', -1850.5, 610.2, 'pin-clear-1'],
        ['Мій гараж', -1810.0, 590.0, 'pin-uk-2'],
      ],
    },
    live: {
      shown: 0,
      text: '',
      marks: [
        [1001, 0xd2cb22a7, 0, -1900, 600, 'Jason', 0],
        [1002, 37059834, 0, -1800, 650, 'Heist Prep', 0],
      ],
    },
    failMark: false,
    failRowProblem: '',
    pages: {
      '': {
        title: 'Main Menu',
        rows: [
          { id: 'god_mode', kind: 'toggle', label: 'God mode', value: false },
          { id: 'weapon_editor', kind: 'page', label: 'Weapon Editor' },
          { id: 'weather_menu', kind: 'page', label: 'Weather Menu' },
          { id: 'vehicle_menu', kind: 'page', label: 'Vehicle Menu' },
          { id: 'wanted_level_menu', kind: 'page', label: 'Wanted Level Menu' },
        ],
      },
      weapon_editor: {
        title: 'Weapon Editor',
        rows: [
          { id: 'barrel', kind: 'action', label: 'Barrel' },
          { id: 'light', kind: 'toggle', label: 'Light', value: false },
        ],
      },
      weather_menu: {
        title: 'Weather Menu',
        rows: [
          { id: 'clear', kind: 'action', label: 'Clear' },
          { id: 'intensity', kind: 'choice', label: 'Intensity', value: 0, names: ['Light', 'Heavy'] },
        ],
      },
      vehicle_menu: {
        title: 'Vehicle Menu',
        rows: [
          { id: 'repair', kind: 'action', label: 'Repair' },
          { id: 'class', kind: 'choice', label: 'Class', value: 0, names: ['Super', 'Muscle'] },
          { id: 'top_speed', kind: 'number', label: 'Top speed', value: 120, min: 0, max: 300, step: 10, unit: ' km/h' },
          { id: 'duration', kind: 'number', label: 'Duration', value: 5, min: 1, max: 60, step: 1, unit: ' min' },
        ],
      },
      wanted_level_menu: {
        title: 'Wanted Level Menu',
        rows: [
          { id: 'police_on_map', kind: 'toggle', label: 'Police on map', value: true },
          { id: 'police_ignore_me', kind: 'toggle', label: 'Police ignore me', value: false },
          { id: 'never_wanted', kind: 'toggle', label: 'Never wanted', value: false },
          { id: 'clear_wanted_level', kind: 'action', label: 'Clear wanted level' },
        ],
      },
    },
  }));
});
test.after(() => stopFixture(chrome, mock));

async function selectLang(page, lang) {
  await page.client.eval(`(() => {
    const sel = document.getElementById('lang');
    sel.value = ${JSON.stringify(lang)};
    sel.dispatchEvent(new Event('change'));
  })()`);
}

test('1. Auto-detects browser language (en/ru/uk), switches live without reload, and persists choice across reload', async () => {
  const page = await chrome.newPage(1280, 720);
  try {
    /* First boot without saved language -> detects browser language (en-US -> en; uk-UA -> uk) */
    await page.goto(
      `${mock.url}/`,
      `localStorage.removeItem('leonidaLang'); Object.defineProperty(navigator, 'languages', { value: ['en-US'] });`,
    );
    await new Promise((r) => setTimeout(r, 250));
    const initialEn = await page.client.eval(`(() => {
      const sel = document.getElementById('lang');
      return {
        tag: sel.tagName,
        value: sel.value,
        options: [...sel.options].map((o) => [o.value, o.textContent]),
        htmlLang: document.documentElement.lang,
        title: document.title,
        aria: sel.getAttribute('aria-label'),
      };
    })()`);
    assert.equal(initialEn.tag, 'SELECT');
    assert.equal(initialEn.value, 'en');
    assert.deepEqual(initialEn.options, [
      ['ru', 'Русский'],
      ['uk', 'Українська'],
      ['en', 'English'],
    ]);
    assert.equal(initialEn.htmlLang, 'en');
    assert.equal(initialEn.title, 'Leonida map');
    assert.equal(initialEn.aria, 'Language');

    await page.goto(
      `${mock.url}/`,
      `localStorage.removeItem('leonidaLang'); Object.defineProperty(navigator, 'languages', { value: ['uk-UA', 'en-US'] });`,
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await page.client.eval(`document.documentElement.lang`), 'uk');

    /* Boot in EN, then switch EN -> UK live without reload */
    await page.goto(
      `${mock.url}/`,
      `localStorage.leonidaLang = 'en'; localStorage.leonida = JSON.stringify({ tab: 'live', sort: 'near', hide: false, cats: [], who: 0, off: [] });`,
    );
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(await page.client.eval(`document.documentElement.lang`), 'en');

    await selectLang(page, 'uk');
    const ukMap = await page.client.eval(`(() => {
      const liveStatus = document.getElementById('st').textContent.trim();
      const starsTitle = document.getElementById('stars').getAttribute('aria-label');
      const whoBtns = [...document.querySelectorAll('#who button')].map((b) => b.textContent.trim());
      document.querySelector('[data-t="places"]').click();
      const chips = [...document.querySelectorAll('#quickn button')].map((b) => b.textContent.trim());
      document.getElementById('ft').click();
      const filterClear = document.getElementById('none').textContent.trim();
      const filterShow = document.getElementById('show').textContent.trim();
      const catsAria = document.getElementById('cats').getAttribute('aria-label');
      document.getElementById('ft').click();
      document.querySelector('[data-t="prog"]').click();
      const progHeading = document.querySelector('#list .sum b').textContent.trim();
      const progNearest = document.querySelector('#list .nb').textContent.trim();
      return {
        saved: localStorage.leonidaLang,
        htmlLang: document.documentElement.lang,
        title: document.title,
        langAria: document.getElementById('lang').getAttribute('aria-label'),
        tabsAria: document.getElementById('tabs').getAttribute('aria-label'),
        mapAria: document.getElementById('map').getAttribute('aria-label'),
        liveStatus,
        starsTitle,
        whoBtns,
        chips,
        filterClear,
        filterShow,
        catsAria,
        progHeading,
        progNearest,
      };
    })()`);

    assert.equal(ukMap.saved, 'uk');
    assert.equal(ukMap.htmlLang, 'uk');
    assert.equal(ukMap.title, 'Карта Леоніди');
    assert.equal(ukMap.langAria, 'Мова');
    assert.equal(ukMap.tabsAria, 'Розділи');
    assert.match(ukMap.mapAria, /Карта Леоніди/);
    assert.equal(ukMap.liveStatus, 'Ви граєте за Джейсона');
    assert.equal(ukMap.starsTitle, 'Розшук: 2 з 6');
    assert.deepEqual(ukMap.whoBtns, ['Обоє', 'Джейсон', 'Люсія']);
    assert.ok(ukMap.chips.includes('Ремонт'), `Expected UK Repair chip "Ремонт", got ${ukMap.chips}`);
    assert.equal(ukMap.filterClear, 'Скинути');
    assert.match(ukMap.filterShow, /^Показати .* місць$/);
    assert.equal(ukMap.catsAria, 'Категорії');
    assert.match(ukMap.progHeading, /^0 з 566 знайдено$/);
    assert.equal(ukMap.progNearest, 'Найближчі');

    /* Reload page without overriding localStorage -> stays uk */
    await page.goto(`${mock.url}/`);
    await new Promise((r) => setTimeout(r, 200));
    const afterReload = await page.client.eval(`({
      lang: document.documentElement.lang,
      val: document.getElementById('lang').value,
      title: document.title,
    })`);
    assert.deepEqual(afterReload, { lang: 'uk', val: 'uk', title: 'Карта Леоніди' });
  } finally {
    await page.close();
  }
});

test('2. Tri-lingual search (EN/RU/UK) works on Map and Trainer regardless of startup language', async () => {
  const page = await chrome.newPage(1280, 720);
  try {
    /* Boot in EN, switch to UK without reload, search in all 3 languages */
    await page.goto(
      `${mock.url}/`,
      `localStorage.leonidaLang = 'en'; localStorage.leonida = JSON.stringify({ tab: 'places', sort: 'near', hide: false, cats: [], who: 0, off: [] });`,
    );
    await new Promise((r) => setTimeout(r, 250));
    await selectLang(page, 'uk');

    const mapSearch = await page.client.eval(`(() => {
      const q = document.getElementById('q');
      const countFor = (term) => {
        q.value = term;
        q.dispatchEvent(new Event('input'));
        return shown.length;
      };
      const gasUk = countFor('Заправки');
      const gasEn = countFor('Gas Stations');
      const hospUk = countFor('Лікарні');
      const hospRu = countFor('Больницы');
      const hospEn = countFor('Hospitals');
      const prisonUk = countFor('В’язниці');
      const prisonRu = countFor('Тюрьмы');
      const prisonEn = countFor('Prisons');
      const barbUk = countFor('Барбершопи');
      const barbRu = countFor('Барбершопы');
      const barbEn = countFor('Barbers');
      q.value = '';
      q.dispatchEvent(new Event('input'));
      document.querySelector('[data-t="live"]').click();
      const liveUk = countFor('Місія');
      const liveRu = countFor('Миссия');
      const liveEn = countFor('Mission');
      const pastLuciaUk = countFor('Люсія');
      const pastLuciaRu = countFor('Лусия');
      const pastLuciaEn = countFor('Lucia');
      return {
        gasUk, gasEn,
        hospUk, hospRu, hospEn,
        prisonUk, prisonRu, prisonEn,
        barbUk, barbRu, barbEn,
        liveUk, liveRu, liveEn,
        pastLuciaUk, pastLuciaRu, pastLuciaEn,
      };
    })()`);

    assert.equal(mapSearch.gasUk, 45);
    assert.equal(mapSearch.gasEn, 45);
    assert.ok(mapSearch.hospUk > 0 && mapSearch.hospUk === mapSearch.hospRu && mapSearch.hospUk === mapSearch.hospEn);
    assert.ok(
      mapSearch.prisonUk > 0 && mapSearch.prisonUk === mapSearch.prisonRu && mapSearch.prisonUk === mapSearch.prisonEn,
    );
    assert.ok(mapSearch.barbUk > 0 && mapSearch.barbUk === mapSearch.barbRu && mapSearch.barbUk === mapSearch.barbEn);
    assert.ok(mapSearch.liveUk > 0 && mapSearch.liveUk === mapSearch.liveRu && mapSearch.liveUk === mapSearch.liveEn);
    assert.ok(
      mapSearch.pastLuciaUk > 0 &&
        mapSearch.pastLuciaUk === mapSearch.pastLuciaRu &&
        mapSearch.pastLuciaUk === mapSearch.pastLuciaEn,
    );

    /* Trainer tri-lingual search (UK / RU / EN) */
    await page.client.eval(`document.querySelector('[data-m="trainer"]').click()`);
    await new Promise((r) => setTimeout(r, 200));
    const trainerSearch = await page.client.eval(`(async () => {
      const tq = document.getElementById('tq');
      const findLabels = async (term) => {
        tq.value = term;
        tq.dispatchEvent(new Event('input'));
        await new Promise((r) => setTimeout(r, 120));
        return [...document.querySelectorAll('#rows li:not(.heading) b')].map((b) => b.textContent.trim());
      };
      const ukRes = await findLabels('безсмертя');
      const ruRes = await findLabels('бессмертие');
      const enRes = await findLabels('God mode');
      const wepUk = await findLabels('зброї');
      return { ukRes, ruRes, enRes, wepUk };
    })()`);
    assert.deepEqual(trainerSearch.ukRes, ['Режим бога (безсмертя)']);
    assert.deepEqual(trainerSearch.ruRes, ['Режим бога (безсмертя)']);
    assert.deepEqual(trainerSearch.enRes, ['Режим бога (безсмертя)']);
    assert.ok(trainerSearch.wepUk.some((t) => /зброї/i.test(t)), `Expected Ukrainian Weapon Editor match, got ${trainerSearch.wepUk}`);
  } finally {
    await page.close();
  }
});

test('3. Trainer Ukrainian homonyms, units, dynamic controls, and error/progress toasts work correctly', async () => {
  const page = await chrome.newPage(1280, 720);
  try {
    await page.goto(`${mock.url}/#trainer`, `localStorage.leonidaLang = 'uk';`);
    await new Promise((r) => setTimeout(r, 220));

    const trainerUk = await page.client.eval(`(async () => {
      const clickPage = (txt) => {
        const b = [...document.querySelectorAll('#rows button.open')].find((el) => el.textContent.includes(txt));
        if (!b) throw new Error('Missing page button: ' + txt);
        b.click();
      };
      const waitRows = () => new Promise((r) => setTimeout(r, 80));

      const mainTitle = document.getElementById('ttitle').textContent.trim();
      clickPage('Тюнінг зброї');
      await waitRows();
      const weaponLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent.trim());

      document.getElementById('tback').click();
      await waitRows();
      clickPage('Погода');
      await waitRows();
      const weatherLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent.trim());
      const weatherOpts = [...document.querySelectorAll('#rows select option')].map((o) => o.textContent.trim());
      document.querySelector('#rows li button').click();
      await waitRows();
      const weatherToast = document.getElementById('tmsg').textContent.trim();

      document.getElementById('tback').click();
      await waitRows();
      clickPage('Транспорт');
      await waitRows();
      const vehLabels = [...document.querySelectorAll('#rows li b')].map((b) => b.textContent.trim());
      const vehOpts = [...document.querySelectorAll('#rows select option')].map((o) => o.textContent.trim());
      const vehValues = [...document.querySelectorAll('#rows .value')].map((v) => v.textContent.trim());
      const stepperArias = [...document.querySelectorAll('#rows .stepper button')].slice(0, 2).map((b) => b.getAttribute('aria-label'));

      return { mainTitle, weaponLabels, weatherLabels, weatherOpts, weatherToast, vehLabels, vehOpts, vehValues, stepperArias };
    })()`);

    assert.equal(trainerUk.mainTitle, 'Головне меню');
    assert.deepEqual(trainerUk.weaponLabels, ['Ствол', 'Ліхтарик']);
    assert.equal(trainerUk.weatherLabels[0], 'Ясно');
    assert.equal(trainerUk.weatherOpts[0], 'Легкий');
    assert.equal(trainerUk.weatherToast, 'Готово: Ясно');
    assert.equal(trainerUk.vehLabels[0], 'Полагодити');
    assert.equal(trainerUk.vehOpts[1], 'Маслкар');
    assert.ok(trainerUk.vehValues.some((v) => v.endsWith(' км/год')), `Expected км/год unit, got ${trainerUk.vehValues}`);
    assert.ok(trainerUk.vehValues.some((v) => v.endsWith(' хв')), `Expected хв unit, got ${trainerUk.vehValues}`);
    assert.match(trainerUk.stepperArias[0], /^Менше: /);
    assert.match(trainerUk.stepperArias[1], /^Більше: /);

    /* Verify localized server/trainer error toast */
    mock.state.failRowProblem = 'The rows changed. Try again.';
    await page.client.eval(`document.querySelector('#rows li button').click()`);
    await new Promise((r) => setTimeout(r, 100));
    mock.state.failRowProblem = '';
    const errToast = await page.client.eval(`document.getElementById('tmsg').textContent.trim()`);
    assert.equal(errToast, 'Список оновився. Спробуйте ще раз.');

    /* Verify localized progress save error on Map tab */
    mock.state.failMark = true;
    await page.client.eval(`(() => {
      document.querySelector('[data-m="map"]').click();
      document.querySelector('[data-t="places"]').click();
      document.querySelector('#list li .f').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const saveErr = await page.client.eval(`document.getElementById('msg').textContent.trim()`);
    assert.equal(saveErr, 'Не вдалося зберегти на PS5.');
    const flags = await page.client.eval(`(async () => {
      const place = all[998];
      const before = place.m;
      await Promise.all([mark(place, 1), mark(place, 2)]);
      return [before, place.m];
    })()`);
    assert.deepEqual(flags, [0, 0], 'Failed writes must not leave a phantom star');
  } finally {
    mock.state.failMark = false;
    mock.state.failRowProblem = '';
    await page.close();
  }
});

test('Pin removal is announced only after a successful write', async () => {
  for (const fail of [true, false]) {
    const page = await chrome.newPage(1280, 720);
    const live = mock.state.live;
    try {
      // A newly seen mission would trigger an unrelated POST during startup.
      mock.state.live = { ...live, marks: [] };
      mock.state.failNotes = fail;
      await page.goto(mock.url, "localStorage.leonidaLang = 'uk';");
      const messages = await page.client.eval(`(async () => {
        await refreshProgress();
        document.querySelector('[data-t="saved"]').click();
        document.querySelector('#list button.p').click();
        const message = () => $('msg').hidden ? '' : $('msg').textContent.trim();
        $('star').click();
        const beforeResponse = message();
        await noteStore.flush();
        return [beforeResponse, message()];
      })()`);
      assert.deepEqual(messages, ['', fail ? 'Не вдалося зберегти на PS5.' : 'Позначку видалено.']);
    } finally {
      mock.state.live = live;
      mock.state.failNotes = false;
      await page.close();
    }
  }
});

test('4. User pin names are never translated across EN/UK/RU while pin UI/category and tri-lingual search stay localized', async () => {
  const page = await chrome.newPage(1280, 720);
  try {
    await page.goto(
      `${mock.url}/`,
      `localStorage.leonidaLang = 'en'; localStorage.leonida = JSON.stringify({ tab: 'saved', sort: 'near', hide: false, cats: [], who: 0, off: [] });`,
    );
    await new Promise((r) => setTimeout(r, 250));

    for (const [lang, expectedHead, expectedCat, expectedRemove] of [
      ['en', 'My pins', 'My pin', 'Remove this pin'],
      ['uk', 'Мої позначки', 'Моя позначка', 'Видалити позначку'],
      ['ru', 'Мои пины', 'Мой пин', 'Удалить пин'],
      ['uk', 'Мої позначки', 'Моя позначка', 'Видалити позначку'],
    ]) {
      await selectLang(page, lang);
      const snap = await page.client.eval(`(() => {
        const heading = document.querySelector('#list li.hd').textContent.trim();
        const names = [...document.querySelectorAll('#list li:not(.hd) .tx b')].map((b) => b.textContent);
        const clearRow = [...document.querySelectorAll('#list li:not(.hd) button.p')].find((b) => b.querySelector('b').textContent === 'Clear');
        clearRow.click();
        return {
          heading,
          names,
          pinInput: document.getElementById('pn').value,
          selDetail: document.getElementById('sd').textContent,
          starTitle: document.getElementById('star').getAttribute('aria-label'),
        };
      })()`);
      assert.equal(snap.heading, expectedHead, `Wrong pin heading in ${lang}`);
      assert.deepEqual(snap.names.sort(), ['Clear', 'Мій гараж'], `Pin names must never be translated in ${lang}`);
      assert.equal(snap.pinInput, 'Clear', `Pin input must stay "Clear" in ${lang}`);
      assert.ok(snap.selDetail.startsWith(expectedCat), `Expected category "${expectedCat}" in ${lang}, got "${snap.selDetail}"`);
      assert.equal(snap.starTitle, expectedRemove, `Wrong remove pin label in ${lang}`);
    }

    /* Tri-lingual search finds pins by "Моя позначка" / "Мой пин" / "My pin" */
    const pinCounts = await page.client.eval(`(() => {
      const q = document.getElementById('q');
      const run = (s) => {
        q.value = s;
        q.dispatchEvent(new Event('input'));
        return shown.length;
      };
      return { uk: run('Моя позначка'), ru: run('Мой пин'), en: run('My pin'), custom: run('Мій гараж') };
    })()`);
    assert.deepEqual(pinCounts, { uk: 2, ru: 2, en: 2, custom: 1 });
  } finally {
    await page.close();
  }
});

test('5. Narrow screens (360-1280px) have no overlap or overflow in UK on both Map and Trainer views', async () => {
  const page = await chrome.newPage(360, 720);
  try {
    await page.goto(
      `${mock.url}/`,
      `localStorage.leonidaLang = 'uk'; localStorage.leonida = JSON.stringify({ tab: 'live', sort: 'near', hide: false, cats: [], who: 0, off: [] });`,
    );
    await new Promise((r) => setTimeout(r, 250));

    for (const w of [360, 480, 768, 1280]) {
      await page.setViewport(w, 720);
      await new Promise((r) => setTimeout(r, 40));

      /* Map view check */
      await page.client.eval(`document.querySelector('[data-m="map"]').click()`);
      const mapGeom = await page.client.eval(`(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { l: r.left, r: r.right, t: r.top, b: r.bottom };
        };
        const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
        const aside = document.querySelector('aside');
        const asideRect = rect(aside);
        const headLeft = rect(document.querySelector('header > div:first-child'));
        const hud = rect(document.getElementById('hud'));
        const langRect = rect(document.getElementById('lang'));
        const tabs = [...document.querySelectorAll('#tabs button')].map((b) => ({
          text: b.textContent.trim(),
          overflow: Math.ceil(b.scrollWidth - b.clientWidth),
          rect: rect(b),
        }));
        let tabOverlap = 0;
        for (let i = 1; i < tabs.length; i++) tabOverlap = Math.max(tabOverlap, overlap(tabs[i - 1].rect, tabs[i].rect));
        return {
          asideScrollOverflow: Math.ceil(aside.scrollWidth - aside.clientWidth),
          headOverlap: overlap(headLeft, hud),
          hudOverflow: hud.r - asideRect.r,
          langOverflow: langRect.r - asideRect.r,
          tabOverlap,
          clippedTabs: tabs.filter((t) => t.overflow > 1),
        };
      })()`);
      assert.ok(mapGeom.asideScrollOverflow <= 1, `uk map@${w}px: aside horizontal overflow ${mapGeom.asideScrollOverflow}px`);
      assert.equal(mapGeom.headOverlap, 0, `uk map@${w}px: header overlaps #hud`);
      assert.ok(mapGeom.hudOverflow <= 1, `uk map@${w}px: #hud overflows aside`);
      assert.ok(mapGeom.langOverflow <= 1, `uk map@${w}px: #lang overflows aside`);
      assert.equal(mapGeom.tabOverlap, 0, `uk map@${w}px: tabs overlap`);
      assert.deepEqual(mapGeom.clippedTabs, [], `uk map@${w}px: clipped tabs ${JSON.stringify(mapGeom.clippedTabs)}`);

      /* Trainer view check */
      await page.client.eval(`document.querySelector('[data-m="trainer"]').click()`);
      await new Promise((r) => setTimeout(r, 120));
      const trainerGeom = await page.client.eval(`(() => {
        const aside = document.querySelector('aside');
        const rows = document.getElementById('rows');
        return {
          asideScrollOverflow: Math.ceil(aside.scrollWidth - aside.clientWidth),
          rowsScrollOverflow: Math.ceil(rows.scrollWidth - rows.clientWidth),
        };
      })()`);
      assert.ok(trainerGeom.asideScrollOverflow <= 1, `uk trainer@${w}px: aside horizontal overflow ${trainerGeom.asideScrollOverflow}px`);
      assert.ok(trainerGeom.rowsScrollOverflow <= 1, `uk trainer@${w}px: #rows horizontal overflow ${trainerGeom.rowsScrollOverflow}px`);
    }
  } finally {
    await page.close();
  }
});
