/* The game's own pictures of vehicles and weapons, one big one for the row that is looked at. With a mouse it is next to
 * the list. On a touch screen it stays above the list, with the button to use what it shows. The pictures of the rows in
 * view are loaded ahead, one at a time; the PS5 keeps those it has read, and so does the browser. */
const pictures = (() => {
  const known = new Map(); /* the name -> an address for <img>, or '' when there is none */
  const waiting = new Set(); /* the names to load, the most wanted one last */
  const hasMouse = matchMedia('(hover: hover) and (min-width: 761px)');
  let isBusy = false;
  let beside = null; /* the element of that row */
  let looked = null; /* the row that is shown, and its icon */

  async function load(name) {
    const response = await fetch(`/pic?n=${name}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error((await response.json()).msg);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const size = new DataView(bytes.buffer);
    const canvas = document.createElement('canvas');
    canvas.width = size.getUint16(4, true);
    canvas.height = size.getUint16(6, true);
    const blocks = bytes.subarray(8);
    const decode = blocks.length < canvas.width * canvas.height ? bc1 : bc7;
    const pixels = decode(blocks, canvas.width, canvas.height);
    canvas.getContext('2d').putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    return URL.createObjectURL(blob);
  }

  async function next() {
    if (isBusy) return;
    isBusy = true;
    while (waiting.size) {
      const name = [...waiting].at(-1);
      waiting.delete(name);
      try {
        known.set(name, await load(name));
      } catch (error) {
        if (/no such|not supported/.test(error.message)) known.set(name, '');
        else setTimeout(() => again(name), 4000); /* a paused game, for example */
      }
      if (looked?.row.picture === name) draw();
    }
    isBusy = false;
  }
  function want(name) {
    if (!name || known.has(name)) return;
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

  function draw() {
    const box = $(hasMouse.matches ? 'pic' : 'stage').querySelector('.picture');
    const address = known.get(looked.row.picture);
    if (!address) return box.replaceChildren(looked.sign.cloneNode(true));
    const image = new Image();
    image.alt = '';
    image.src = address;
    box.replaceChildren(image);
  }
  function look(row, sign) {
    looked = { row, sign };
    $(hasMouse.matches ? 'picn' : 'stagen').textContent = plain(row.label);
    draw();
    want(row.picture);
  }

  /* Next to the list, as high as the row. */
  function lookBeside(item, row, sign) {
    if (!hasMouse.matches || known.get(row.picture) === '') return hide();
    look(row, sign);
    beside = item;
    $('pic').hidden = false;
    place();
  }
  function place() {
    const card = $('pic');
    if (card.hidden) return;
    const at = beside.getBoundingClientRect();
    const top = at.top + (at.height - card.offsetHeight) / 2;
    card.style.left = `${$('rows').getBoundingClientRect().right + 12}px`;
    card.style.top = `${Math.max(12, Math.min(innerHeight - card.offsetHeight - 12, top))}px`;
  }
  function hide() {
    $('pic').hidden = true;
  }
  $('rows').addEventListener('mouseleave', hide);
  $('rows').addEventListener('scroll', place, { passive: true });
  $('rows').addEventListener('focusout', hide);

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

  return { hasMouse, watch, look, lookBeside, hide, onSwipe: (f) => (move = f) };
})();
