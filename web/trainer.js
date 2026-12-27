/* The trainer: the pages of the menu that runs in the game, one at a time. The PS5 answers with the rows of a page, and
 * after every change with the page as it is then. */
const trainer = (() => {
  const REFRESH = 2000;
  const path = []; /* the rows that lead to the page that is shown */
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
  const pathText = (steps) => steps.join('.') || '-';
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
      answer = { problem: 'The PS5 did not answer.' };
    }
    isAsking = false;
    resolve(answer);
    askNext();
  }

  /* A long page comes in parts. */
  async function complete(steps, answer, isUrgent) {
    while (answer.rows && answer.next) {
      const more = await ask(`/menu?p=${pathText(steps)}&f=${answer.next}`, {}, isUrgent);
      if (!more.rows || more.next === answer.next) break;
      answer.rows.push(...more.rows);
      answer.next = more.next;
    }
    if (answer.rows) known.set(pathText(steps), { steps, ...answer });
    return answer;
  }
  const load = async (steps, isUrgent) =>
    complete(steps, await ask(`/menu?p=${pathText(steps)}&f=0`, {}, isUrgent), isUrgent);

  function tell(text) {
    $('tmsg').textContent = text;
    $('tmsg').hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => ($('tmsg').hidden = true), 4000);
  }

  async function change(steps, index, row, value) {
    const url =
      `/row?p=${pathText(steps)}&r=${index}&k=${row.key}` + (value === undefined ? '' : `&v=${value}`);
    const answer = await complete(
      steps,
      await ask(url, { method: 'POST', headers: { 'X-Leonida': '1' } }),
      true,
    );
    if (answer.problem) tell(answer.problem);
    else if (value === undefined) tell(`Done: ${plain(row.label)}`);
    if (answer.rows && pathText(steps) === pathText(path)) page = answer;
    render(!!answer.problem);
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
    problem = answer.problem || '';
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
      found.rows.forEach((row, i) => {
        if (row.kind === 'page' && !row.changes && !row.missing && steps.length < 7) next.push([...steps, i]);
      });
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
        .map((row, index) => ({ steps, index, row }))
        .filter(({ row }) => row.kind !== 'section' && !row.missing)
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
      box.onchange = () => set(box.checked ? 1 : 0);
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
        set(current.toFixed(places(row)));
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
      if (!row.names) {
        const line = document.createElement('div');
        line.className = 'stepper';
        const value = document.createElement('span');
        value.className = 'value';
        let current = row.value;
        const move = (by) => set((current + by + row.count) % row.count);
        line.append(
          button('−', `Previous ${plain(row.label)}`, () => move(-1)),
          value,
          button('+', `Next ${plain(row.label)}`, () => move(1)),
        );
        item.append(line);
        return (now) => {
          current = now.value;
          value.textContent = `${now.value + 1} of ${row.count}`;
        };
      }
      const list = document.createElement('select');
      list.setAttribute('aria-label', plain(row.label));
      row.names.forEach((name, i) => list.append(new Option(plain(name), i)));
      list.onchange = () => set(list.value);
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
  const canUse = (row) => !row.missing && (row.kind === 'action' || (row.use && !controls[row.kind]));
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
      await change(entry.steps, entry.index, entry.row);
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
      const index = rows.findIndex((r) => r.label === BACK && !r.missing);
      if (index >= 0) return { steps, index, row: rows[index] };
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
      await change(back.steps, back.index, back.row);
      b.disabled = false;
    };
    return !!back;
  }

  function makeRow({ steps, index, row }, at) {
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
    const about = row.missing ? 'Not in this version of the game' : plain(row.about || '');
    if (about) {
      const small = document.createElement('small');
      small.textContent = about;
      text.append(small);
    }
    if (row.missing) {
      item.className = 'missing';
      item.append(rowIcon(row.label, title), text);
    } else if (row.kind === 'page') {
      const link = button('', '', () => open([...steps, index]));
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
      const control = controls[row.kind]?.(item, row, (value) => change(steps, index, row, value));
      const update =
        control &&
        ((now) => {
          control(now);
          sign.classList.toggle('on', row.kind === 'toggle' && !!now.value);
        });
      update?.(row);
      item.update = update;
      if (row.kind === 'action' || row.use) {
        const verb = isTryingOn ? 'Try on' : 'Use';
        const b = button(verb, `${verb} ${plain(row.label)}`, async () => {
          b.disabled = true;
          await change(steps, index, row);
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
      : (page?.rows || []).map((row, index) => ({ steps: [...path], index, row }));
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
      entries.map(({ steps, index, row }) => [
        steps,
        index,
        row.kind,
        row.label,
        row.missing,
        row.max,
        row.count,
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
    } else if (page?.steady && isIdle && Date.now() - refreshedAt > REFRESH) {
      refreshedAt = Date.now();
      const steps = [...path];
      load(steps, true).then((answer) => {
        if (!answer.rows || pathText(steps) !== pathText(path)) return;
        page = answer;
        render();
      });
    }
  }

  /* Rows of the menu that belong to the map. They are looked up by their labels, as their places may change. */
  const OPTIONS = [
    { page: 'Wanted Level Menu', row: 'Police on map', ph: 'policecar' },
    { page: 'Wanted Level Menu', row: 'Police ignore me', ph: 'detective' },
    { page: 'Wanted Level Menu', row: 'Never wanted', ph: 'shieldcheck' },
    { page: 'Wanted Level Menu', row: 'Clear wanted level', text: 'Clear stars', ph: 'star' },
    { page: 'Teleport Menu', row: 'Auto teleport to waypoint', text: 'Auto waypoint', ph: 'navigationarrow' },
    { page: 'Misc Menu', below: 'Map Menu', row: 'Show the name of each area', text: 'Area names', ph: 'maptrifold' },
  ];
  const OPTIONS_REFRESH = 5000;
  let optionsAt = 0;
  let isReadingOptions = false;
  let areOptionsOpen = false;
  let policeSeen = 0;

  function pathTo({ page: name, below }) {
    const steps = [];
    for (const label of [name, below].filter(Boolean)) {
      const index = known.get(pathText(steps))?.rows.findIndex((r) => r.kind === 'page' && r.label === label);
      if (!(index >= 0)) return null;
      steps.push(index);
    }
    return steps;
  }
  function optionNow(option) {
    const steps = pathTo(option);
    const rows = steps && known.get(pathText(steps))?.rows;
    const index = rows ? rows.findIndex((r) => r.label === option.row && !r.missing) : -1;
    return index < 0 ? null : { steps, index, row: rows[index] };
  }

  /* All of them while they are shown, or only the police while there are marks that may be theirs. */
  async function readOptions() {
    if (isReadingOptions || Date.now() - optionsAt < OPTIONS_REFRESH) return;
    isReadingOptions = true;
    const done = new Set();
    for (const option of areOptionsOpen ? OPTIONS : OPTIONS.slice(0, 1)) {
      if (!known.has('-')) await load([], false);
      if (option.below && !pathTo(option)) {
        const above = pathTo({ page: option.page });
        if (above) await load(above, false);
      }
      const steps = pathTo(option);
      if (!steps || done.has(pathText(steps))) continue;
      done.add(pathText(steps));
      await load(steps, false);
    }
    optionsAt = Date.now();
    isReadingOptions = false;
    showOptions();
  }

  async function useOption(option, b) {
    const now = optionNow(option);
    if (!now) return;
    const isToggle = now.row.kind === 'toggle';
    b.disabled = true;
    const answer = await change(now.steps, now.index, now.row, isToggle ? (now.row.value ? 0 : 1) : undefined);
    b.disabled = false;
    if (answer.problem) say(answer.problem, 'bad');
    else say(isToggle ? `${option.row}: ${now.row.value ? 'off' : 'on'}.` : 'Done.', 'ok');
    showOptions();
  }

  function showOptions() {
    const list = $('optl');
    if (!list.children.length)
      OPTIONS.forEach((option) => {
        const b = button('', '', () => useOption(option, b));
        b.innerHTML = phosphor(option.ph) + '<span></span>';
        b.lastChild.textContent = option.text || option.row;
        list.append(b);
      });
    OPTIONS.forEach((option, i) => {
      const now = optionNow(option);
      const b = list.children[i];
      b.classList.toggle('off', !now);
      b.setAttribute('aria-disabled', !now);
      if (now?.row.kind === 'toggle') b.setAttribute('aria-pressed', !!now.row.value);
      else b.removeAttribute('aria-pressed');
    });
    const head = $('optb');
    if (!head.children.length)
      head.innerHTML = phosphor('policecar') + '<span>Police and map options</span><small></small>' + icon('next');
    const count = policeSeen && isPoliceOnMap() ? `${policeSeen} police near` : '';
    if (head.children[2].textContent !== count) head.children[2].textContent = count;
  }
  const isPoliceOnMap = () => !!optionNow(OPTIONS[0])?.row.value;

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
