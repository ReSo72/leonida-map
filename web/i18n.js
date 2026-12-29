/* Russian, Ukrainian & English localization for Leonida map + OpenLeonidaMenu trainer.
 * Internal lookups (icons, paint dots, quick options, menu paths) always use the original English strings;
 * display & search use tr() / trRow() so switching RU <-> UK <-> EN works live without breaking anything. */
const i18n = (() => {
  const LANGS = ['ru', 'uk', 'en'];
  const LOCALES = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-US' };
  const { ru, uk } = /*TRANSLATIONS*/ null;
  const DICTS = { ru: ru.dict, uk: uk.dict };
  const CTXS = { ru: ru.ctx, uk: uk.ctx };
  const UNITS_BY_LANG = { ru: ru.units, uk: uk.units };

  function detectBrowserLang() {
    const list = [];
    try {
      if (Array.isArray(navigator.languages)) list.push(...navigator.languages);
      if (navigator.language) list.push(navigator.language);
    } catch {}
    for (const entry of list) {
      const primary = String(entry || '').toLowerCase().split(/[-_]/)[0];
      if (LANGS.includes(primary)) return primary;
    }
    return 'en';
  }

  let lang = detectBrowserLang();
  try {
    const saved = localStorage.leonidaLang;
    if (LANGS.includes(saved)) lang = saved;
  } catch {}

  /* Slavic pluralization (ru & uk): 1 место/місце, 2 места/місця, 5 мест/місць */
  function pluralSlavic(n, locale, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    const num = n.toLocaleString(locale);
    if (a > 10 && a < 20) return `${num} ${many}`;
    if (b === 1) return `${num} ${one}`;
    if (b >= 2 && b <= 4) return `${num} ${few}`;
    return `${num} ${many}`;
  }

  const ROW_WORDS = {
    ru: {
      cardsPrefix: 'Карточки: ',
      paint: 'Цвет',
      search: 'Поиск: ',
      all: 'Все: ',
      type: 'Тип',
      forMen: 'Мужское, ',
      forWomen: 'Женское, ',
      engineSound: 'Звук двигателя: ',
      sec: 'сек',
      pcs: 'шт.',
      of: 'из',
      on: 'вкл.',
      off: 'выкл.',
      done: 'Готово',
      nouns: {
        Slot: 'Слот',
        Bank: 'Банк',
        Bodyguard: 'Телохранитель',
        Guard: 'Охранник',
        Vehicle: 'Транспорт',
        Object: 'Объект',
        Outfit: 'Наряд',
        Body: 'Фигура',
        Place: 'Точка',
        Pin: ru.dict.Pin,
      },
      tags: { male: 'муж.', female: 'жен.', Jason: 'Джейсон', Lucia: 'Лусия' },
    },
    uk: {
      cardsPrefix: 'Картки: ',
      paint: 'Колір',
      search: 'Пошук: ',
      all: 'Усі: ',
      type: 'Тип',
      forMen: 'Чоловіче, ',
      forWomen: 'Жіноче, ',
      engineSound: 'Звук двигуна: ',
      sec: 'сек',
      pcs: 'шт.',
      of: 'з',
      on: 'увімк.',
      off: 'вимк.',
      done: 'Готово',
      nouns: {
        Slot: 'Слот',
        Bank: 'Банк',
        Bodyguard: 'Охоронець',
        Guard: 'Охоронець',
        Vehicle: 'Транспорт',
        Object: 'Об’єкт',
        Outfit: 'Образ',
        Body: 'Статура',
        Place: 'Точка',
        Pin: uk.dict.Pin,
      },
      tags: { male: 'чол.', female: 'жін.', Jason: 'Джейсон', Lucia: 'Люсія' },
    },
  };

  function resolveCtx(text, ctx, active) {
    const table = CTXS[active];
    if (!ctx || !table) return undefined;
    if (typeof ctx === 'string') return table[ctx]?.[text];
    const title = String(ctx.title || '');
    const label = String(ctx.label || '');
    const combined = `${title} ${label}`;
    if (/weapon/i.test(title) && table.weapon?.[text]) return table.weapon[text];
    if (/weather|world|time/i.test(combined) && table.weather?.[text]) return table.weather[text];
    if (/effect|particle|\bfx\b|explo|object|spooner/i.test(combined) && table.effect?.[text])
      return table.effect[text];
    if (/body|stat|self|character|gym|build/i.test(combined) && table.body?.[text]) return table.body[text];
    if (/vehicle|car|garage|spawn/i.test(combined) && table.vehicle?.[text]) return table.vehicle[text];
    if (ctx.kind === 'choice' && table.choice?.[text]) return table.choice[text];
    return undefined;
  }

  function tr(text, ctx, forceLang) {
    const active = forceLang || lang;
    if (active === 'en' || !text) return text;
    return resolveCtx(text, ctx, active) ?? DICTS[active]?.[text] ?? text;
  }

  function trCat(cat, forceLang) {
    const active = forceLang || lang;
    if (active === 'en' || !cat) return cat;
    const dict = DICTS[active];
    if (dict?.[cat]) return dict[cat];
    if (cat.startsWith('Cards: ')) return (ROW_WORDS[active]?.cardsPrefix || 'Cards: ') + cat.slice(7);
    return cat;
  }

  function trUnit(unit, forceLang) {
    const active = forceLang || lang;
    if (active === 'en' || !unit) return unit || '';
    return UNITS_BY_LANG[active]?.[unit] ?? unit;
  }

  /* Translate dynamic menu labels, titles, choices, and formatted values from OpenLeonidaMenu */
  function trRow(raw, ctx, forceLang) {
    const active = forceLang || lang;
    if (active === 'en' || !raw) return raw;
    const dict = DICTS[active] || {};
    const words = ROW_WORDS[active];
    const units = UNITS_BY_LANG[active] || {};
    const byCtx = resolveCtx(raw, ctx, active);
    if (byCtx) return byCtx;
    if (dict[raw]) return dict[raw];
    if (!words) return raw;

    /* Pattern: "<Base> (<N>)" — e.g. "Super cars (28)", "Police & Uniformed Services (14)" */
    let m = /^(.+?) \((\d+)\)$/.exec(raw);
    if (m) {
      const base = trRow(m[1], ctx, active);
      if (base !== m[1]) return `${base} (${m[2]})`;
    }

    /* Pattern: "Cards: <set>" */
    if (raw.startsWith('Cards: ')) return words.cardsPrefix + raw.slice(7);

    /* Pattern: "Paint 1", "Paint 2", "Paint 3" */
    m = /^Paint (\d+)$/.exec(raw);
    if (m) return `${words.paint} ${m[1]}`;

    /* Pattern: "Slot N", "Bank N", "Bodyguard N", "Guard N", "Vehicle N", "Object N", "Outfit N", "Body N", "Place N" */
    m = /^(Slot|Bank|Bodyguard|Guard|Vehicle|Object|Outfit|Body|Place|Pin) (\d+)(.*)$/.exec(raw);
    if (m) {
      const w = words.nouns[m[1]];
      return `${w} ${m[2]}${m[3] ? trRow(m[3], ctx, active) : ''}`;
    }

    /* Pattern: "N seconds", "N degrees", "N pieces", "N of M" */
    m = /^(\d+) seconds$/.exec(raw);
    if (m) return `${m[1]} ${words.sec}`;
    m = /^(\d+) degrees$/.exec(raw);
    if (m) return `${m[1]}°`;
    m = /^(\d+) pieces$/.exec(raw);
    if (m) return `${m[1]} ${words.pcs}`;
    m = /^(\d+) of (\d+)$/.exec(raw);
    if (m) return `${m[1]} ${words.of} ${m[2]}`;

    /* Pattern: "Search: <query>" */
    if (raw.startsWith('Search: ')) return words.search + raw.slice(8);

    /* Pattern: "All <X>" */
    if (raw.startsWith('All ') && dict[raw.slice(4)]) return words.all + dict[raw.slice(4)];

    /* Pattern: "<X> (male)" / "<X> (female)" / "<X> (Jason)" / "<X> (Lucia)" */
    m = /^(.+?) \((male|female|Jason|Lucia)\)$/.exec(raw);
    if (m) {
      const tag = words.tags[m[2]];
      const base = resolveCtx(m[1], ctx, active) || dict[m[1]] || m[1];
      return `${base} (${tag})`;
    }

    /* Pattern: "<X> (m)" / "(m/s)" / "(cm)" / "(s)" / "(ms)" / "(deg/s)" / "(%)" */
    m = /^(.+?) \((m|m\/s|km\/h|cm|s|ms|deg\/s|min|%)\)$/.exec(raw);
    if (m && (resolveCtx(m[1], ctx, active) || dict[m[1]]))
      return `${resolveCtx(m[1], ctx, active) || dict[m[1]]} (${(units[m[2]] || m[2]).trim()})`;

    /* Pattern: "Type N" */
    m = /^Type (\d+)$/.exec(raw);
    if (m) return `${words.type} ${m[1]}`;

    /* Pattern: "For men, N" / "For women, N" */
    if (raw.startsWith('For men, ')) return words.forMen + raw.slice(9);
    if (raw.startsWith('For women, ')) return words.forWomen + raw.slice(11);

    /* Pattern: "Your vehicle now sounds like: X" */
    if (raw.startsWith('Your vehicle now sounds like: ')) return words.engineSound + raw.slice(30);

    return raw;
  }

  /* Translate dynamic status / toast / server messages */
  function trMsg(raw, ctx, forceLang) {
    const active = forceLang || lang;
    if (active === 'en' || !raw) return raw;
    const dict = DICTS[active] || {};
    const words = ROW_WORDS[active];
    if (dict[raw]) return dict[raw];
    if (!words) return raw;
    let m = /^Done: (.+)$/.exec(raw);
    if (m) return `${words.done}: ${trRow(m[1], ctx, active)}`;
    m = /^(.+): (on|off)\.$/.exec(raw);
    if (m) return `${trRow(m[1], ctx, active)}: ${m[2] === 'on' ? words.on : words.off}`;
    return trRow(raw, ctx, active);
  }

  /* Format distances */
  function far(d, forceLang) {
    const en = (forceLang || lang) === 'en';
    if (d < 995) return Math.round(d / 10) * 10 + (en ? ' m' : ' м');
    const km = (d / 1000).toFixed(1);
    return en ? km + ' km' : km.replace('.', ',') + ' км';
  }

  /* Plural helper for Map tabs */
  const PLURALS = {
    ru: {
      marker: ['метка', 'метки', 'меток'],
      secret: ['секрет', 'секрета', 'секретов'],
      place: ['место', 'места', 'мест'],
      mission: ['миссия', 'миссии', 'миссий'],
    },
    uk: {
      marker: ['мітка', 'мітки', 'міток'],
      secret: ['секрет', 'секрети', 'секретів'],
      place: ['місце', 'місця', 'місць'],
      mission: ['місія', 'місії', 'місій'],
    },
  };
  function plural(n, wordKey, forceLang) {
    const active = forceLang || lang;
    if (active === 'en') return n.toLocaleString('en-US') + ' ' + wordKey + (n === 1 ? '' : 's');
    const forms = PLURALS[active]?.[wordKey];
    const loc = LOCALES[active] || 'ru-RU';
    return forms ? pluralSlavic(n, loc, forms[0], forms[1], forms[2]) : `${n.toLocaleString(loc)} ${wordKey}`;
  }

  /* Dynamic messages and accessibility labels. */
  const FORMATS = {
    ru: {
      of: (a, b) => `${a} из ${b}`,
      foundTotal: (g, t) => `${g} из ${t} найдено`,
      nearestPart: (d) => ` · ближайший ${far(d, 'ru')}`,
      showMore: (n) => `Показать ещё ${n}`,
      showCount: (n, w) => `Показать ${plural(n, w, 'ru')}`,
      noMissionsAs: (who) =>
        `Миссий за ${who === 1 ? 'Джейсона' : 'Лусию'} пока не было. Поиграйте за ${who === 1 ? 'него' : 'неё'} с открытой картой, и список заполнится.`,
      missionsOnMap: (n) => `${plural(n, 'mission', 'ru')} на карте сейчас`,
      listCount: (s, p, w, got, filt) =>
        (filt ? `${s.toLocaleString('ru-RU')} из ` : '') +
        plural(p, w, 'ru') +
        (got ? `, ${got} найдено` : ''),
      playingAs: (who) => `Вы играете за ${who === 1 ? 'Джейсона' : 'Лусию'}`,
      away: (d) => `${far(d, 'ru')} от вас`,
      wantedStars: (s) => (s ? `Розыск: ${s} из 6` : ru.dict['Not wanted']),
      arrivedAt: (name) => `Вы прибыли: ${name}.`,
      newMission: (name) => `Новая миссия: ${name}.`,
      newMissions: (n) => `Новых миссий на карте: ${n}.`,
      stepper: { less: 'Меньше: ', more: 'Больше: ', prev: 'Предыдущий: ', next: 'Следующий: ' },
      readingMenu: (pages) => `Сканирование меню… загружено страниц: ${pages}`,
      policeNear: (n) => `Полиция рядом: ${n}`,
    },
    uk: {
      of: (a, b) => `${a} з ${b}`,
      foundTotal: (g, t) => `${g} з ${t} знайдено`,
      nearestPart: (d) => ` · найближча точка за ${far(d, 'uk')}`,
      showMore: (n) => `Показати ще ${n}`,
      showCount: (n, w) => `Показати ${plural(n, w, 'uk')}`,
      noMissionsAs: (who) =>
        `Місій за ${who === 1 ? 'Джейсона' : 'Люсію'} поки не було. Пограйте за ${who === 1 ? 'нього' : 'неї'} з відкритою картою, і список заповниться.`,
      missionsOnMap: (n) => `${plural(n, 'mission', 'uk')} на карті зараз`,
      listCount: (s, p, w, got, filt) =>
        (filt ? `${s.toLocaleString('uk-UA')} з ` : '') +
        plural(p, w, 'uk') +
        (got ? `, ${got} знайдено` : ''),
      playingAs: (who) => `Ви граєте за ${who === 1 ? 'Джейсона' : 'Люсію'}`,
      away: (d) => `${far(d, 'uk')} від вас`,
      wantedStars: (s) => (s ? `Розшук: ${s} з 6` : uk.dict['Not wanted']),
      arrivedAt: (name) => `Ви прибули: ${name}.`,
      newMission: (name) => `Нова місія: ${name}.`,
      newMissions: (n) => `Нових місій на карті: ${n}.`,
      stepper: { less: 'Менше: ', more: 'Більше: ', prev: 'Попередній: ', next: 'Наступний: ' },
      readingMenu: (pages) => `Сканування меню… завантажено сторінок: ${pages}`,
      policeNear: (n) => `Поліція поруч: ${n}`,
    },
    en: {
      of: (a, b) => `${a} of ${b}`,
      foundTotal: (g, t) => `${g} of ${t} found`,
      nearestPart: (d) => ` · nearest ${far(d, 'en')}`,
      showMore: (n) => `Show ${n} more`,
      showCount: (n, w) => `Show ${plural(n, w, 'en')}`,
      noMissionsAs: (who) =>
        `Nothing seen as ${who === 1 ? 'Jason' : 'Lucia'} yet. Play as ${who === 1 ? 'Jason' : 'Lucia'} with this page open and it fills up.`,
      missionsOnMap: (n) => `${plural(n, 'mission', 'en')} on your map now`,
      listCount: (s, p, w, got, filt) =>
        (filt ? `${s.toLocaleString('en-US')} of ` : '') +
        plural(p, w, 'en') +
        (got ? `, ${got} found` : ''),
      playingAs: (who) => `Playing as ${who === 1 ? 'Jason' : 'Lucia'}`,
      away: (d) => `${far(d, 'en')} away`,
      wantedStars: (s) => (s ? `${s} of 6 stars` : 'Not wanted'),
      arrivedAt: (name) => `Arrived at ${name}.`,
      newMission: (name) => `New mission: ${name}.`,
      newMissions: (n) => `${n} new missions on your map.`,
      stepper: { less: 'Less ', more: 'More ', prev: 'Previous ', next: 'Next ' },
      readingMenu: (pages) => `Reading the menu… ${pages} pages so far`,
      policeNear: (n) => `${n} police near`,
    },
  };
  const fmt = () => FORMATS[lang] || FORMATS.en;

  /* Tri-lingual search indexing helpers (en + ru + uk regardless of active language) */
  function uniqueJoin(parts) {
    return [...new Set(parts.filter(Boolean))].join(' ');
  }
  const searchText = (text, ctx) => uniqueJoin([text, tr(text, ctx, 'ru'), tr(text, ctx, 'uk')]);
  const searchCat = (cat) => uniqueJoin([cat, trCat(cat, 'ru'), trCat(cat, 'uk')]);
  const searchRow = (raw, ctx) => uniqueJoin([raw, trRow(raw, ctx, 'ru'), trRow(raw, ctx, 'uk')]);

  function setLang(next) {
    lang = LANGS.includes(next) ? next : detectBrowserLang();
    try {
      localStorage.leonidaLang = lang;
    } catch {}
    document.documentElement.lang = lang;
    applyStatic();
  }

  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = tr('Leonida map');
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      const ctx = el.dataset.i18nCtx || null;
      const target = el.dataset.i18nAttr;
      if (target) el.setAttribute(target, tr(key, ctx));
      else el.textContent = tr(key, ctx);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const v = tr(el.dataset.i18nTitle, el.dataset.i18nCtx || null);
      el.title = v;
      el.setAttribute('aria-label', v);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      if (el.hasAttribute('data-i18n-ph')) return;
      el.setAttribute('aria-label', tr(el.dataset.i18nAria, el.dataset.i18nCtx || null));
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      const ctx = el.dataset.i18nCtx || null;
      const v = tr(el.dataset.i18nPh, ctx);
      el.placeholder = v;
      el.setAttribute('aria-label', el.dataset.i18nAria ? tr(el.dataset.i18nAria, ctx) : v);
    });
    const sel = document.getElementById('lang');
    if (sel) {
      const label = tr('Language');
      if (sel.tagName === 'SELECT') sel.value = lang;
      sel.title = label;
      sel.setAttribute('aria-label', label);
    }
  }

  return {
    get lang() {
      return lang;
    },
    setLang,
    applyStatic,
    tr,
    trCat,
    trRow,
    trMsg,
    trUnit,
    far,
    plural,
    searchText,
    searchCat,
    searchRow,
    of: (a, b) => fmt().of(a, b),
    foundTotal: (g, t) => fmt().foundTotal(g, t),
    progressSub: (g, t, d) => fmt().of(g, t) + (d != null ? fmt().nearestPart(d) : ''),
    showMore: (n) => fmt().showMore(n),
    showCount: (n, w) => fmt().showCount(n, w),
    noMissionsAs: (who) => fmt().noMissionsAs(who),
    missionsOnMap: (n) => fmt().missionsOnMap(n),
    listCount: (s, p, w, got, filt) => fmt().listCount(s, p, w, got, filt),
    playingAs: (who) => fmt().playingAs(who),
    away: (d) => fmt().away(d),
    wantedStars: (s) => fmt().wantedStars(s),
    arrivedAt: (name) => fmt().arrivedAt(name),
    newMission: (name) => fmt().newMission(name),
    newMissions: (n) => fmt().newMissions(n),
    stepperLabel: (dir, label) => (fmt().stepper[dir] || '') + label,
    readingMenu: (pages) => fmt().readingMenu(pages),
    policeNear: (n) => fmt().policeNear(n),
  };
})();
