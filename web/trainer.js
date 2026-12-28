/* The trainer: the pages of the menu that runs in the game, one at a time, as its HTTP API gives them. Pages and rows have
 * names, such as "self_menu" and "god_mode", which stay the same when the menu gets new ones. */
const trainer = (() => {
  const REFRESH = 2000;
  const path = []; /* the names of the rows that lead to the page that is shown */
  const known = new Map(); /* pages that were seen, by their path */
  let page = null;
  let shownKey = '';
  let shown = []; /* the entries of the list */
  let problem = '';
  let messageTimer = 0;
  let refreshedAt = 0;
  let searchedAll = false;
  let isSearching = false;

  const isOpen = () => document.body.classList.contains('trainer');
  const pathText = (steps) => steps.join('/');
  const words = () => $('tq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);

  /* The PS5 does one thing at a time. What the player asks for goes before the search. */
  const queue = [];
  let isAsking = false;
  function ask(url, options = {}, isUrgent = true) {
    return new Promise((resolve) => {
      queue[isUrgent ? 'unshift' : 'push']({ url, options, resolve });
      askNext();
    });
  }
  async function askNext() {
    if (isAsking || !queue.length) return;
    isAsking = true;
    const { url, options, resolve } = queue.shift();
    let answer;
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
      answer = await response.json();
    } catch {
      answer = { ok: false, message: 'The PS5 did not answer.' };
    }
    isAsking = false;
    resolve(answer);
    askNext();
  }

  async function load(steps, isUrgent) {
    const answer = await ask(`/menu?p=${pathText(steps)}`, {}, isUrgent);
    if (answer.rows) known.set(pathText(steps), { steps, ...answer });
    return answer;
  }

  function tell(text) {
    $('tmsg').textContent = text;
    $('tmsg').hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => ($('tmsg').hidden = true), 4000);
  }

  /* Gives a row a value, or presses it when there is none. Other rows may change with it, so the page is read again. */
  async function change(steps, row, value) {
    const body = JSON.stringify({ path: pathText(steps), row: row.id, value });
    const answer = await ask(value === undefined ? '/press' : '/set', {
      method: 'POST',
      headers: { 'X-Leonida': '1' },
      body,
    });
    if (answer.message) tell(plain(answer.message));
    else if (value === undefined) tell(`Done: ${plain(row.label)}`);
    const now = await load(steps, true);
    if (now.rows && pathText(steps) === pathText(path)) page = now;
    render(!answer.ok);
    return answer;
  }

  async function open(steps) {
    path.splice(0, path.length, ...steps);
    picked = 0;
    page = known.get(pathText(path)) || null;
    problem = '';
    $('tq').value = '';
    $('tmsg').hidden = true;
    $('tspin').hidden = false;
    render(true);
    $('rows').scrollTop = 0;
    const answer = await load([...path], true);
    if (pathText(steps) !== pathText(path)) return;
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
          const text = `${row.label} ${title}`.toLowerCase();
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

  const isMissing = (row) => row.available === false; /* in this version of the game */
  const places = (row) => row.decimals || 0;
  const withUnit = (row, value) => (+value).toFixed(places(row)) + (row.unit || '');

  /* Each control returns how to show a new value, unless the player is changing it right now. */
  const controls = {
    toggle(item, row, set) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'switch';
      box.setAttribute('role', 'switch');
      box.setAttribute('aria-label', plain(row.label));
      box.onchange = () => set(box.checked);
      item.append(box);
      return (now) => (box.checked = !!now.value);
    },

    number(item, row, set) {
      const mostStops = 400;
      const isSlider = (row.max - row.min) / row.step <= mostStops;
      const value = document.createElement('span');
      value.className = 'value';
      const line = document.createElement('div');
      line.className = 'stepper';
      const input = document.createElement('input');
      input.type = isSlider ? 'range' : 'number';
      Object.assign(input, { min: row.min, max: row.max, step: isSlider ? row.step : 'any' });
      input.setAttribute('aria-label', plain(row.label));
      let current = row.value;
      const change = (to) => {
        current = Math.min(row.max, Math.max(row.min, to));
        input.value = current;
        value.textContent = withUnit(row, current);
        set(+current.toFixed(places(row)));
      };
      input.oninput = () => isSlider && (value.textContent = withUnit(row, input.value));
      input.onchange = () => input.value !== '' && change(+input.value);
      line.append(
        button('−', `Less ${plain(row.label)}`, () => change(current - row.step)),
        input,
        button('+', `More ${plain(row.label)}`, () => change(current + row.step)),
      );
      item.append(value, line);
      return (now) => {
        current = now.value;
        input.value = now.value;
        value.textContent = withUnit(row, now.value);
      };
    },

    choice(item, row, set) {
      const list = document.createElement('select');
      list.setAttribute('aria-label', plain(row.label));
      row.names.forEach((name, i) => list.append(new Option(plain(name), i)));
      list.onchange = () => set(+list.value);
      item.append(list);
      return (now) => (list.value = now.value);
    },

    info(item) {
      const value = document.createElement('span');
      value.className = 'value';
      item.append(value);
      return (now) => (value.textContent = plain(now.value || ''));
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
    list.children[picked]?.querySelector('.pick')?.setAttribute('aria-pressed', false);
    picked = at;
    const b = list.children[at].querySelector('.pick');
    b.setAttribute('aria-pressed', true);
    pictures.look(entry.row, b.querySelector('.ic'));
    $('stageu').onclick = async () => {
      $('stageu').disabled = true;
      await change(entry.steps, entry.row);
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
    if (!b.children.length) b.innerHTML = phosphor('arrowcounterclockwise') + `<span>${BACK}</span>`;
    b.onclick = async () => {
      b.disabled = true;
      await change(back.steps, back.row);
      b.disabled = false;
    };
    return !!back;
  }

  function makeRow({ steps, row }, at) {
    const item = document.createElement('li');
    const title = steps && known.get(pathText(steps))?.title; /* headings of search results have no steps */
    if (row.kind === 'section') {
      item.className = 'heading';
      item.textContent = plain(row.label);
      item.hidden = !item.textContent;
      return item;
    }
    const text = document.createElement('span');
    text.className = 'text';
    const name = document.createElement('b');
    name.textContent = plain(row.label);
    text.append(name);
    const about = isMissing(row) ? 'Not in this version of the game' : plain(row.about || '');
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
        return item;
      }
      if (row.picture) {
        item.onmouseenter = () => pictures.lookBeside(item, row, sign);
        item.addEventListener('focusin', item.onmouseenter);
      } else item.onmouseenter = pictures.hide;
      item.append(sign, text);
      const control = controls[row.kind]?.(item, row, (value) => change(steps, row, value));
      const update =
        control &&
        ((now) => {
          control(now);
          sign.classList.toggle('on', row.kind === 'toggle' && !!now.value);
        });
      update?.(row);
      item.update = update;
      if (row.kind === 'action' || row.press) {
        const verb = isTryingOn ? 'Try on' : 'Use';
        const b = button(verb, `${verb} ${plain(row.label)}`, async () => {
          b.disabled = true;
          await change(steps, row);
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
    $('ttitle').textContent = isSearch ? 'Results' : plain(page?.title || (path.length ? '…' : 'Main Menu'));
    $('tback').hidden = isSearch || !path.length;
    const pages = known.size;
    const note = isSearch
      ? isSearching
        ? `Reading the menu… ${pages} pages so far`
        : entries.length
          ? ''
          : 'Nothing found. Lists that change, such as vehicles to spawn, are only on their own pages.'
      : problem;
    $('tnote').textContent = note;
    $('tnote').hidden = !note;

    isTryingOn = showBack(isSearch);
    const key = JSON.stringify(
      entries.map(({ steps, row }) => [
        steps,
        row.id,
        row.kind,
        row.label,
        row.available,
        row.max,
        row.names?.length,
      ]),
    );
    const list = $('rows');
    if (key !== shownKey) {
      shownKey = key;
      shown = entries;
      pictures.hide();
      startPicking(entries);
      list.replaceChildren(...entries.map(makeRow));
      if (isPicking) pick(shown[picked] && canUse(shown[picked].row) ? picked : shown.findIndex((e) => canUse(e.row)));
      return;
    }
    entries.forEach(({ row }, i) => {
      const item = list.children[i];
      if (item.update && (isForced || !item.contains(document.activeElement) || row.kind === 'toggle'))
        item.update(row);
    });
  }

  /* Called with every news from the PS5. */
  function show() {
    const isReady = need === '';
    if (!isReady && need !== 'world' && !isOpen()) known.clear();
    options();
    if (!isOpen()) return;
    if (!isReady) {
      if (need !== 'world') {
        page = null; /* the game was closed, so all may be different */
        known.clear();
        searchedAll = false;
        shownKey = '';
        $('rows').replaceChildren();
        $('stage').hidden = $('mback').hidden = true;
        path.length = 0;
      }
      $('trainer').hidden = !page;
      return;
    }
    $('trainer').hidden = false;
    if (!trainer.isThere) {
      problem = 'The trainer needs OpenLeonidaMenu. The menu in the game is another one.';
      page = null;
      return render();
    }
    const isIdle = !document.hidden && !queue.length && !isAsking && !isSearching && !words().length;
    if (!page && isIdle && Date.now() - refreshedAt > REFRESH) {
      refreshedAt = Date.now();
      open([...path]);
    } else if (page && !page.changes && isIdle && Date.now() - refreshedAt > REFRESH) {
      refreshedAt = Date.now();
      const steps = [...path];
      load(steps, true).then((answer) => {
        if (!answer.rows || pathText(steps) !== pathText(path)) return;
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
        b.lastChild.textContent = option.row;
        list.append(b);
      });
    OPTIONS.forEach((option, i) => {
      const now = optionNow(option);
      const b = list.children[i];
      b.classList.toggle('off', !now);
      b.setAttribute('aria-disabled', !now);
      if (now?.kind === 'toggle') b.setAttribute('aria-pressed', !!now.value);
      else b.removeAttribute('aria-pressed');
    });
    const head = $('optb');
    if (!head.children.length)
      head.innerHTML = phosphor('policecar') + '<span>Police and map options</span><small></small>' + icon('next');
    const count = policeSeen && isPoliceOnMap() ? `${policeSeen} police near` : '';
    if (head.children[2].textContent !== count) head.children[2].textContent = count;
  }
  const isPoliceOnMap = () => !!optionNow(OPTIONS[0])?.value;

  function options() {
    const isUsable = need === '' && trainer.isThere;
    $('opts').hidden = !isUsable;
    if (!isUsable || isOpen() || document.hidden) return;
    showOptions();
    if ((areOptionsOpen || policeSeen) && !queue.length && !isAsking) readOptions();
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
    pictures.hide();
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
  setTimeout(() => setMode(location.hash === '#trainer' ? 'trainer' : 'map'));
  setTimeout(() => openOptions(!!localStorage.leonidaOptions));
  return { show, countPolice, isPoliceOnMap, isThere: false };
})();
