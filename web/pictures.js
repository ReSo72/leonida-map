/* The game's own pictures of vehicles and weapons, one big one for the row that is looked at. With a mouse it is next to
 * the list. On a touch screen it stays above the list, with the button to use what it shows. The pictures of the rows in
 * view are loaded ahead, one at a time, and the browser keeps a bounded LRU cache of blob URLs. */
const pictures = (() => {
  const MAX_BLOBS = 80;
  const known = new Map(); /* the name -> an address for <img>, or '' when there is none (LRU order) */
  const waiting = new Set(); /* the names to load, the most wanted one last */
  const retryTimers = new Map(); /* name -> timeout id */
  const hasMouse = matchMedia('(hover: hover) and (min-width: 761px)');
  let blobCount = 0;
  let isBusy = false;
  let activeController = null;
  let generation = 0;
  let beside = null; /* the element of that row */
  let looked = null; /* the row that is shown, and its icon */

  function touchKnown(name) {
    if (!known.has(name)) return undefined;
    const value = known.get(name);
    known.delete(name);
    known.set(name, value);
    return value;
  }

  function remember(name, url) {
    if (known.has(name)) {
      const prev = known.get(name);
      if (prev && prev !== url) {
        URL.revokeObjectURL(prev);
        blobCount--;
      }
      known.delete(name);
    }
    known.set(name, url);
    if (url) blobCount++;
    while (blobCount > MAX_BLOBS) {
      let evicted = false;
      for (const [oldName, oldUrl] of known) {
        if (!oldUrl || oldName === looked?.row.picture) continue;
        known.delete(oldName);
        URL.revokeObjectURL(oldUrl);
        blobCount--;
        evicted = true;
        break;
      }
      if (!evicted) break;
    }
  }

  function cancelRetry(name) {
    const id = retryTimers.get(name);
    if (id) {
      clearTimeout(id);
      retryTimers.delete(name);
    }
  }

  async function load(name, controller) {
    const timer = setTimeout(() => controller.abort(), 15000);
    let blob;
    try {
      const response = await fetch(`/pic?n=${name}`, { signal: controller.signal });
      if (!response.ok) {
        let code = response.statusText || 'Could not load picture.';
        try {
          const body = await response.json();
          code = body.error || body.message || body.msg || code;
        } catch {}
        throw new Error(code);
      }
      blob = await response.blob();
    } finally {
      clearTimeout(timer);
    }
    if (!blob || !blob.size) throw new Error('Empty picture response.');
    return URL.createObjectURL(blob);
  }

  async function next() {
    if (isBusy) return;
    isBusy = true;
    while (waiting.size) {
      const name = [...waiting].at(-1);
      waiting.delete(name);
      cancelRetry(name);
      if (known.has(name)) {
        if (looked?.row.picture === name) draw();
        continue;
      }
      const gen = generation;
      const controller = new AbortController();
      activeController = controller;
      try {
        const url = await load(name, controller);
        if (gen !== generation) {
          URL.revokeObjectURL(url);
          continue;
        }
        remember(name, url);
      } catch (error) {
        if (gen !== generation) continue;
        if (error.message === 'picture_gone' || /no such|not supported/.test(error.message)) remember(name, '');
        else if (!retryTimers.has(name)) {
          retryTimers.set(
            name,
            setTimeout(() => {
              retryTimers.delete(name);
              if (gen === generation) again(name);
            }, 4000),
          ); /* a paused game, for example */
        }
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
      }
      if (looked?.row.picture === name) draw();
    }
    isBusy = false;
  }
  function want(name) {
    if (!name || known.has(name)) return;
    cancelRetry(name);
    waiting.delete(name);
    waiting.add(name);
    next();
  }
  function again(name) {
    const isInList = [...document.querySelectorAll('#rows [data-picture]')].some((e) => e.dataset.picture === name);
    if (isInList || looked?.row.picture === name) want(name);
  }

  const watcher = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const name = target.dataset.picture;
      if (!isIntersecting) waiting.delete(name);
      else if (!known.has(name)) waiting.add(name);
    }
    if (looked && waiting.has(looked.row.picture)) want(looked.row.picture);
    next();
  });
  function watch(item, row) {
    item.dataset.picture = row.picture;
    watcher.observe(item);
  }

  function rewatch() {
    watcher.disconnect();
    for (const item of document.querySelectorAll('#rows [data-picture]')) {
      watcher.observe(item);
    }
  }

  function reset() {
    generation++;
    watcher.disconnect();
    waiting.clear();
    for (const id of retryTimers.values()) clearTimeout(id);
    retryTimers.clear();
    looked = null;
    beside = null;
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    hide();
  }

  function draw() {
    if (!looked) return;
    const box = $(hasMouse.matches ? 'pic' : 'stage').querySelector('.picture');
    const address = touchKnown(looked.row.picture);
    if (!address) return box.replaceChildren(looked.sign.cloneNode(true));
    const image = new Image();
    image.alt = '';
    image.src = address;
    box.replaceChildren(image);
  }
  function look(row, sign, ctx) {
    looked = { row, sign };
    $(hasMouse.matches ? 'picn' : 'stagen').textContent = i18n.trRow(plain(row.label), ctx);
    draw();
    want(row.picture);
  }

  /* Next to the list, as high as the row. */
  function lookBeside(item, row, sign, ctx) {
    if (!hasMouse.matches || known.get(row.picture) === '') return hide();
    look(row, sign, ctx);
    beside = item;
    $('pic').hidden = false;
    place();
  }
  function place() {
    const card = $('pic');
    if (card.hidden) return;
    if (!beside || !beside.isConnected) return hide();
    const at = beside.getBoundingClientRect();
    const top = at.top + (at.height - card.offsetHeight) / 2;
    card.style.left = `${$('rows').getBoundingClientRect().right + 12}px`;
    card.style.top = `${Math.max(12, Math.min(innerHeight - card.offsetHeight - 12, top))}px`;
  }
  function hide() {
    beside = null;
    $('pic').hidden = true;
  }
  $('rows').addEventListener('mouseleave', hide);
  $('rows').addEventListener('scroll', place, { passive: true });
  $('rows').addEventListener('focusout', hide);
  window.addEventListener('pagehide', () => {
    reset();
    for (const url of known.values()) if (url) URL.revokeObjectURL(url);
    known.clear();
    blobCount = 0;
  });

  /* A swipe over the picture goes to the next row. */
  let startX = null;
  let move = () => {};
  $('stage').onpointerdown = (event) => (startX = event.clientX);
  $('stage').onpointerup = (event) => {
    const by = startX === null ? 0 : event.clientX - startX;
    startX = null;
    if (Math.abs(by) > 40) move(by < 0 ? 1 : -1);
  };
  $('stage').onpointercancel = () => (startX = null);

  return { hasMouse, watch, rewatch, look, lookBeside, hide, reset, onSwipe: (f) => (move = f) };
})();
