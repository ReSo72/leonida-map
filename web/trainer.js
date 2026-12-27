/* The trainer: the pages of the menu that runs in the game, one at a time. The PS5 answers with the rows of a page, and
 * after every change with the page as it is then. */
const trainer = (() => {
  const REFRESH = 2000;
  const path = []; /* the rows that lead to the page that is shown */
  const known = new Map(); /* pages that were seen, by their path */
  let page = null;
  let shownKey = '';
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
  }

  async function open(steps) {
    path.splice(0, path.length, ...steps);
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

  function makeRow({ steps, index, row }) {
    const item = document.createElement('li');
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
      item.append(text);
    } else if (row.kind === 'page') {
      const link = button('', '', () => open([...steps, index]));
      link.className = 'open';
      link.innerHTML = icon('next');
      link.prepend(text);
      item.append(link);
    } else {
      item.append(text);
      const update = controls[row.kind]?.(item, row, (value) => change(steps, index, row, value));
      update?.(row);
      item.update = update;
      if (row.kind === 'action' || row.use) {
        const use = button('Use', `Use ${plain(row.label)}`, async () => {
          use.disabled = true;
          await change(steps, index, row);
          use.disabled = false;
        });
        item.append(use);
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
      list.replaceChildren(...entries.map(makeRow));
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
    if (!isOpen()) return;
    const isReady = need === '';
    if (!isReady) {
      if (need !== 'world') {
        page = null; /* the game was closed, so all may be different */
        known.clear();
        searchedAll = false;
        shownKey = '';
        $('rows').replaceChildren();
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

  function setMode(name) {
    const isTrainer = name === 'trainer';
    document.body.classList.toggle('trainer', isTrainer);
    document
      .querySelectorAll('[data-m]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === name));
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
  return { show, isThere: false };
})();
