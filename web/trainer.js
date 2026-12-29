/* The trainer: the pages of the menu that runs in the game, one at a time, as its HTTP API gives them. Pages and rows have
 * names, such as "self_menu" and "god_mode", which stay the same when the menu gets new ones. */
const trainer = (() => {
  const REFRESH = 2000;
  const path = []; /* the names of the rows that lead to the page that is shown */
  const client = createMenuQueue();
  const { known, load, pathText, hasPendingRow } = client;
  let navSeq = 0;
  let page = null;
  let shownKey = '';
  let shown = []; /* the entries of the list */
  let problem = '';
  let messageTimer = 0;
  let refreshedAt = 0;
  let searchedAll = false;
  let isSearching = false;

  const isOpen = () => document.body.classList.contains('trainer');
  const words = () => $('tq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const isMissing = (row) => row.available === false; /* in this version of the game */

  function tell(text, ctx) {
    $('tmsg').textContent = i18n.trMsg(text, ctx);
    $('tmsg').hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => ($('tmsg').hidden = true), 4000);
  }

  /* Gives a row a value, or presses it when there is none. Other rows may change with it, so the page is read again. */
  async function change(steps, row, value) {
    const pKey = pathText(steps);
    const answer = await client.change(steps, row, value);
    if (answer.cancelled) return answer;
    const current = known.get(pKey)?.rows.find((r) => r.id === row.id) || row;
    const title = known.get(pKey)?.title || '';
    if (answer.message) tell(plain(answer.message), { title, kind: current.kind });
    else if (value === undefined && answer.ok) tell(`Done: ${plain(current.label)}`, { title, kind: current.kind });
    if (answer.page?.rows && pKey === pathText(path)) {
      page = answer.page;
      refreshedAt = Date.now();
    }
    render(!answer.ok && !hasPendingRow(steps, row.id));
    return answer;
  }

  async function open(steps) {
    const myNav = ++navSeq;
    path.splice(0, path.length, ...steps);
    picked = 0;
    page = known.get(pathText(path)) || null;
    problem = '';
    $('tq').value = '';
    $('tmsg').hidden = true;
    $('tspin').hidden = false;
    pictures.reset();
    render(true);
    $('rows').scrollTop = 0;
    const answer = await load([...path], true);
    if (answer.cancelled || myNav !== navSeq || pathText(steps) !== pathText(path)) return;
    $('tspin').hidden = true;
    problem = answer.message || '';
    page = answer.rows ? answer : null;
    refreshedAt = Date.now();
    render(true);
  }

  /* Goes through all pages with the same rows each time, to search in them. */
  async function readAll() {
    if (isSearching || searchedAll) return;
    isSearching = true;
    const titles = new Set();
    const next = [[]];
    while (next.length && need === '' && words().length) {
      const steps = next.shift();
      const found = known.get(pathText(steps)) || (await load(steps, false));
      if (found.cancelled) {
        next.unshift(steps);
        break;
      }
      if (!found.rows || titles.has(found.title)) continue;
      titles.add(found.title);
      for (const row of found.rows)
        if (row.kind === 'page' && !row.changes && !isMissing(row) && steps.length < 7) next.push([...steps, row.id]);
      render();
    }
    searchedAll = !next.length;
    isSearching = false;
    render();
  }

  function results() {
    const wanted = words();
    const seen = new Set();
    const list = [];
    for (const { steps, title, rows } of known.values()) {
      if (seen.has(title)) continue;
      seen.add(title);
      const matches = rows
        .map((row) => ({ steps, row }))
        .filter(({ row }) => row.kind !== 'section' && !isMissing(row))
        .filter(({ row }) => {
          const rawLabel = plain(row.label);
          const rawTitle = plain(title);
          const rawAbout = plain(row.about || '');
          const ctx = { title: rawTitle, kind: row.kind };
          const text = `${i18n.searchRow(rawLabel, ctx)} ${i18n.searchRow(rawTitle)} ${i18n.searchText(rawAbout)}`.toLowerCase();
          return wanted.every((word) => text.includes(word));
        });
      if (matches.length) list.push({ row: { kind: 'section', label: title } }, ...matches);
      if (list.length > 150) break;
    }
    return list;
  }

  function button(text, label, onclick) {
    const element = document.createElement('button');
    element.textContent = text;
    if (label) element.setAttribute('aria-label', label);
    element.onclick = onclick;
    return element;
  }

  const places = (row) => row.decimals || 0;
  const withUnit = (row, value) => (+value).toFixed(places(row)) + i18n.trUnit(row.unit || '');
  const isNumberSlider = (row) => (row.max - row.min) / (row.step || 1) <= 400;

  /* Each control returns { update, sync } so parameter updates apply without losing focus or clobbering pending edits. */
  const controls = {
    toggle(item, getRow, set, sign, ctx) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'switch';
      box.setAttribute('role', 'switch');
      box.setAttribute('aria-label', i18n.trRow(plain(getRow().label), ctx));
      box.onchange = () => {
        sign.classList.toggle('on', box.checked);
        set(box.checked);
      };
      item.append(box);
      return {
        sync(now) {
          box.setAttribute('aria-label', i18n.trRow(plain(now.label), ctx));
        },
        update(now) {
          box.checked = !!now.value;
          sign.classList.toggle('on', !!now.value);
        },
      };
    },

    number(item, getRow, set, _sign, ctx) {
      const initial = getRow();
      const isSlider = isNumberSlider(initial);
      const value = document.createElement('span');
      value.className = 'value';
      const line = document.createElement('div');
      line.className = 'stepper';
      const input = document.createElement('input');
      input.type = isSlider ? 'range' : 'number';
      Object.assign(input, { min: initial.min, max: initial.max, step: isSlider ? initial.step : 'any' });
      const labelText = (r) => i18n.trRow(plain(r.label), ctx);
      const lessLabel = (r) => i18n.stepperLabel('less', labelText(r));
      const moreLabel = (r) => i18n.stepperLabel('more', labelText(r));
      input.setAttribute('aria-label', labelText(initial));
      let current = initial.value;
      const stepChange = (to) => {
        const r = getRow();
        const clamped = Math.min(r.max, Math.max(r.min, to));
        const nextVal = +clamped.toFixed(places(r));
        current = nextVal;
        input.value = current;
        value.textContent = withUnit(r, current);
        set(nextVal);
      };
      input.oninput = () => isSlider && (value.textContent = withUnit(getRow(), input.value));
      input.onchange = () => input.value !== '' && stepChange(+input.value);
      const dec = button('−', lessLabel(initial), () => stepChange(current - getRow().step));
      const inc = button('+', moreLabel(initial), () => stepChange(current + getRow().step));
      line.append(dec, input, inc);
      item.append(value, line);
      return {
        sync(now) {
          input.min = now.min;
          input.max = now.max;
          input.step = isSlider ? now.step : 'any';
          input.setAttribute('aria-label', labelText(now));
          dec.setAttribute('aria-label', lessLabel(now));
          inc.setAttribute('aria-label', moreLabel(now));
        },
        update(now) {
          current = now.value;
          input.value = now.value;
          value.textContent = withUnit(now, now.value);
        },
      };
    },

    choice(item, getRow, set, _sign, ctx) {
      const initial = getRow();
      const labelText = (r) => i18n.trRow(plain(r.label), ctx);
      if (!initial.names) {
        const line = document.createElement('div');
        line.className = 'stepper';
        const value = document.createElement('span');
        value.className = 'value';
        let current = initial.value;
        const formatChoice = (val, count) => i18n.of(val + 1, count);
        const prevLabel = (r) => i18n.stepperLabel('prev', labelText(r));
        const nextLabel = (r) => i18n.stepperLabel('next', labelText(r));
        const move = (by) => {
          const r = getRow();
          const count = Math.max(1, r.count || 1);
          current = (((current + by) % count) + count) % count;
          value.textContent = formatChoice(current, count);
          set(current);
        };
        const prev = button('−', prevLabel(initial), () => move(-1));
        const next = button('+', nextLabel(initial), () => move(1));
        line.append(prev, value, next);
        item.append(line);
        return {
          sync(now) {
            prev.setAttribute('aria-label', prevLabel(now));
            next.setAttribute('aria-label', nextLabel(now));
          },
          update(now) {
            current = now.value;
            value.textContent = formatChoice(now.value, Math.max(1, now.count || 1));
          },
        };
      }
      const list = document.createElement('select');
      list.setAttribute('aria-label', labelText(initial));
      const optCtx = { title: ctx?.title || '', label: plain(initial.label), kind: 'choice' };
      initial.names.forEach((name, i) => list.append(new Option(i18n.trRow(plain(name), optCtx), i)));
      list.onchange = () => set(+list.value);
      item.append(list);
      return {
        sync(now) {
          list.setAttribute('aria-label', labelText(now));
        },
        update(now) {
          list.value = now.value;
        },
      };
    },

    info(item, _getRow, _set, _sign, ctx) {
      const value = document.createElement('span');
      value.className = 'value';
      item.append(value);
      return {
        sync() {},
        update(now) {
          value.textContent = i18n.trRow(plain(now.value || ''), ctx);
        },
      };
    },
  };

  /* On a touch screen, a list of things with pictures is one to pick from: the picture above it has the button. */
  let picked = 0;
  let isPicking = false;
  let isTryingOn = false;
  const canUse = (row) => !isMissing(row) && row.kind === 'action';
  function pick(at) {
    const list = $('rows');
    const entry = shown[at];
    if (!entry || !list.children[at]) return;
    list.children[picked]?.querySelector('.pick')?.setAttribute('aria-pressed', false);
    picked = at;
    const b = list.children[at].querySelector('.pick');
    b.setAttribute('aria-pressed', true);
    const title = entry.steps && known.get(pathText(entry.steps))?.title;
    pictures.look(entry.row, b.querySelector('.ic'), { title: plain(title || ''), kind: entry.row.kind });
    $('stageu').onclick = async () => {
      const latest = shown[at];
      if (!latest) return;
      $('stageu').disabled = true;
      await change(latest.steps, latest.row);
      $('stageu').disabled = false;
    };
  }
  pictures.onSwipe((by) => {
    let at = picked + by;
    while (shown[at] && !canUse(shown[at].row)) at += by;
    if (!shown[at]) return;
    pick(at);
    $('rows').children[at].scrollIntoView({ block: 'nearest' });
  });
  pictures.hasMouse.onchange = () => {
    shownKey = '';
    pictures.hide();
    render(true);
  };
  function startPicking(entries) {
    const usable = entries.filter(({ row }) => canUse(row));
    isPicking =
      !pictures.hasMouse.matches && usable.filter(({ row }) => row.picture).length > usable.length / 2;
    $('stage').hidden = !isPicking;
  }

  /* People and animals have no pictures, so they are to be tried on, with the way back always in reach. */
  const BACK = 'Back to my character';
  const isModels = () =>
    page?.title === 'Favourite models' || known.get(pathText(path.slice(0, -1)))?.title === 'Model Changer';
  function wayBack() {
    for (let steps = path; steps.length; ) {
      steps = steps.slice(0, -1);
      const rows = known.get(pathText(steps))?.rows || [];
      const row = rows.find((r) => r.label === BACK && !isMissing(r));
      if (row) return { steps, row };
    }
    return null;
  }
  function showBack(isSearch) {
    const back = !isSearch && page && isModels() ? wayBack() : null;
    $('mback').hidden = !back;
    const b = $('mback').firstChild;
    if (!b.children.length) b.innerHTML = phosphor('arrowcounterclockwise') + '<span></span>';
    b.lastChild.textContent = i18n.tr(BACK);
    b.onclick = back
      ? async () => {
          const latest = wayBack();
          if (!latest) return;
          b.disabled = true;
          await change(latest.steps, latest.row);
          b.disabled = false;
        }
      : null;
    return !!back;
  }

  function makeRow({ steps, row }, at) {
    let liveRow = row;
    const getRow = () => liveRow;
    const item = document.createElement('li');
    const title = steps && known.get(pathText(steps))?.title; /* headings of search results have no steps */
    const rowCtx = { title: plain(title || ''), kind: row.kind };
    if (row.kind === 'section') {
      item.className = 'heading';
      item.textContent = i18n.trRow(plain(row.label), rowCtx);
      item.hidden = !item.textContent;
      return item;
    }
    const text = document.createElement('span');
    text.className = 'text';
    const name = document.createElement('b');
    const shownLabel = i18n.trRow(plain(row.label), rowCtx);
    name.textContent = shownLabel;
    text.append(name);
    const about = isMissing(row) ? i18n.tr('Not in this version of the game') : i18n.tr(plain(row.about || ''));
    if (about) {
      const small = document.createElement('small');
      small.textContent = about;
      text.append(small);
    }
    if (isMissing(row)) {
      item.className = 'missing';
      item.append(rowIcon(row.label, title), text);
    } else if (row.kind === 'page') {
      const link = button('', '', () => open([...steps, row.id]));
      link.className = 'open';
      link.innerHTML = icon('next');
      link.prepend(rowIcon(row.label, title), text);
      item.append(link);
    } else {
      const sign = rowIcon(row.label, title, !!row.picture || ((isPicking || isTryingOn) && canUse(row)));
      if (row.picture) pictures.watch(item, row);
      if (isPicking && canUse(row)) {
        const b = button('', '', () => pick(at));
        b.className = 'open pick';
        b.setAttribute('aria-pressed', false);
        b.append(sign, text);
        item.append(b);
        item.syncRow = (now) => {
          liveRow = now;
        };
        return item;
      }
      if (row.picture) {
        item.onmouseenter = () => pictures.lookBeside(item, liveRow, sign, rowCtx);
        item.addEventListener('focusin', item.onmouseenter);
      } else item.onmouseenter = pictures.hide;
      item.append(sign, text);
      const control = controls[row.kind]?.(
        item,
        getRow,
        (value) => change(steps, liveRow, value),
        sign,
        rowCtx,
      );
      item.syncRow = (now) => {
        liveRow = now;
        control?.sync(now);
      };
      if (control) {
        control.update(row);
        item.update = (now) => control.update(now);
      }
      if (row.kind === 'action' || row.press) {
        const verb = i18n.tr(isTryingOn ? 'Try on' : 'Use');
        const b = button(verb, `${verb}: ${shownLabel}`, async () => {
          b.disabled = true;
          await change(steps, liveRow);
          b.disabled = false;
        });
        item.append(b);
      }
    }
    return item;
  }

  /* Values change in place, so that the list does not jump and keeps the focus. */
  function render(isForced) {
    if (!isOpen()) return;
    const isSearch = words().length > 0;
    const entries = isSearch
      ? results()
      : (page?.rows || []).map((row) => ({ steps: [...path], row }));
    $('ttitle').textContent = isSearch
      ? i18n.tr('Results')
      : i18n.trRow(plain(page?.title || (path.length ? '…' : 'Main Menu')));
    $('tback').hidden = isSearch || !path.length;
    const pages = known.size;
    const note = isSearch
      ? isSearching
        ? i18n.readingMenu(pages)
        : entries.length
          ? ''
          : i18n.tr('Nothing found. Lists that change, such as vehicles to spawn, are only on their own pages.')
      : i18n.trMsg(problem);
    $('tnote').textContent = note;
    $('tnote').hidden = !note;

    isTryingOn = showBack(isSearch);
    const key =
      i18n.lang +
      JSON.stringify(
        entries.map(({ steps, row }) => [
          steps,
          row.id,
          row.kind,
          row.label,
          row.about || '',
          row.available,
          !!row.press,
          row.picture || '',
          row.kind === 'number' ? isNumberSlider(row) : '',
          row.names ? row.names.join('\0') : '',
          isTryingOn,
        ]),
      );
    const list = $('rows');
    if (key !== shownKey) {
      shownKey = key;
      shown = entries;
      pictures.reset();
      startPicking(entries);
      list.replaceChildren(...entries.map(makeRow));
      if (isPicking) {
        const nextPick =
          shown[picked] && canUse(shown[picked].row) ? picked : shown.findIndex((e) => canUse(e.row));
        if (nextPick >= 0) pick(nextPick);
      }
      return;
    }
    shown = entries;
    entries.forEach(({ steps, row }, i) => {
      const item = list.children[i];
      if (!item || !steps) return; // Search headings have no path or control.
      item.syncRow?.(row);
      if (hasPendingRow(steps, row.id)) return;
      const focusedInput =
        item.contains(document.activeElement) &&
        document.activeElement.tagName === 'INPUT' &&
        document.activeElement.type !== 'checkbox';
      if (
        item.update &&
        (isForced || !item.contains(document.activeElement) || row.kind === 'toggle' || (!focusedInput && row.kind === 'number'))
      )
        item.update(row);
    });
  }

  /* Called with every news from the PS5. */
  function show() {
    const isReady = need === '';
    if (!isReady && need !== 'world' && (page || known.size || client.busy || shownKey)) {
      // Invalidate requests even if the map is the active tab when the game closes.
      client.reset();
      navSeq++;
      page = null;
      searchedAll = false;
      shownKey = '';
      shown = [];
      pictures.reset();
      $('rows').replaceChildren();
      $('tspin').hidden = $('stage').hidden = $('mback').hidden = true;
      path.length = 0;
    }
    options();
    if (!isOpen()) return;
    if (!isReady) {
      $('trainer').hidden = !page;
      return;
    }
    $('trainer').hidden = false;
    if (!trainer.isThere) {
      problem = 'The trainer needs OpenLeonidaMenu. The menu in the game is another one.';
      page = null;
      return render();
    }
    const isIdle = !document.hidden && !client.busy && !isSearching && !words().length;
    if (!page && isIdle && Date.now() - refreshedAt > REFRESH) {
      refreshedAt = Date.now();
      open([...path]);
    } else if (page && !page.changes && isIdle && Date.now() - refreshedAt > REFRESH) {
      refreshedAt = Date.now();
      const steps = [...path];
      const seq = client.revision;
      const nav = navSeq;
      load(steps, false).then((answer) => {
        if (!answer.rows || seq !== client.revision || nav !== navSeq || pathText(steps) !== pathText(path)) return;
        page = answer;
        render();
      });
    }
  }

  /* Rows of the menu that belong to the map. */
  const OPTIONS = [
    { page: 'wanted_level_menu', id: 'police_on_map', row: 'Police on map', ph: 'policecar' },
    { page: 'wanted_level_menu', id: 'police_ignore_me', row: 'Police ignore me', ph: 'detective' },
    { page: 'wanted_level_menu', id: 'never_wanted', row: 'Never wanted', ph: 'shieldcheck' },
    { page: 'wanted_level_menu', id: 'clear_wanted_level', row: 'Clear stars', ph: 'star' },
    { page: 'teleport_menu', id: 'auto_teleport_to_waypoint', row: 'Auto waypoint', ph: 'navigationarrow' },
    { page: 'misc_menu/map_menu', id: 'show_the_name_of_each_area', row: 'Area names', ph: 'maptrifold' },
  ];
  const OPTIONS_REFRESH = 5000;
  let optionsAt = 0;
  let isReadingOptions = false;
  let areOptionsOpen = false;
  let policeSeen = 0;

  const optionNow = (option) => known.get(option.page)?.rows.find((r) => r.id === option.id && !isMissing(r));

  /* All of them while they are shown, or only the police while there are marks that may be theirs. */
  async function readOptions() {
    if (isReadingOptions || Date.now() - optionsAt < OPTIONS_REFRESH) return;
    isReadingOptions = true;
    const pages = new Set((areOptionsOpen ? OPTIONS : OPTIONS.slice(0, 1)).map((option) => option.page));
    for (const name of pages) await load(name.split('/'), false);
    optionsAt = Date.now();
    isReadingOptions = false;
    showOptions();
  }

  async function useOption(option, b) {
    const row = optionNow(option);
    if (!row) return;
    const isToggle = row.kind === 'toggle';
    b.disabled = true;
    const answer = await change(option.page.split('/'), row, isToggle ? !row.value : undefined);
    b.disabled = false;
    if (answer.cancelled) return;
    if (!answer.ok) say(answer.message, 'bad');
    else say(isToggle ? `${option.row}: ${row.value ? 'off' : 'on'}.` : 'Done.', 'ok');
    showOptions();
  }

  function showOptions() {
    const list = $('optl');
    if (!list.children.length)
      OPTIONS.forEach((option) => {
        const b = button('', '', () => useOption(option, b));
        b.innerHTML = phosphor(option.ph) + '<span></span>';
        list.append(b);
      });
    OPTIONS.forEach((option, i) => {
      const now = optionNow(option);
      const b = list.children[i];
      b.lastChild.textContent = i18n.tr(option.row);
      b.classList.toggle('off', !now);
      b.setAttribute('aria-disabled', !now);
      if (now?.kind === 'toggle') b.setAttribute('aria-pressed', !!now.value);
      else b.removeAttribute('aria-pressed');
    });
    const head = $('optb');
    if (!head.children.length)
      head.innerHTML = phosphor('policecar') + '<span></span><small></small>' + icon('next');
    head.children[1].textContent = i18n.tr('Police and map options');
    const count = policeSeen && isPoliceOnMap() ? i18n.policeNear(policeSeen) : '';
    if (head.children[2].textContent !== count) head.children[2].textContent = count;
  }
  const isPoliceOnMap = () => !!optionNow(OPTIONS[0])?.value;

  function options() {
    const isUsable = need === '' && trainer.isThere;
    $('opts').hidden = !isUsable;
    if (!isUsable || isOpen() || document.hidden) return;
    showOptions();
    if ((areOptionsOpen || policeSeen) && !client.busy) readOptions();
  }
  function openOptions(isOpened) {
    areOptionsOpen = isOpened;
    $('optl').hidden = !isOpened;
    $('optb').setAttribute('aria-expanded', isOpened);
    localStorage.leonidaOptions = isOpened ? '1' : '';
    optionsAt = 0;
  }
  $('optb').onclick = () => {
    openOptions(!areOptionsOpen);
    options();
  };
  /* The map tells how many marks there are that the menu made near the player. */
  function countPolice(count) {
    policeSeen = count;
  }

  function setMode(name) {
    const isTrainer = name === 'trainer';
    document.body.classList.toggle('trainer', isTrainer);
    document
      .querySelectorAll('[data-m]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === name));
    if (!isTrainer) {
      pictures.reset();
    } else {
      pictures.hide();
      pictures.rewatch();
      if (isPicking && shown[picked]) pick(picked);
    }
    history.replaceState(null, '', isTrainer ? '#trainer' : location.pathname);
    show();
  }

  document.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
  $('tback').onclick = () => open(path.slice(0, -1));
  $('tq').oninput = () => {
    render(true);
    if (words().length) readAll();
  };
  $('tq').onkeydown = (event) => {
    if (event.key !== 'Escape') return;
    $('tq').value = '';
    render(true);
  };
  function relocalize() {
    shownKey = '';
    showOptions();
    render(true);
  }

  setTimeout(() => setMode(location.hash === '#trainer' ? 'trainer' : 'map'));
  setTimeout(() => openOptions(!!localStorage.leonidaOptions));
  return { show, countPolice, isPoliceOnMap, relocalize, isThere: false };
})();
