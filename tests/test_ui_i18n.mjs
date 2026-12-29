import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const I18N_PATH = path.join(ROOT, 'web', 'i18n.js');
const readLocale = (lang) => JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'i18n_' + lang + '.json'), 'utf8'));
const locales = { ru: readLocale('ru'), uk: readLocale('uk') };
const HTML_PATH = path.join(ROOT, 'web', 'index.html');
const MAP_PATH = path.join(ROOT, 'web', 'map.js');
const TRAINER_PATH = path.join(ROOT, 'web', 'trainer.js');

function loadI18n(initialLang, browserLangs = ['en-US']) {
  const storage = {};
  if (initialLang !== undefined) storage.leonidaLang = initialLang;
  const elements = [];
  const docEl = { lang: 'en' };
  const langSelect = {
    tagName: 'SELECT',
    value: '',
    title: '',
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  const ctx = {
    localStorage: storage,
    navigator: { languages: browserLangs, language: browserLangs[0] || '' },
    document: {
      title: '',
      documentElement: docEl,
      querySelectorAll(sel) {
        return elements.filter((e) => e._matches(sel));
      },
      getElementById(id) {
        return id === 'lang' ? langSelect : null;
      },
    },
  };
  const src = fs.readFileSync(I18N_PATH, 'utf8').replace('/*TRANSLATIONS*/ null', 'locales');
  const i18n = vm.runInNewContext(src + '\ni18n;', { ...ctx, locales });
  return { i18n, docEl, langSelect, storage, elements, doc: ctx.document };
}

test('RU and UK dictionaries cover the same UI, messages, units and context-specific labels', () => {
  const { ru, uk } = locales;
  const { i18n } = loadI18n('uk');
  const sameKeys = (a, b) => assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  sameKeys(ru.dict, uk.dict);
  sameKeys(ru.units, uk.units);
  sameKeys(ru.ctx, uk.ctx);
  for (const group of Object.keys(ru.ctx)) sameKeys(ru.ctx[group], uk.ctx[group]);

  const badEntries = [];
  for (const [sec, table] of [
    ['dict', uk.dict],
    ['units', uk.units],
    ...Object.entries(uk.ctx).map(([name, obj]) => [`ctx.${name}`, obj]),
  ]) {
    for (const [k, v] of Object.entries(table)) {
      if (typeof v !== 'string' || !v.trim()) badEntries.push([sec, k, 'empty']);
      else if (/[ыъёэЫЪЁЭ]/.test(v)) badEntries.push([sec, k, v]);
    }
  }
  assert.deepEqual(badEntries, [], `Invalid/Russian characters or empty values in UK: ${JSON.stringify(badEntries.slice(0, 10))}`);

  /* Verify all static HTML data-i18n* keys exist in both RU and UK */
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const htmlKeys = new Set();
  for (const m of html.matchAll(/data-i18n(?:-(?:title|aria|ph))?="([^"]+)"/g)) htmlKeys.add(m[1]);
  assert.ok(htmlKeys.size >= 40);
  for (const k of htmlKeys) {
    assert.ok(Object.hasOwn(ru.dict, k), `HTML key missing in RU: ${k}`);
    assert.ok(Object.hasOwn(uk.dict, k), `HTML key missing in UK: ${k}`);
  }

  /* Verify progress.js / menu_queue.js / core runtime error strings exist in RU and UK */
  for (const msg of [
    'Could not save that on the PS5.',
    'Could not load progress.',
    'Reload the map before saving.',
    'Too much to save.',
    'The PS5 did not answer.',
    'The rows changed. Try again.',
    'Let the page use the menu',
    'The menu is too old',
    'The page may use the menu',
    'The menu refused.',
    'The PS5 did not answer. Nothing was confirmed.',
    'You have not arrived. Close the pause menu and try again.',
    'Map pictures are missing on the PS5, so only places are shown.',
    'New objective on your map.',
    'Arrived at the objective.',
    'Pin removed.',
    'Language',
  ]) {
    assert.notEqual(i18n.tr(msg, null, 'ru'), msg, `Runtime message untranslated in RU: ${msg}`);
    assert.notEqual(i18n.tr(msg, null, 'uk'), msg, `Runtime message untranslated in UK: ${msg}`);
  }
});

test('web/i18n.js resolves all context-dependent homonyms correctly in RU and UK', () => {
  const { i18n } = loadI18n('ru');

  /* RU */
  assert.equal(i18n.tr('Clear', 'filter'), 'Сбросить');
  assert.equal(i18n.trRow('Clear', { title: 'Weather Menu', kind: 'action' }), 'Ясно');
  assert.equal(i18n.trRow('Clear', { title: 'World Menu', label: 'Weather', kind: 'choice' }), 'Ясно');
  assert.equal(i18n.tr('Repair', 'chip'), 'Починка');
  assert.equal(i18n.trRow('Repair', { title: 'Vehicle Menu', kind: 'action' }), 'Починить');
  assert.equal(i18n.trRow('Barrel', { title: 'Weapon Editor', kind: 'page' }), 'Ствол');
  assert.equal(i18n.trRow('Barrel', { title: 'Object Spooner', kind: 'choice' }), 'Бочка');
  assert.equal(i18n.trRow('Light', { title: 'Weapon Editor', kind: 'toggle' }), 'Фонарик');
  assert.equal(i18n.trRow('Light', { title: 'World Menu', kind: 'choice' }), 'Лёгкий');
  assert.equal(i18n.trRow('Muscle', { title: 'Stats Menu', kind: 'number' }), 'Мышцы');
  assert.equal(i18n.trRow('Muscle', { title: 'Vehicle Menu', kind: 'choice' }), 'Маслкар');
  assert.equal(i18n.trRow('Game', { title: 'About', kind: 'info' }), 'Игра');
  assert.equal(i18n.trRow('Game', { title: 'Settings Menu', kind: 'choice' }), 'Игровой');
  assert.equal(i18n.trRow('Lightning', { title: 'World Menu', kind: 'section' }), 'Молнии');
  assert.equal(i18n.trRow('Lightning', { title: 'Effects Menu', kind: 'choice' }), 'Молния');
  assert.equal(i18n.tr('Categories', 'filter'), 'Категории');
  assert.equal(i18n.trRow('Categories', { title: 'Settings Menu', kind: 'choice' }), 'С категориями');

  /* UK */
  i18n.setLang('uk');
  assert.equal(i18n.tr('Clear', 'filter'), 'Скинути');
  assert.equal(i18n.trRow('Clear', { title: 'Weather Menu', kind: 'action' }), 'Ясно');
  assert.equal(i18n.trRow('Clear', { title: 'World Menu', label: 'Weather', kind: 'choice' }), 'Ясно');
  assert.equal(i18n.tr('Repair', 'chip'), 'Ремонт');
  assert.equal(i18n.trRow('Repair', { title: 'Vehicle Menu', kind: 'action' }), 'Полагодити');
  assert.equal(i18n.trRow('Barrel', { title: 'Weapon Editor', kind: 'page' }), 'Ствол');
  assert.equal(i18n.trRow('Barrel', { title: 'Object Spooner', kind: 'choice' }), 'Бочка');
  assert.equal(i18n.trRow('Light', { title: 'Weapon Editor', kind: 'toggle' }), 'Ліхтарик');
  assert.equal(i18n.trRow('Light', { title: 'World Menu', kind: 'choice' }), 'Легкий');
  assert.equal(i18n.trRow('Muscle', { title: 'Stats Menu', kind: 'number' }), 'М’язи');
  assert.equal(i18n.trRow('Muscle', { title: 'Vehicle Menu', kind: 'choice' }), 'Маслкар');
  assert.equal(i18n.trRow('Game', { title: 'About', kind: 'info' }), 'Гра');
  assert.equal(i18n.trRow('Game', { title: 'Settings Menu', kind: 'choice' }), 'Ігровий');
  assert.equal(i18n.trRow('Lightning', { title: 'World Menu', kind: 'section' }), 'Блискавки');
  assert.equal(i18n.trRow('Lightning', { title: 'Effects Menu', kind: 'choice' }), 'Блискавка');
  assert.equal(i18n.tr('Categories', 'filter'), 'Категорії');
  assert.equal(i18n.trRow('Categories', { title: 'Settings Menu', kind: 'choice' }), 'З категоріями');
});

test('web/i18n.js detects browser language, respects saved choice, syncs select/title/lang, and supports tri-lingual search helpers', () => {
  /* Auto-detect from navigator.languages (ru/uk -> matching locale, others -> en) */
  assert.equal(loadI18n(undefined, ['en-US']).i18n.lang, 'en');
  assert.equal(loadI18n(undefined, ['de-DE']).i18n.lang, 'en');
  assert.equal(loadI18n(undefined, ['ru-RU', 'en-US']).i18n.lang, 'ru');
  assert.equal(loadI18n(undefined, ['uk-UA', 'ru-RU']).i18n.lang, 'uk');
  assert.equal(loadI18n(undefined, ['fr-FR', 'uk']).i18n.lang, 'uk');
  /* Invalid saved value falls back to browser language; valid saved choice overrides browser */
  assert.equal(loadI18n('de', ['en-US']).i18n.lang, 'en');
  assert.equal(loadI18n('de', ['ru-RU']).i18n.lang, 'ru');
  assert.equal(loadI18n('uk', ['en-US']).i18n.lang, 'uk');

  const { i18n, docEl, langSelect, storage, doc } = loadI18n('en');
  assert.equal(i18n.lang, 'en');
  assert.equal(i18n.trCat('Gas Stations'), 'Gas Stations');
  assert.equal(i18n.trCat('Gas Stations', 'ru'), 'Заправки');
  assert.equal(i18n.trCat('Hospitals', 'uk'), 'Лікарні');
  assert.equal(i18n.tr('Unnamed place', null, 'ru'), 'Без названия');
  assert.equal(i18n.tr('Unnamed place', null, 'uk'), 'Без назви');

  /* Tri-lingual search helpers return EN + RU + UK regardless of active language */
  const hospSearch = i18n.searchCat('Hospitals');
  assert.ok(hospSearch.includes('Hospitals'));
  assert.ok(hospSearch.includes('Больницы'));
  assert.ok(hospSearch.includes('Лікарні'));
  const godSearch = i18n.searchRow('God mode', { title: 'Self Menu', kind: 'toggle' });
  assert.ok(godSearch.includes('God mode'));
  assert.ok(godSearch.includes('Режим бога (бессмертие)'));
  assert.ok(godSearch.includes('Режим бога (безсмертя)'));

  i18n.applyStatic();
  assert.equal(docEl.lang, 'en');
  assert.equal(doc.title, 'Leonida map');
  assert.equal(langSelect.value, 'en');
  assert.equal(langSelect.attrs['aria-label'], 'Language');

  i18n.setLang('uk');
  assert.equal(storage.leonidaLang, 'uk');
  assert.equal(docEl.lang, 'uk');
  assert.equal(doc.title, 'Карта Леоніди');
  assert.equal(langSelect.value, 'uk');
  assert.equal(langSelect.attrs['aria-label'], 'Мова');

  i18n.setLang('ru');
  assert.equal(storage.leonidaLang, 'ru');
  assert.equal(docEl.lang, 'ru');
  assert.equal(doc.title, 'Карта Леониды');
  assert.equal(langSelect.value, 'ru');
  assert.equal(langSelect.attrs['aria-label'], 'Язык');
});

test('web/i18n.js formats Ukrainian and Russian plurals, units, dynamic rows, messages, and shared formatters', () => {
  const { i18n } = loadI18n('uk');

  /* Plurals */
  assert.equal(i18n.plural(1, 'place'), '1 місце');
  assert.equal(i18n.plural(2, 'place'), '2 місця');
  assert.equal(i18n.plural(5, 'place'), '5 місць');
  assert.equal(i18n.plural(11, 'place'), '11 місць');
  assert.equal(i18n.plural(21, 'place'), '21 місце');
  assert.equal(i18n.plural(22, 'place'), '22 місця');
  assert.equal(i18n.plural(1, 'marker'), '1 мітка');
  assert.equal(i18n.plural(3, 'marker'), '3 мітки');
  assert.equal(i18n.plural(5, 'marker'), '5 міток');
  assert.equal(i18n.plural(1, 'secret'), '1 секрет');
  assert.equal(i18n.plural(4, 'secret'), '4 секрети');
  assert.equal(i18n.plural(12, 'secret'), '12 секретів');
  assert.equal(i18n.plural(1, 'mission'), '1 місія');
  assert.equal(i18n.plural(2, 'mission'), '2 місії');
  assert.equal(i18n.plural(5, 'mission'), '5 місій');

  /* Units & distances */
  assert.equal(i18n.trUnit(' km/h'), ' км/год');
  assert.equal(i18n.trUnit(' min'), ' хв');
  assert.equal(i18n.trUnit(' km/h', 'ru'), ' км/ч');
  assert.equal(i18n.trUnit(' min', 'ru'), ' мин');
  assert.equal(i18n.far(240), '240 м');
  assert.equal(i18n.far(1500), '1,5 км');
  assert.equal(i18n.far(1500, 'ru'), '1,5 км');
  assert.equal(i18n.far(1500, 'en'), '1.5 km');

  /* Dynamic trRow & trMsg in UK */
  assert.equal(i18n.trRow('Cards: Vice City'), 'Картки: Vice City');
  assert.equal(i18n.trRow('Paint 2'), 'Колір 2');
  assert.equal(i18n.trRow('Slot 3'), 'Слот 3');
  assert.equal(i18n.trRow('Bodyguard 1'), 'Охоронець 1');
  assert.equal(i18n.trRow('Outfit 4'), 'Образ 4');
  assert.equal(i18n.trRow('30 seconds'), '30 сек');
  assert.equal(i18n.trRow('90 degrees'), '90°');
  assert.equal(i18n.trRow('4 pieces'), '4 шт.');
  assert.equal(i18n.trRow('2 of 5'), '2 з 5');
  assert.equal(i18n.trRow('Search: car'), 'Пошук: car');
  assert.equal(i18n.trRow('Type 2'), 'Тип 2');
  assert.equal(i18n.trRow('For men, 12'), 'Чоловіче, 12');
  assert.equal(i18n.trRow('For women, 7'), 'Жіноче, 7');
  assert.equal(i18n.trRow('Your vehicle now sounds like: Banshee'), 'Звук двигуна: Banshee');
  assert.equal(i18n.trRow('God mode (Lucia)'), 'Режим бога (безсмертя) (Люсія)');
  assert.equal(i18n.trMsg('Done: Clear', { title: 'Weather Menu', kind: 'action' }), 'Готово: Ясно');
  assert.equal(i18n.trMsg('Police on map: on.'), 'Поліція на карті: увімк.');
  assert.equal(i18n.trMsg('Police on map: off.'), 'Поліція на карті: вимк.');

  /* Shared dynamic formatters in UK, RU, EN */
  assert.equal(i18n.of(3, 10), '3 з 10');
  assert.equal(i18n.foundTotal(12, 566), '12 з 566 знайдено');
  assert.equal(i18n.progressSub(1, 5, 250), '1 з 5 · найближча точка за 250 м');
  assert.equal(i18n.showMore(200), 'Показати ще 200');
  assert.equal(i18n.showCount(45, 'place'), 'Показати 45 місць');
  assert.match(i18n.noMissionsAs(2), /Люсію/);
  assert.equal(i18n.missionsOnMap(2), '2 місії на карті зараз');
  assert.equal(i18n.listCount(10, 45, 'place', 3, true), '10 з 45 місць, 3 знайдено');
  assert.equal(i18n.playingAs(1), 'Ви граєте за Джейсона');
  assert.equal(i18n.playingAs(2), 'Ви граєте за Люсію');
  assert.equal(i18n.away(1200), '1,2 км від вас');
  assert.equal(i18n.wantedStars(3), 'Розшук: 3 з 6');
  assert.equal(i18n.wantedStars(0), 'Без розшуку');
  assert.equal(i18n.trRow('Pin 1'), 'Позначка 1');
  assert.equal(i18n.arrivedAt('Pin 1'), 'Ви прибули: Pin 1.');
  assert.equal(i18n.trMsg(i18n.arrivedAt('Clear')), 'Ви прибули: Clear.');
  assert.equal(i18n.newMission('Heist Prep'), 'Нова місія: Heist Prep.');
  assert.equal(i18n.newMissions(3), 'Нових місій на карті: 3.');
  assert.equal(i18n.stepperLabel('less', 'Швидкість'), 'Менше: Швидкість');
  assert.equal(i18n.stepperLabel('next', 'Погода'), 'Наступний: Погода');
  assert.equal(i18n.readingMenu(4), 'Сканування меню… завантажено сторінок: 4');
  assert.equal(i18n.policeNear(2), 'Поліція поруч: 2');

  /* Switch to EN and verify same formatters */
  i18n.setLang('en');
  assert.equal(i18n.foundTotal(12, 566), '12 of 566 found');
  assert.equal(i18n.playingAs(2), 'Playing as Lucia');
  assert.equal(i18n.wantedStars(2), '2 of 6 stars');
  assert.equal(i18n.arrivedAt('Clear'), 'Arrived at Clear.');
  assert.equal(i18n.policeNear(2), '2 police near');
});

test('UI modules have no RU/EN lang ternaries and page.html builds cleanly in /tmp with full PAGE_DATA translation coverage', () => {
  for (const file of [MAP_PATH, TRAINER_PATH]) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(/i18n\.lang\s*[!=]=/.test(src), false, `${path.basename(file)} still contains i18n.lang conditional`);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leonida-ui-build-'));
  try {
    const outDir = path.join(tmp, 'build');
    execFileSync('python3', ['-B', path.join(ROOT, 'tools', 'build_page.py')], {
      cwd: ROOT,
      env: { ...process.env, LEONIDA_BUILD: outDir },
      stdio: 'pipe',
    });
    const html = fs.readFileSync(path.join(outDir, 'page.html'), 'utf8');
    const scriptMatch = /<script>\s*([\s\S]*?)\s*<\/script>/.exec(html);
    assert.ok(scriptMatch, 'Built page.html missing inline script');
    const jsFile = path.join(tmp, 'bundle.js');
    fs.writeFileSync(jsFile, scriptMatch[1], 'utf8');
    execFileSync(process.execPath, ['--check', jsFile], { stdio: 'pipe' });

    /* Verify built PAGE_DATA categories and kind descriptions translate in RU and UK */
    const pdMatch = /catalogue, notesMax \} = (\{[\s\S]*?\});/.exec(html);
    assert.ok(pdMatch, 'PAGE_DATA JSON not found in built page.html');
    const pd = JSON.parse(pdMatch[1]);
    const { i18n } = loadI18n('uk');
    for (const k of ['places', 'secrets']) {
      for (const cat of pd.data[k].cats) {
        if (/^Pay 'n'/.test(cat)) continue;
        assert.notEqual(i18n.trCat(cat, 'ru'), cat, `Category untranslated in RU: ${cat}`);
        assert.notEqual(i18n.trCat(cat, 'uk'), cat, `Category untranslated in UK: ${cat}`);
      }
    }
    for (const [kind, [, desc]] of Object.entries(pd.kinds)) {
      if (!desc) continue;
      assert.notEqual(i18n.tr(desc, null, 'ru'), desc, `Kind description untranslated in RU: ${kind}`);
      assert.notEqual(i18n.tr(desc, null, 'uk'), desc, `Kind description untranslated in UK: ${kind}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
