/* The game's own pictures of vehicles and weapons, for the rows that have one. They are loaded one at a time and only when
 * their row comes into view; the PS5 keeps those it has read, and so does the browser. */
const pictures = (() => {
  const known = new Map(); /* the name -> an address for <img>, or '' when there is none */
  const waiting = new Map(); /* the elements that wait for a name */
  let isBusy = false;

  async function load(name) {
    const response = await fetch(`/pic?n=${name}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error((await response.json()).msg);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const size = new DataView(bytes.buffer);
    const canvas = document.createElement('canvas');
    canvas.width = size.getUint16(4, true);
    canvas.height = size.getUint16(6, true);
    const pixels = bc7(bytes.subarray(8), canvas.width, canvas.height);
    canvas.getContext('2d').putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    return URL.createObjectURL(blob);
  }

  function show(e, address) {
    if (!address) return;
    const image = new Image();
    image.alt = '';
    image.src = address;
    e.replaceChildren(image);
    e.disabled = false;
  }

  async function next() {
    if (isBusy) return;
    isBusy = true;
    while (waiting.size) {
      const [name, elements] = [...waiting].at(-1); /* what came into view last is what the player looks at */
      waiting.delete(name);
      if (![...elements].some((e) => e.isConnected)) continue;
      let address = '';
      try {
        address = await load(name);
        known.set(name, address);
      } catch (error) {
        if (/no such|not supported/.test(error.message)) known.set(name, '');
        else setTimeout(() => elements.forEach(watch), 4000); /* a paused game, for example */
      }
      elements.forEach((e) => show(e, address));
    }
    isBusy = false;
  }

  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const name = target.dataset.picture;
        if (!isIntersecting) {
          waiting.get(name)?.delete(target);
          if (!waiting.get(name)?.size) waiting.delete(name);
        } else if (known.has(name)) {
          show(target, known.get(name));
          watcher.unobserve(target);
        } else {
          if (!waiting.has(name)) waiting.set(name, new Set());
          waiting.get(name).add(target);
        }
      }
      next();
    },
    { rootMargin: '120px' },
  );

  /* Starts over for one that is still in the list. */
  function watch(e) {
    if (!e.isConnected) return;
    watcher.unobserve(e);
    watcher.observe(e);
  }

  function open(row, use) {
    $('picb').innerHTML = `<img alt="" src="${known.get(row.picture)}" />`;
    $('picn').textContent = plain(row.label);
    $('picu').onclick = () => {
      $('pic').close();
      use();
    };
    $('pic').showModal();
  }
  $('picx').onclick = () => $('pic').close();
  $('pic').onclick = (event) => event.target === $('pic') && $('pic').close();

  /* The icon of the row, until its picture is there. */
  function thumb(row, title, use) {
    const e = document.createElement('button');
    e.className = 'thumb';
    e.disabled = true;
    e.dataset.picture = row.picture;
    e.setAttribute('aria-label', `Picture of ${plain(row.label)}`);
    e.append(rowIcon(row.label, title));
    e.onclick = () => open(row, use);
    watcher.observe(e);
    return e;
  }
  return { thumb };
})();
