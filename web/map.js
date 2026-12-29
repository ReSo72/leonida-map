/* put in by tools/build_page.py */
const { data: D, tiles: R, markers: I, icons: P0, kinds: C0, labels: L0, phosphor: PH, catalogue, notesMax } = /*PAGE_DATA*/ null;
const $ = (i) => document.getElementById(i);
const all = [];
for (const k of ['places', 'secrets'])
  D[k].rows.forEach((r, i) => {
    const cat = D[k].cats[r[3]];
    const unnamed = !r[0];
    all.push({
      k,
      i,
      id: all.length,
      m: 0,
      unnamed,
      n: unnamed ? i18n.tr('Unnamed place') : r[0],
      x: r[1],
      y: r[2],
      c: cat,
      t: L0[all.length],
      ic: C0[cat.split(':')[0]][0],
      low: ((unnamed ? i18n.searchText('Unnamed place') : r[0]) + ' ' + i18n.searchCat(cat)).toLowerCase(),
    });
  });
let need = 'start',
  me = null,
  sel = null,
  shown = all,
  busy = '',
  follow = false,
  first = true,
  msgT = 0,
  tiles = true,
  hover = null;
const icon = (n, c = '') => `<svg class="${c}"><use href="#i-${n}"/></svg>`,
  SPIN = '<span class="spin"></span>',
  FOUND =
    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path class="tick" d="m8 12.300 2.700 2.700L16 9.500"/></svg>';
const far = (d) => i18n.far(d),
  dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const art = (n) => `<svg viewBox="0 0 24 24"><path d="${P0[n]}"/></svg>`,
  artCache = new Map(),
  artNode = (n) => {
    let svg = artCache.get(n);
    if (!svg) {
      const t = document.createElement('template');
      t.innerHTML = art(n);
      svg = t.content.firstElementChild;
      artCache.set(n, svg);
    }
    return svg.cloneNode(true);
  },
  shape = {},
  glyph = (n) => (shape[n] ??= new Path2D(P0[n]));
let foundProto = null;
function foundBtn() {
  if (!foundProto) {
    foundProto = document.createElement('button');
    foundProto.className = 'f';
    foundProto.innerHTML = FOUND;
  }
  return foundProto.cloneNode(true);
}
function signKey(p) {
  const h = !p.g && p.c ? hue(p) || '' : '';
  return `${p.ic || ''}|${p.let || ''}|${p.g || ''}|${p.m & 1}|${h}`;
}
function fillSign(e, p) {
  e.className = 'ic ' + (p.g || (p.m & 1 ? 'on' : ''));
  e.style.background = '';
  e.style.color = '';
  if (p.ic) {
    e.replaceChildren(artNode(p.ic));
    const h = !p.g && p.c && hue(p);
    if (h && !(p.m & 1)) {
      e.style.background = h;
      e.style.color = '#fff';
    }
  } else {
    const b = document.createElement('b');
    b.textContent = p.let || '?';
    e.replaceChildren(b);
  }
}
/* the round, square or diamond sign in front of a name; a mission shows its person's first letter */
function sign(p) {
  const e = document.createElement('span');
  e.setAttribute('aria-hidden', 'true');
  fillSign(e, p);
  return e;
}
/* descriptions are the game's own, asked for one at a time while it runs; without one, what this kind of place is */
const told = new Map(),
  STAND = {
    o: '',
    m: 'Go to the marker to start it.',
    h: 'The game marks this place in the mission colour.',
    a: 'Something to do here.',
    v: 'Your own vehicle.',
    w: 'Where you set your waypoint.',
    s: 'You had this on your map before. It may be done, or not available right now.',
    p: 'Your own pin.',
  };
const plain = (t) =>
    t
      .replace(/~n~/g, ' ')
      .replace(/~[^~]*~/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  about = (p) => told.get(p.t) || i18n.tr(p.g ? STAND[p.g] : p.k ? C0[p.c.split(':')[0]][1] : '');
let asking = 0;
const queue = [],
  waiting = new Set();
function ask(p) {
  if (!p?.t || told.has(p.t) || waiting.has(p.t) || need == 'game' || need == 'connect' || need == 'start')
    return;
  waiting.add(p.t);
  queue.push(p);
  next1();
}
async function next1() {
  if (asking || !queue.length) return;
  asking = 1;
  const p = queue.shift();
  let again = 8000;
  try {
    const x = await fetch('/text?k=' + p.t, { signal: AbortSignal.timeout(5000) }),
      j = await x.json();
    if (j.text != null) {
      const t = plain(j.text);
      if (t) {
        told.set(p.t, t);
        again = 0;
        if (p.g) p.low += ' ' + t.toLowerCase();
        if (p.el) row(p);
        if (p == sel) panel();
      } else again = 60000;
    }
  } catch {}
  if (again) setTimeout(() => waiting.delete(p.t), again);
  else waiting.delete(p.t);
  asking = 0;
  next1();
}
/* one colour for each kind of place, the same in the list and on the map; what is left stays plain */
const HUE = {},
  GROUPS = [
    ['#a8480f', 'Food', 'food', ['Food & Drink', 'Bars & Clubs', 'Liquor Stores', 'Convenience Stores']],
    [
      '#1f5fae',
      'Shops',
      'shirt',
      ['Clothing Stores', 'Barbers', 'Tattoo Parlors', 'Electronics', 'Pharmacies', 'Hospitals', 'Gyms'],
    ],
    [
      '#5a45b5',
      'Cars',
      'car',
      [
        'Car Dealerships',
        'Car Washes',
        'EV Chargers',
        'Garages',
        'Gas Stations',
        'Mod Shops',
        "Pay 'n' Sprays",
        'Found Vehicles',
        'Marinas',
        'Transit Stations',
        'Transport',
        'Ships',
      ],
    ],
    ['#1d7040', 'Money', 'bank', ['Banks', 'Loan Offices', 'Jewelry Stores', 'Pawn Shops']],
    [
      '#a3231f',
      'Guns and police',
      'shield',
      [
        'Gun Stores',
        'Shooting Ranges',
        'Gang Territory',
        'Restricted Areas',
        'Police Stations',
        'Prisons',
        'Impound Lots',
      ],
    ],
    [
      '#0d6b73',
      'Sights',
      'tower',
      [
        'Activities',
        'Landmarks',
        'Viewpoints',
        'Statues',
        'Cemeteries',
        'Shipwrecks',
        'Curiosities',
        'Discoverables',
        'Hunting Spots',
      ],
    ],
    ['#6f3a9c', 'Cards', 'cards', ['Cards']],
  ];
for (const [c, , , l] of GROUPS) for (const n of l) HUE[n] = c;
const hue = (p) => HUE[p.c.split(':')[0]];
/* places. A mark is 1 for starred, 2 for found, kept on the PS5 so every browser sees it. */
let F = { tab: 'live', sort: 'near', hide: false, cats: [], who: 0, off: [] };
try {
  Object.assign(F, JSON.parse(localStorage.leonida || '{}'));
} catch {}
if (!['live', 'places', 'secrets', 'saved', 'prog'].includes(F.tab)) F.tab = 'live';
if (!Array.isArray(F.cats)) F.cats = [];
if (!Array.isArray(F.off)) F.off = [];
if (![0, 1, 2].includes(F.who)) F.who = 0;
let picked = new Set(F.cats),
  limit = 200,
  sortAt = null;
const key = (p) => p.k + ':' + (p.g ? KIND[p.g] : p.c),
  inTab = (p) => (F.tab == 'saved' ? p.m & 1 : p.k == F.tab);
const word = () => (F.tab == 'live' ? 'marker' : F.tab == 'secrets' ? 'secret' : 'place');
/* what the game has on its own map now */
let live = [],
  liveKey = '',
  liveN = 0;
const KIND = {
    o: 'Current objective',
    m: 'Mission',
    h: 'Marked place',
    a: 'Activity',
    v: 'Your vehicle',
    w: 'Your waypoint',
    s: 'Seen before',
    p: 'My pin',
  },
  HEAD = {
    o: 'Do this now',
    m: 'Missions you can start',
    h: 'Also marked by the game',
    a: 'Activities',
    v: 'Your vehicles',
    w: 'Waypoint',
    s: 'Seen before, not on your map now',
    p: 'My pins',
  },
  poolOf = () =>
    F.tab == 'live'
      ? [...live, ...olds.values()].filter((p) => !F.who || p.g == 'o' || p.g == 'w' || p.w & F.who)
      : F.tab == 'saved'
        ? [...pins, ...all.filter(inTab)]
        : all.filter(inTab),
  real = (p) => p && p.id != null;
/* how much of each set is ticked as found; the map shows what is still missing */
let progRows = null;
const missing = (c) => all.filter((p) => p.k == 'secrets' && !(p.m & 2) && (c == null || p.c == c)),
  closest = (l) => {
    const o = me || v;
    return l.reduce((a, p) => (!a || dist(p, o) < dist(a, o) ? p : a), null);
  };
function openSet(c) {
  F.tab = 'secrets';
  F.hide = $('hide').checked = false;
  $('q').value = '';
  picked = new Set(['secrets:' + c]);
  filter();
  $('list').querySelector('.p')?.focus();
}
function progress() {
  const box = $('list'),
    cats = D.secrets.cats,
    cards = (c) => c.startsWith('Cards: '),
    make = (cls, c) => {
      const li = document.createElement('li'),
        x = document.createElement(c == null ? 'div' : 'button'),
        t = document.createElement('span'),
        n = document.createElement('b'),
        sub = document.createElement('small'),
        bar = document.createElement('span'),
        i = document.createElement('i'),
        nb = document.createElement('button'),
        ok = document.createElement('span');
      li.className = cls;
      t.className = 'tx';
      bar.className = 'bar';
      bar.setAttribute('aria-hidden', 'true');
      bar.append(i);
      t.append(n, sub, bar);
      if (c != null) {
        x.className = 'p';
        x.append(sign({ ic: C0[c.split(':')[0]][0], c }), t);
        x.onclick = () => openSet(c);
        n.textContent = i18n.trCat(c.replace('Cards: ', ''));
      } else x.append(t);
      nb.className = 'nb';
      nb.textContent = i18n.tr('Nearest');
      nb.setAttribute(
        'aria-label',
        i18n.tr('Nearest') + (c == null ? '' : ': ' + n.textContent),
      );
      nb.onclick = () => {
        const p = closest(missing(c));
        if (p) pick(p, true);
      };
      ok.className = 'ok';
      ok.innerHTML = icon('ok');
      ok.append(i18n.tr('Done'));
      li.append(x, nb, ok);
      return { c, li, n, sub, i, nb, ok };
    };
  if (!progRows || !progRows[0].li.isConnected) {
    const f = document.createDocumentFragment(),
      head = (t) => {
        const h = document.createElement('li');
        h.className = 'hd';
        h.textContent = i18n.tr(t);
        f.append(h);
      };
    progRows = [make('sum', null)];
    f.append(progRows[0].li);
    for (const [t, l] of [
      ['Trading cards', cats.filter(cards)],
      ['Sights and finds', cats.filter((c) => !cards(c))],
    ]) {
      head(t);
      for (const c of l) {
        const o = make('', c);
        progRows.push(o);
        f.append(o.li);
      }
    }
    box.replaceChildren(f);
    box.scrollTop = 0;
  }
  const o = me || v,
    ox = o.x,
    oy = o.y,
    stats = new Map();
  const sum = { total: 0, left: 0, near: null, nearD2: Infinity };
  stats.set(null, sum);
  for (const p of all) {
    if (p.k != 'secrets') continue;
    let st = stats.get(p.c);
    if (!st) {
      st = { total: 0, left: 0, near: null, nearD2: Infinity };
      stats.set(p.c, st);
    }
    st.total++;
    sum.total++;
    if (!(p.m & 2)) {
      const dx = p.x - ox,
        dy = p.y - oy,
        d2 = dx * dx + dy * dy;
      st.left++;
      sum.left++;
      if (d2 < st.nearD2) {
        st.nearD2 = d2;
        st.near = p;
      }
      if (d2 < sum.nearD2) {
        sum.nearD2 = d2;
        sum.near = p;
      }
    }
  }
  for (const o of progRows) {
    const st = stats.get(o.c) || { total: 0, left: 0, near: null },
      total = st.total,
      got = total - st.left,
      p = st.near;
    if (o.c == null) {
      o.n.textContent = i18n.foundTotal(got, total);
      o.sub.textContent = st.left
        ? i18n.tr('Counts what you tick as found here, not your save.')
        : i18n.tr('You have found everything.');
    } else o.sub.textContent = i18n.progressSub(got, total, p && me ? dist(p, me) : null);
    o.i.style.width = total ? (got / total) * 100 + '%' : '0%';
    const had = document.activeElement == o.nb;
    o.nb.hidden = !st.left;
    o.ok.hidden = !!st.left;
    if (had && o.nb.hidden) (o.li.querySelector('.p') || $('tabs').querySelector('[data-t=prog]')).focus();
  }
}
const isProg = () => F.tab == 'prog';
const rowCache = new WeakMap(),
  hdCache = new Map();
let moreRow = null,
  renderedItems = [],
  lastRenderedHd = '';
function getHeading(hd) {
  let h = hdCache.get(hd);
  if (!h) {
    h = document.createElement('li');
    h.className = 'hd';
    hdCache.set(hd, h);
  }
  const txt = i18n.tr(hd);
  if (h.textContent !== txt) h.textContent = txt;
  return h;
}
function appendMore() {
  const box = $('list'),
    at = limit,
    prevTop = box.scrollTop;
  limit += 200;
  const slice = shown.slice(at, limit);
  if (moreRow?.li.parentNode === box) moreRow.li.remove();
  const frag = document.createDocumentFragment();
  let last = lastRenderedHd;
  for (const p of slice) {
    const hd = p.g ? HEAD[p.g] : F.tab == 'saved' && pins.length ? 'Places and secrets' : '';
    if (hd && hd != last) {
      last = hd;
      frag.append(getHeading(hd));
    }
    frag.append(getRow(p));
    renderedItems.push(p);
  }
  lastRenderedHd = last;
  if (shown.length > limit) frag.append(getMoreRow(Math.min(200, shown.length - limit)));
  box.append(frag);
  box.scrollTop = prevTop;
  shown[at]?.el?.firstElementChild.focus();
}
function getMoreRow(moreN) {
  if (!moreRow) {
    const li = document.createElement('li'),
      b = document.createElement('button');
    b.className = 'more';
    b.onclick = appendMore;
    li.append(b);
    li.style.gridTemplateColumns = '1fr';
    moreRow = { li, b };
  }
  const txt = i18n.showMore(moreN);
  if (moreRow.b.textContent !== txt) moreRow.b.textContent = txt;
  return moreRow.li;
}
function getRow(p) {
  let rec = rowCache.get(p);
  const isReal = real(p);
  if (!rec || rec.isReal !== isReal) {
    const li = document.createElement('li'),
      b = document.createElement('button'),
      ic = document.createElement('span'),
      tx = document.createElement('span'),
      nm = document.createElement('b'),
      sub = document.createElement('small');
    b.className = 'p';
    b.onclick = () => pick(p, true);
    ic.setAttribute('aria-hidden', 'true');
    tx.className = 'tx';
    tx.append(nm, sub);
    b.append(ic, tx);
    li.append(b);
    let g = null;
    if (isReal) {
      g = foundBtn();
      g.onclick = () => mark(p, 2);
      li.append(g);
    } else li.style.gridTemplateColumns = '1fr';
    rec = {
      li,
      b,
      ic,
      tx,
      nm,
      sub,
      ds: null,
      g,
      isReal,
      icKey: '',
      cls: '',
      nmTxt: '',
      dsTxt: '',
      cur: '',
      pressed: '',
      fTitle: '',
      fAria: '',
    };
    rowCache.set(p, rec);
  }
  p.el = rec.li;
  row(p);
  return rec.li;
}
function setText(el, val) {
  const s = String(val);
  if (el.textContent !== s) el.textContent = s;
}
function setHidden(el, val) {
  const b = !!val;
  if (el.hidden !== b) el.hidden = b;
}
function setAttr(el, name, val) {
  const s = String(val);
  if (el.getAttribute(name) !== s) el.setAttribute(name, s);
}
function filter(keep) {
  setHidden(document.querySelector('.find'), isProg());
  setHidden($('info'), isProg());
  setHidden($('who'), F.tab != 'live');
  setHidden($('lay'), F.tab != 'live');
  setHidden($('quickn'), F.tab != 'places');
  document.querySelectorAll('[data-w]').forEach((b) => setAttr(b, 'aria-pressed', b.dataset.w == F.who));
  if (isProg()) {
    for (const p of renderedItems) p.el = null;
    renderedItems = [];
    lastRenderedHd = '';
    picked.clear();
    F.cats = [];
    try {
      localStorage.leonida = JSON.stringify(F);
    } catch {}
    if (!$('filt').hidden) panelOpen(false);
    shown = missing();
    sortAt = me && { x: me.x, y: me.y };
    progress();
    setText($('sc'), all.filter((p) => p.m & 1).length + pins.length || '');
    document.querySelectorAll('[data-t]').forEach((b) => setAttr(b, 'aria-pressed', b.dataset.t == F.tab));
    return draw();
  }
  const q = $('q').value.trim().toLowerCase(),
    box = $('list'),
    top = box.scrollTop;
  if (!keep) limit = 200;
  F.cats = [...picked];
  try {
    localStorage.leonida = JSON.stringify(F);
  } catch {}
  const pool = poolOf(),
    byName = (a, b) => displayName(a).localeCompare(displayName(b), i18n.lang);
  shown = pool.filter(
    (p) =>
      (!picked.size || picked.has(key(p))) &&
      (!F.hide || F.tab == 'live' || !(p.m & 2)) &&
      (!q || p.low.includes(q)),
  );
  if (F.sort == 'near' && me) {
    const mx = me.x,
      my = me.y;
    sortAt = { x: mx, y: my };
    shown.sort((a, b) => (a.x - mx) ** 2 + (a.y - my) ** 2 - ((b.x - mx) ** 2 + (b.y - my) ** 2));
  } else if (F.sort == 'cat')
    shown.sort((a, b) => trPlaceCat(a).localeCompare(trPlaceCat(b), i18n.lang) || byName(a, b));
  else shown.sort(byName);
  if (F.tab == 'live' || F.tab == 'saved')
    shown.sort((a, b) => 'powmhavs'.indexOf(a.g || 'z') - 'powmhavs'.indexOf(b.g || 'z') || 0);
  const slice = shown.slice(0, limit),
    targetNodes = [],
    nextRendered = [];
  let last = '';
  for (const p of slice) {
    const hd = p.g ? HEAD[p.g] : F.tab == 'saved' && pins.length ? 'Places and secrets' : '';
    if (hd && hd != last) {
      last = hd;
      targetNodes.push(getHeading(hd));
    }
    targetNodes.push(getRow(p));
    nextRendered.push(p);
  }
  lastRenderedHd = last;
  if (shown.length > limit) targetNodes.push(getMoreRow(Math.min(200, shown.length - limit)));
  const targetSet = new Set(targetNodes);
  for (const p of renderedItems) if (!targetSet.has(p.el)) p.el = null;
  renderedItems = nextRendered;
  const children = box.children;
  let same = children.length === targetNodes.length;
  if (same) {
    for (let i = 0; i < targetNodes.length; i++) {
      if (children[i] !== targetNodes[i]) {
        same = false;
        break;
      }
    }
  }
  if (!same) {
    const activeEl = box.contains(document.activeElement) ? document.activeElement : null;
    let prefixLen = children.length;
    if (prefixLen && moreRow && children[prefixLen - 1] === moreRow.li) prefixLen--;
    let isPrefix = prefixLen > 0 && prefixLen <= targetNodes.length;
    if (isPrefix) {
      for (let i = 0; i < prefixLen; i++) {
        if (children[i] !== targetNodes[i]) {
          isPrefix = false;
          break;
        }
      }
    }
    if (isPrefix) {
      if (moreRow?.li.parentNode === box) moreRow.li.remove();
      const frag = document.createDocumentFragment();
      for (let i = prefixLen; i < targetNodes.length; i++) frag.append(targetNodes[i]);
      box.append(frag);
    } else {
      for (let node = box.firstElementChild; node; ) {
        const next = node.nextElementSibling;
        if (!targetSet.has(node)) node.remove();
        node = next;
      }
      let cursor = box.firstElementChild;
      for (let i = 0; i < targetNodes.length; i++) {
        const node = targetNodes[i];
        if (node === cursor) cursor = cursor.nextElementSibling;
        else box.insertBefore(node, cursor);
      }
    }
    if (activeEl && activeEl.isConnected && document.activeElement !== activeEl) {
      activeEl.focus({ preventScroll: true });
    }
  }
  if (!keep) box.scrollTop = 0;
  else if (box.scrollTop !== top) box.scrollTop = top;
  const got = pool.filter((p) => p.m & 2).length,
    on = picked.size || (F.hide && F.tab != 'live') || q;
  setText(
    $('n'),
    F.tab == 'live' && F.who && me && !pool.length
      ? i18n.noMissionsAs(F.who)
      : F.tab == 'live' && (!pool.length || (!me && !live.length))
        ? !me
          ? i18n.tr('Missions show up here once you are in the game world.')
          : i18n.tr('No missions on your map right now.')
        : F.tab == 'live' && !on
          ? ((n) => (n ? i18n.missionsOnMap(n) : i18n.tr('No missions on your map right now.')))(
              live.filter((p) => p.g == 'm' || p.g == 'o').length,
            )
          : F.tab == 'saved' && !pool.length
            ? i18n.tr('Nothing starred yet. Pick a place, then press the star.')
            : !shown.length
              ? i18n.tr('Nothing matches.')
              : i18n.listCount(shown.length, pool.length, word(), got, !!on),
  );
  setHidden($('clr'), !on);
  const c = picked.size + (F.hide && F.tab != 'live' ? 1 : 0);
  setHidden($('hide').parentNode, F.tab == 'live');
  setHidden($('fc'), !c);
  setText($('fc'), c);
  setText($('show'), i18n.showCount(shown.length, word()));
  if ($('none').disabled !== !c) $('none').disabled = !c;
  setText($('sc'), all.filter((p) => p.m & 1).length + pins.length || '');
  document.querySelectorAll('[data-t]').forEach((b) => setAttr(b, 'aria-pressed', b.dataset.t == F.tab));
  draw();
}
const trPlaceCat = (p, forceLang) => {
  if (!p.g) return i18n.trCat(p.c, forceLang);
  if (p.gone) return i18n.tr('No longer on your map', null, forceLang);
  const base = i18n.tr(KIND[p.g] || p.c, null, forceLang);
  const parts = [base];
  if (p.what) parts.push(i18n.tr(p.what, null, forceLang));
  if (p.way && p.g != 'w') parts.push(i18n.tr('your waypoint', null, forceLang));
  return parts.join(', ');
};
const trWho = (p) => {
  if (!p.who) return '';
  return p.who
    .split(', ')
    .map((s) => i18n.tr(s))
    .join(', ');
};
const under = (p) => [p.g ? trWho(p) : trPlaceCat(p), me && far(dist(p, me))].filter(Boolean).join(' · ');
const displayName = (p) => (!p.k || p.g && p.g !== 'p') ? i18n.tr(p.n) : p.n;
function row(p) {
  const li = p.el;
  if (!li) return;
  const rec = rowCache.get(p);
  if (!rec) return;
  const cls = (p == sel ? 'cur' : '') + (p.m & 2 ? ' got' : '');
  if (rec.cls !== cls) {
    rec.cls = cls;
    li.className = cls;
  }
  const nameTxt = displayName(p);
  if (rec.nmTxt !== nameTxt) {
    rec.nmTxt = nameTxt;
    rec.nm.textContent = nameTxt;
  }
  setText(rec.sub, under(p));
  const dsTxt = p.g && about(p) && (p.g != 'v' || told.has(p.t)) ? about(p) : '';
  if (dsTxt) {
    if (!rec.ds) {
      rec.ds = document.createElement('span');
      rec.ds.className = 'ds';
      rec.tx.append(rec.ds);
    }
    if (rec.dsTxt !== dsTxt) {
      rec.dsTxt = dsTxt;
      rec.ds.textContent = dsTxt;
    }
  } else if (rec.ds) {
    rec.ds.remove();
    rec.ds = null;
    rec.dsTxt = '';
  }
  const ik = signKey(p);
  if (rec.icKey !== ik) {
    rec.icKey = ik;
    fillSign(rec.ic, p);
  }
  const cur = String(p == sel);
  if (rec.cur !== cur) {
    rec.cur = cur;
    rec.b.setAttribute('aria-current', cur);
  }
  if (rec.g) {
    const fTitle = i18n.tr('Found');
    if (rec.fTitle !== fTitle) {
      rec.fTitle = fTitle;
      rec.g.title = fTitle;
    }
    const fAria = fTitle + ': ' + nameTxt;
    if (rec.fAria !== fAria) {
      rec.fAria = fAria;
      rec.g.setAttribute('aria-label', fAria);
    }
    const pressed = String(!!(p.m & 2));
    if (rec.pressed !== pressed) {
      rec.pressed = pressed;
      rec.g.setAttribute('aria-pressed', pressed);
    }
  }
}
function catList() {
  const m = new Map();
  for (const p of poolOf()) {
    const k = key(p),
      e = m.get(k) || [
        p.g ? KIND[p.g] : p.c,
        0,
        0,
        p.g
          ? { o: 'flag', m: 'user', h: 'pin', a: 'ticket', v: 'car', w: 'pin', s: 'user', p: 'pin' }[p.g]
          : p.ic,
      ];
    e[1]++;
    e[2] += (p.m >> 1) & 1;
    m.set(k, e);
  }
  for (const k of picked) if (!m.has(k)) picked.delete(k);
  $('cats').replaceChildren(
    ...[...m]
      .sort((a, b) => i18n.trCat(a[1][0]).localeCompare(i18n.trCat(b[1][0]), i18n.lang))
      .map(([k, [c, n, g, ic]]) => {
        const l = document.createElement('label'),
          i = document.createElement('input'),
          t = document.createElement('span'),
          s = document.createElement('small');
        l.className = 'row';
        i.type = 'checkbox';
        i.checked = picked.has(k);
        i.onchange = () => {
          i.checked ? picked.add(k) : picked.delete(k);
          filter();
        };
        t.textContent = i18n.trCat(c);
        s.textContent = g ? i18n.of(g, n) : n;
        l.insertAdjacentHTML('beforeend', art(ic));
        l.prepend(i);
        l.append(t, s);
        return l;
      }),
  );
}
function panelOpen(o) {
  $('filt').hidden = !o;
  $('list').hidden = o;
  $('ft').setAttribute('aria-expanded', o);
  if (o) catList();
}
function clearAll() {
  picked.clear();
  F.hide = $('hide').checked = false;
  $('q').value = '';
  if (!$('filt').hidden) catList();
  filter();
}
$('q').oninput = () => {
  panelOpen(false);
  filter();
};
$('sort').value = F.sort;
if (!$('sort').value) $('sort').value = F.sort = 'near';
$('sort').onchange = () => {
  F.sort = $('sort').value;
  filter();
};
$('hide').checked = F.hide;
$('hide').onchange = () => {
  F.hide = $('hide').checked;
  filter();
};
$('ft').onclick = () => panelOpen($('filt').hidden);
$('show').onclick = () => {
  panelOpen(false);
  $('ft').focus();
};
$('none').onclick = $('clr').onclick = clearAll;
$('filt').onkeydown = $('ft').onkeydown = (e) => {
  if (e.key == 'Escape' && !$('filt').hidden) {
    panelOpen(false);
    $('ft').focus();
  }
};
document.querySelectorAll('[data-t]').forEach(
  (b) =>
    (b.onclick = () => {
      F.tab = b.dataset.t;
      picked.clear();
      if (!$('filt').hidden) catList();
      filter();
    }),
);
const progressError = (message) => say(message, 'bad');
const markStore = mapProgress.marks({
  catalogue,
  count: all.length,
  error: progressError,
  update(text) {
    let changed = false;
    all.forEach((p, i) => {
      const m = Number(text[i]);
      if (p.m !== m) {
        p.m = m;
        changed = true;
      }
    });
    if (changed) {
      filter(true);
      panel();
    }
  },
});
function mark(p, bit) {
  const display = (value) => {
    if (p.m === value) return;
    const focused = p.el?.contains(document.activeElement);
    const index = focused ? shown.indexOf(p) : -1;
    p.m = value;
    filter(true);
    panel();
    if (focused && !p.el) {
      const next = shown[Math.min(index, shown.length - 1)];
      (next?.el?.lastElementChild || $('q')).focus();
    }
  };
  display(p.m ^ bit);
  return markStore.set(p.id, bit, !!(p.m & bit), display);
}
$('star').onclick = () => (real(sel) ? mark(sel, 1) : sel && (!sel.k || sel.g == 'p') && pinIt());
$('got').onclick = () => real(sel) && mark(sel, 2);
function pick(p, center) {
  const o = sel;
  sel = p;
  if (o?.k) row(o);
  if (p?.k) row(p);
  $('sel').hidden = !p;
  if (p) {
    ask(p);
    $('sn').textContent = displayName(p);
    if (center) {
      setFollow(false);
      v.x = p.x;
      v.y = p.y;
      v.s = Math.max(v.s, 0.5);
    }
  }
  panel();
  draw();
}
/* kept on the PS5 for every browser: your pins, and which missions were on the map while you played as whom */
const NAME = { 1: 'Jason', 2: 'Lucia' },
  pins = [],
  olds = new Map(),
  seen = new Map();
let as = 0;
const oneDecimal = (v) => Math.round(v * 10) / 10;
const pinSearch = (n) => (n + ' ' + i18n.searchText('My pin')).toLowerCase();
const pinOf = (n, x, y, pinId) => ({
  pinId,
  k: 'pin',
  g: 'p',
  ic: 'pin',
  m: 0,
  n,
  x,
  y,
  c: 'My pin',
  who: '',
  low: pinSearch(n),
});
function readNotes({ seen: history, pins: rows }) {
  for (const [n, w, x, y, t, letter, ic] of history.slice(-300)) {
    if (!n) continue;
    const existing = seen.get(n);
    if (existing) existing.w |= w & 3;
    else seen.set(n, {
      n, w: w & 3, x, y, t: t >>> 0,
      let: typeof letter === 'string' ? letter.slice(0, 2) : '',
      ic: P0[ic] ? ic : '',
    });
  }
  const previous = new Map(pins.map((p) => [p.pinId, p]));
  pins.length = 0;
  for (const [n, x, y, id] of rows) {
    const pin = pinOf(n || i18n.tr('Pin'), x, y, id);
    pins.push(Object.assign(previous.get(id) || {}, pin));
  }
  if (sel?.g === 'p' && !pins.includes(sel)) pick(null);
  pastOnes();
  filter(true);
  panel();
}
const noteStore = mapProgress.notes({ update: readNotes, error: progressError, maxBytes: notesMax });
let lastRefresh = 0;
function refreshProgress() {
  lastRefresh = Date.now();
  markStore.refresh();
  return noteStore.refresh();
}
function pastOnes() {
  const now = new Set(live.filter((p) => p.g == 'm').map((p) => p.n));
  for (const n of [...olds.keys()]) if (now.has(n) || !seen.has(n)) olds.delete(n);
  for (const e of seen.values())
    if (!now.has(e.n)) {
      const p = olds.get(e.n) || {};
      Object.assign(p, {
        k: 'old',
        g: 's',
        m: 0,
        n: e.n,
        x: e.x,
        y: e.y,
        t: e.t,
        let: e.let,
        ic: e.ic,
        w: e.w,
        who: e.w == 3 ? 'Jason and Lucia' : NAME[e.w] || '',
        c: 'Seen before',
        low: (
          i18n.searchText(e.n) +
          ' ' +
          i18n.searchText('Seen before') +
          ' ' +
          i18n.searchText(e.w == 3 ? 'Jason and Lucia' : NAME[e.w] || '')
        ).toLowerCase(),
      });
      olds.set(e.n, p);
    }
}
function pinIt() {
  if (sel.g == 'p') {
    const index = pins.indexOf(sel);
    if (index < 0 || !noteStore.change({ remove: sel.pinId })) return;
    pins.splice(index, 1);
    pick(null);
    noteStore.flush().then((saved) => {
      if (saved) say('Pin removed.');
    });
  } else {
    let i = 1;
    const prefix = i18n.tr('Pin') + ' ';
    while (pins.some((p) => p.n === prefix + i)) i++;
    const id = Array.from(crypto.getRandomValues(new Uint32Array(3)), (w) => w.toString(16).padStart(8, '0')).join('');
    const p = pinOf(prefix + i, oneDecimal(sel.x), oneDecimal(sel.y), id);
    if (!noteStore.change({ add: [p.n, p.x, p.y, id] })) return;
    pins.push(p);
    pick(p);
    $('pn').focus();
    $('pn').select();
  }
  filter(true);
}
$('pn').oninput = () => {
  if (sel?.g != 'p') return;
  const name = $('pn').value.trim() || i18n.tr('Pin');
  if (name === sel.n) return;
  if (!noteStore.change({ rename: sel.pinId, name })) {
    $('pn').value = sel.n;
    return;
  }
  sel.n = name;
  sel.low = pinSearch(name);
  if ($('q').value || F.sort === 'name') filter(true);
  else if (sel.el) row(sel);
  draw();
};
$('pn').onblur = () => noteStore.flush();
$('pn').onkeydown = (e) => {
  if (e.key == 'Enter') $('go').focus();
};
document.querySelectorAll('[data-w]').forEach(
  (b) =>
    (b.onclick = () => {
      F.who = +b.dataset.w;
      filter();
    }),
);
/* map layers on the Missions tab, and one press to the nearest useful place */
function buildChips() {
  $('lay').replaceChildren();
  for (const [c, n, ic] of GROUPS.slice(0, 6)) {
    const b = document.createElement('button'),
      i = document.createElement('i'),
      t = document.createElement('span');
    i.innerHTML = art(ic);
    i.style.background = c;
    t.textContent = i18n.tr(n);
    b.title = i18n.tr(n);
    b.append(i, t);
    const set = () => b.setAttribute('aria-pressed', !F.off.includes(c));
    set();
    b.onclick = () => {
      F.off = F.off.includes(c) ? F.off.filter((o) => o != c) : [...F.off, c];
      set();
      filter(true);
    };
    $('lay').append(b);
  }
  const head = $('quickn').firstElementChild;
  $('quickn').replaceChildren(head);
  for (const [n, ic, cat] of [
    ['Gas', 'pump', 'Gas Stations'],
    ['Repair', 'spray', "Pay 'n' Sprays"],
    ['Guns', 'gun', 'Gun Stores'],
    ['Clothes', 'shirt', 'Clothing Stores'],
    ['Food', 'food', 'Food & Drink'],
    ['Mods', 'wrench', 'Mod Shops'],
  ]) {
    const b = document.createElement('button');
    b.innerHTML = art(ic);
    b.append(i18n.tr(n, 'chip'));
    b.setAttribute('aria-label', i18n.tr('Nearest') + ': ' + i18n.trCat(cat));
    b.onclick = () => pick(closest(all.filter((p) => p.k == 'places' && p.c == cat)), true);
    $('quickn').append(b);
  }
}
buildChips();
/* console */
const HELP = {
  start: ['Connecting to the PS5…', ''],
  connect: [
    'Not connected',
    'The PS5 is not answering. Check that it is on and that leonida-map is running in the payload manager.',
  ],
  game: ['GTA VI is not running', 'Start GTA VI and load your save. You can browse the map while you wait.'],
  world: ['Waiting for the game world', 'Load your save. The menu can go in once you can walk around.'],
  menu: [
    'One step left',
    'Teleporting needs the Leonida menu. Load it while you are standing in the world, not in a mission or cutscene.',
  ],
  loading: ['Loading the menu…', 'This takes a few seconds. Stay in the game world.'],
  allow: [
    'Let the page use the menu',
    'On the TV, open the menu with R3 + D-pad Right, go to Settings Menu and turn on “Allow external apps”. Everything on your network can use the menu then. If it is not there, your menu is too old.',
  ],
  old: [
    'The menu is too old',
    'This page needs a newer OpenLeonidaMenu. Update it in the payload manager, then restart the game.',
  ],
  late: ['The menu did not start', 'Check that you can walk around in the game, then try again.'],
  ready: ['Connected to GTA VI', 'Ready. You can teleport now.'],
  version: [
    'Different menu version',
    'Teleport is off because this menu does not match the page. Restart the game, then load the menu from this page.',
  ],
};
const STEPS = ['GTA VI is running', 'You are in the game world', 'Leonida menu is loaded', 'The page may use the menu'],
  TODO = ['Start GTA VI', 'Load your save', 'Load the Leonida menu', 'Turn on “Allow external apps”'],
  AT = { game: 0, world: 1, menu: 2, loading: 2, late: 2, version: 2, old: 2, allow: 3, ready: 4 };
let loadT = 0,
  readyT = 0,
  late = false,
  was = false,
  trip = null,
  stepKey = '',
  stKey = '';
function view() {
  const t = Date.now();
  if (need == 'menu') return t < loadT ? 'loading' : late ? 'late' : 'menu';
  if (need == 'allow' && t < loadT - 15000) return 'loading'; /* the menu is still starting */
  if (need == 'world' && was) return 'pause';
  return need || (t < readyT ? 'ready' : '');
}
function panel() {
  const n = view(),
    h = HELP[n],
    off = !!need || n == 'ready';
  const st =
    n == 'pause'
      ? [SPIN, i18n.tr('Waiting for the game world…')]
      : n == 'start' || n == 'loading'
        ? [SPIN, i18n.tr(h[0])]
        : !need
          ? [icon('ok'), as ? i18n.playingAs(as) : i18n.tr('Connected to GTA VI')]
          : [n == 'connect' || n == 'late' || n == 'version' || n == 'old' ? icon('bad') : '', i18n.tr(h[0])];
  if (stKey != st[1]) {
    stKey = st[1];
    $('st').innerHTML = st[0];
    $('st').append(st[1]);
  }
  $('setup').hidden = !h || n == 'start';
  $('quick').hidden = !!h;
  if (h) $('help').textContent = i18n.tr(h[1]);
  const at = AT[n];
  $('steps').hidden = at == null;
  if (at != null && stepKey != n + i18n.lang) {
    stepKey = n + i18n.lang;
    $('steps').innerHTML = STEPS.map((t, i) => i18n.tr(i < at ? t : TODO[i]))
      .map(
        (t, i) =>
          `<li class="${i < at ? 'done' : i == at ? 'now' : ''}">${i < at ? icon('ok') : i > at ? icon('o') : n == 'late' || n == 'version' || n == 'old' ? icon('bad') : n == 'menu' || n == 'allow' ? icon('o') : SPIN}<span>${t}</span></li>`,
      )
      .join('');
  }
  if (at == null) stepKey = '';
  $('load').hidden = n != 'menu' && n != 'late' && n != 'loading';
  $('load').disabled = !!busy || n == 'loading';
  face(
    $('load'),
    busy == '/menu' || n == 'loading' ? 'busy' : '',
    i18n.tr(n == 'late' ? 'Try again' : 'Load the menu'),
    i18n.tr('Loading the menu…'),
  );
  document.querySelectorAll('[data-a]').forEach((b) => {
    b.disabled = !!busy || off;
    const p = busy == '/act?n=' + b.dataset.a ? 'busy' : b.done > Date.now() ? 'ok' : '';
    if (b.p !== p) {
      b.p = p;
      b.old ??= b.firstElementChild.outerHTML;
      b.firstElementChild.outerHTML = p == 'busy' ? SPIN : p ? icon('ok') : b.old;
      b.classList.toggle('done-now', p == 'ok');
    }
  });
  const going = busy.startsWith('/tp') || busy.startsWith('/go') || (trip?.p && trip.p == sel);
  $('go').disabled = !!busy || off || !!going;
  face(
    $('go'),
    going ? 'busy' : sel && sel.done > Date.now() ? 'ok' : '',
    i18n.tr(sel && sel.done > Date.now() ? 'Arrived' : 'Teleport'),
    i18n.tr('On the way…'),
  );
  $('me').disabled = !me;
  if (sel) {
    const d = about(sel),
      k = (sel.ic || sel.let || '') + sel.c + (sel.m & 1) + (sel.g || '');
    $('sn').textContent = displayName(sel);
    $('sa').textContent = d;
    $('sa').hidden = !d;
    if ($('si').k != k) {
      $('si').k = k;
      $('si').replaceChildren(sel.k ? sign(sel) : sign({ ic: 'pin' }));
    }
    let t = sel.k ? trPlaceCat(sel) : i18n.tr(sel.c);
    if (me) t += ' · ' + i18n.away(dist(sel, me));
    $('sd').textContent = t;
    const pin = sel.g == 'p',
      pt = !sel.k;
    for (const [i, b] of [
      ['star', 1],
      ['got', 2],
    ]) {
      $(i).hidden = !real(sel) && !(b == 1 && (pin || pt));
      $(i).setAttribute('aria-pressed', !!(sel.m & b) || (b == 1 && pin));
    }
    const sl = i18n.tr(pin ? 'Remove this pin' : pt ? 'Save as a pin' : 'Star');
    if ($('star').title != sl) {
      $('star').title = sl;
      $('star').setAttribute('aria-label', sl);
    }
    $('sn').hidden = pin;
    $('pn').hidden = !pin;
    if (pin && document.activeElement != $('pn') && $('pn').value != sel.n) $('pn').value = sel.n;
  }
}
/* stars and money as the game shows them; whatever the PS5 could not read stays hidden */
let wasStars = 0;
function hud(j) {
  const s = j.stars,
    c = j.cash,
    t = j.time;
  $('hud').hidden = s == null && c == null && !t;
  $('stars').hidden = s == null;
  $('cash').hidden = c == null;
  $('time').hidden = !t;
  if (s != null) {
    [...$('stars').children].forEach((e, i) => e.classList.toggle('on', i < s));
    $('stars').classList.toggle('new', s > wasStars);
    const stitle = i18n.wantedStars(s);
    if (s != wasStars || $('stars').title !== stitle) $('stars').title = stitle;
    $('stars').setAttribute('aria-label', $('stars').title);
    wasStars = s;
  }
  if (c != null) $('cash').textContent = '$' + c.toLocaleString('en-US');
  if (t) $('time').textContent = t.map((x) => String(x).padStart(2, '0')).join(':');
}
function face(b, p, t, wait) {
  const k = p + t + wait;
  if (b.k == k) return;
  b.k = k;
  b.innerHTML = p == 'busy' ? SPIN : p ? icon('ok') : '';
  b.append(p == 'busy' ? wait : t);
}
function say(t, k = 'ok', back) {
  $('msg').innerHTML = icon(k);
  $('msg').append(i18n.trMsg(t));
  if (back) {
    const b = document.createElement('button');
    b.textContent = i18n.tr('Go back');
    b.onclick = async () => {
      b.disabled = true;
      if (await send(`/go?x=${back.x.toFixed(2)}&y=${back.y.toFixed(2)}`))
        trip = { last: me, end: Date.now() + 20000 };
    };
    $('msg').append(b);
  }
  $('msg').hidden = false;
  clearTimeout(msgT);
  msgT = setTimeout(() => ($('msg').hidden = true), back ? 15000 : k == 'bad' ? 7000 : 4000);
}
async function send(u) {
  if (busy) return;
  busy = u;
  panel();
  let ok = false;
  try {
    const r = await fetch(u, {
        method: 'POST',
        headers: { 'X-Leonida': '1' },
        signal: AbortSignal.timeout(20000),
      }),
      j = await r.json();
    ok = j.ok;
    say(j.msg, ok ? 'ok' : 'bad');
  } catch {
    say('The PS5 did not answer. Nothing was confirmed.', 'bad');
  }
  busy = '';
  panel();
  return ok;
}
document.querySelectorAll('[data-a]').forEach(
  (b) =>
    (b.onclick = async () => {
      const n = +b.dataset.a,
        from = me;
      if (await send('/act?n=' + n)) {
        b.done = Date.now() + 2500;
        if (n != 6) trip = { from, last: from, end: Date.now() + 20000 };
        panel();
      }
    }),
);
$('load').onclick = async () => {
  late = false;
  if (await send('/menu')) {
    loadT = Date.now() + 25000;
    panel();
  }
};
$('go').onclick = async () => {
  const p = sel;
  if (
    p &&
    (await send(
      real(p) ? `/tp?k=${p.k == 'places' ? 13 : 14}&i=${p.i}` : `/go?x=${p.x.toFixed(2)}&y=${p.y.toFixed(2)}`,
    ))
  ) {
    trip = { p, from: me, last: me, end: Date.now() + 20000 };
    panel();
  }
};
/* the PS5 only says the menu took the request; the player's position says whether it worked */
function arrive() {
  if (!trip) return;
  const t = trip;
  if (me) {
    const there = t.p ? dist(me, t.p) < 60 : t.last && dist(me, t.last) > 120;
    t.last = me;
    if (there) {
      trip = null;
      if (t.p) t.p.done = Date.now() + 3000;
      say(
        t.p?.g == 'o'
          ? 'Arrived at the objective.'
          : t.p?.k
            ? i18n.arrivedAt(displayName(t.p))
            : 'Arrived.',
        'ok',
        t.from && dist(t.from, me) > 120 ? t.from : null,
      );
      return;
    }
  }
  if (Date.now() > t.end) {
    trip = null;
    if (t.p) say('You have not arrived. Close the pause menu and try again.', 'bad');
  }
}
async function poll() {
  try {
    const r = await fetch('/state', { signal: AbortSignal.timeout(4000) }),
      j = await r.json();
    const had = need;
    need = j.need;
    if (!need) {
      if (loadT) {
        readyT = Date.now() + 2500;
        loadT = 0;
      }
      was = true;
      late = false;
    } else if (need != 'world') {
      was = false;
      objective('');
    }
    if (loadT && need == 'menu' && Date.now() > loadT) {
      loadT = 0;
      late = true;
    }
    if (!document.hidden && (had === 'connect' || Date.now() - lastRefresh >= 15000)) refreshProgress();
    hud(j);
    trainer.isThere = !!j.trainer;
    me = j.pos && { x: j.pos[0], y: j.pos[1], h: j.pos[3] };
    if (tiles != j.tiles) {
      tiles = j.tiles;
      if (!tiles) say('Map pictures are missing on the PS5, so only places are shown.', 'bad');
    }
    if (me && first) {
      first = false;
      if (!sel) {
        v.x = me.x;
        v.y = me.y;
        v.s = 0.3;
      }
      if (F.sort == 'near') filter();
    }
  } catch {
    need = 'connect';
    was = false;
    me = null;
    hud({});
  }
  if (!me != out) {
    out = !me;
    if (!live.length && F.tab == 'live') filter(true);
  }
  if (!me) setFollow(false);
  if (follow) {
    v.x = me.x;
    v.y = me.y;
  }
  arrive();
  panel();
  trainer.show();
  moved2();
  draw();
  setTimeout(poll, document.hidden ? 3000 : 600);
}
/* the game's own line, with its ~o~colour~s~ marks: a coloured part becomes bold, buttons and icons are left out */
let out = true,
  objText = '';
function objective(t) {
  t = (t || '').trim();
  if (t == objText) return;
  objText = t;
  const e = $('obj'),
    w = document.createElement('span');
  let bold = false,
    plain = '';
  for (const x of t.split(/(~[^~]*~)/)) {
    if (/^~.*~$/.test(x)) {
      const c = x.slice(1, -1);
      if (c == 'n') w.append(' ');
      else if (c == 's' || c == 'w') bold = false;
      else if (c.length == 1 && c != 'b') bold = true;
      else if (c.startsWith('HUD_COLOUR')) bold = true;
    } else if (x) {
      plain += x;
      if (bold) {
        const b = document.createElement('b');
        b.textContent = x;
        w.append(b);
      } else w.append(x);
    }
  }
  plain = plain.replace(/\s+/g, ' ').trim();
  objective.plain = plain;
  e.hidden = !plain;
  e.innerHTML = icon('obj');
  e.append(w);
}
/* The menu marks the police, and things that it made, with a dot that the game itself never uses. The game marks police
 * helicopters by itself. These move all the time, so they are only drawn and not in the list. */
const DOT = 0x448ceb1c,
  LAW_HELI = 0xff3a999d,
  LAW = 0x11229e72;
let dots = [];
function readDots(marks) {
  const had = dots.map((p) => p.x + ',' + p.y).join();
  dots = marks
    .filter((m) => m[1] == DOT || (m[1] == LAW_HELI && m[6] == LAW))
    .map(([, ic, , x, y]) => ({ x, y, heli: ic == LAW_HELI, near: !!me && dist(me, { x, y }) < 320 }));
  trainer.countPolice(dots.filter((p) => p.near && !p.heli).length);
  if (dots.map((p) => p.x + ',' + p.y).join() != had) draw();
}
async function pollLive() {
  if (!document.hidden)
    try {
      const x = await fetch('/live', { signal: AbortSignal.timeout(5000) });
      if (x.ok) {
        const old = new Map(live.map((p) => [p.h + ':' + p.icon, p])),
          next = [];
        const got = await x.json();
        objective(got.text);
        readDots(got.marks);
        const pl = got.marks.find((m) => m[1] == 0xd2cb22a7)?.[5];
        as = pl == 'Jason' ? 1 : pl == 'Lucia' ? 2 : pl ? 0 : as;
        const learned = [];
        for (const [h, ic, f, x1, y1, nm, lab] of got.marks) {
          const t =
            I[ic] ||
            (f & 1
              ? ['m', 'Objective', 'flag']
              : f & 2
                ? ['w', 'Waypoint', 'pin']
                : f & 4
                  ? ((q) => ['h', q ? q.c : 'Place', q ? q.ic : 'pin'])(
                      all.find(
                        (q) =>
                          q.k == 'places' &&
                          dist(q, { x: x1, y: y1 }) < 60 &&
                          (nm || '') &&
                          q.n.startsWith(nm),
                      ) ||
                        all
                          .filter((q) => q.k == 'places')
                          .map((q) => [dist(q, { x: x1, y: y1 }), q])
                          .filter((q) => q[0] < 40)
                          .sort((a, b) => a[0] - b[0])[0]?.[1],
                    )
                  : null);
          if (!t) continue;
          const g = f & 1 ? 'o' : t[0],
            p = old.get(h + ':' + ic) || { k: 'live', h, icon: ic, m: 0 };
          old.delete(h + ':' + ic);
          const own = (nm || '')
              .replace(/~[^~]*~/g, ' ')
              .replace(/\s+/g, ' ')
              .trim(),
            what =
              own && t[1] != 'Objective' && t[1] != 'Waypoint' && own.toLowerCase() != t[1].toLowerCase()
                ? ', ' + t[1]
                : '';
          Object.assign(p, {
            n: (g == 'o' && objective.plain) || own || t[1],
            g,
            x: x1,
            y: y1,
            way: !!(f & 2),
            gone: false,
          });
          p.what =
            own && t[1] != 'Objective' && t[1] != 'Waypoint' && own.toLowerCase() != t[1].toLowerCase()
              ? t[1]
              : '';
          p.c = KIND[g] + what + (f & 2 && g != 'w' ? ', your waypoint' : '');
          p.t = lab || 0;
          p.ic = g == 'o' ? 'flag' : t[2];
          p.let = t[1][0];
          p.who = [
            g == 'o' && own && own != p.n && own != 'Objective'
              ? own
              : t[1] != p.n && t[1] != 'Objective' && t[1] != 'Waypoint' && t[1],
            f & 2 && g != 'w' && 'your waypoint',
          ]
            .filter(Boolean)
            .join(', ');
          p.low = (
            i18n.searchText(p.n) +
            ' ' +
            i18n.searchText(p.who) +
            ' ' +
            p.c +
            ' ' +
            trPlaceCat(p, 'ru') +
            ' ' +
            trPlaceCat(p, 'uk') +
            ' ' +
            (told.get(p.t) || '')
          ).toLowerCase();
          p.w = as;
          if (g == 'm' && own) {
            const e = seen.get(own);
            if (!e || (e.w | as) !== e.w) {
              const entry = e || { n: own, w: 0, x: x1, y: y1, t: p.t, let: p.let, ic: p.ic };
              entry.w |= as;
              seen.set(own, entry);
              learned.push([entry.n, entry.w, oneDecimal(entry.x), oneDecimal(entry.y), entry.t, entry.let, entry.ic]);
            }
            p.w = seen.get(own).w;
          }
          ask(p);
          next.push(p);
        }
        for (const p of old.values()) {
          p.gone = true;
          p.c = 'No longer on your map';
        }
        const fresh = liveN++
          ? next
              .filter((p) => !live.includes(p) || (p.g == 'o' && p.was != 'o'))
              .filter((p) => p.g == 'o' || p.g == 'm')
          : [];
        next.forEach((p) => (p.was = p.g));
        live = next;
        pastOnes();
        if (learned.length) noteStore.change({ seen: learned });
        const k =
          live.map((p) => [p.h, p.icon, p.n, p.c, Math.round(p.x / 20), Math.round(p.y / 20), p.w]).join() +
          olds.size;
        const mis = live.filter((p) => p.g == 'm' || p.g == 'o').length;
        $('lc').textContent = mis || '';
        if (k != liveKey) {
          liveKey = k;
          if (F.tab == 'live') {
            const a = document.activeElement,
              hold = $('list').contains(a) && shown.find((p) => p.el?.contains(a));
            filter(true);
            if (!$('filt').hidden) catList();
            hold?.el?.firstElementChild.focus();
          } else draw();
          panel();
        }
        if (fresh.length && !trip && !busy) {
          const o = fresh.find((p) => p.g == 'o');
          say(
            o
              ? 'New objective on your map.'
              : fresh.length == 1
                ? i18n.newMission(displayName(fresh[0]))
                : i18n.newMissions(fresh.length),
          );
        }
      }
    } catch {}
  setTimeout(pollLive, 1500);
}
/* keep distances fresh; reorder only when nobody is using the list */
let rowAt = null;
function moved2() {
  if (!me) return;
  const b = $('list');
  if (isProg()) {
    if (!rowAt || dist(me, rowAt) > 25) {
      rowAt = me;
      progress();
    }
    return;
  }
  if (
    F.sort == 'near' &&
    sortAt &&
    dist(me, sortAt) > 150 &&
    b.scrollTop < 4 &&
    !b.contains(document.activeElement) &&
    !b.matches(':hover')
  ) {
    rowAt = me;
    return filter(true);
  }
  if (!rowAt || dist(me, rowAt) > 25) {
    rowAt = me;
    for (const p of renderedItems) setText(rowCache.get(p).sub, under(p));
  }
}
window.addEventListener('pagehide', () => noteStore.flush());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) noteStore.flush();
  else refreshProgress();
});
/* map: game units; tile level z has 2^(z-5) pixels a unit, its corner at -16384, 16384 */
const cv = $('map'),
  cx = cv.getContext('2d'),
  v = { x: -1900, y: 600, s: 0.05 },
  T = new Map();
let W = 1,
  H = 1,
  frame = 0;
const sx = (x) => (x - v.x) * v.s + W / 2,
  sy = (y) => H / 2 - (y - v.y) * v.s;
function tile(z, y, x, get) {
  const r = R[z];
  if (y < r[0] || y > r[1] || x < r[2] || x > r[3]) return;
  const k = z + ',' + y + ',' + x;
  let t = T.get(k);
  if (!t && get) {
    t = new Image();
    t.decoding = 'async';
    wait(1);
    t.onload = () => {
      t.ok = true;
      wait(-1);
      draw();
    };
    t.onerror = () => {
      wait(-1);
      setTimeout(() => {
        T.delete(k);
        draw();
      }, 4000);
    };
    t.src = `/t/${z}/${y}/${x}`;
    T.set(k, t);
    if (T.size > 500)
      for (const [o, i] of T) {
        if (o[0] != '0' && i.ok) {
          if (i.src) T.delete(o);
          if (T.size <= 420) break;
        }
      }
  } else if (t && get) {
    T.delete(k);
    T.set(k, t);
  }
  return t && t.ok ? t : null;
}
let left = 0,
  leftT = 0;
function wait(n) {
  left += n;
  if (!left) {
    clearTimeout(leftT);
    leftT = 0;
    $('tl').hidden = true;
  } else if (!leftT) leftT = setTimeout(() => ($('tl').hidden = !left), 350);
}
function land(d) {
  const z = Math.max(0, Math.min(6, Math.ceil(Math.log2(v.s * d) + 5 - 0.35))),
    u = 256 * 2 ** (5 - z),
    x0 = Math.floor((v.x - W / 2 / v.s + 16384) / u),
    x1 = Math.floor((v.x + W / 2 / v.s + 16384) / u),
    y0 = Math.floor((16384 - v.y - H / 2 / v.s) / u),
    y1 = Math.floor((16384 - v.y + H / 2 / v.s) / u);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const L = Math.round(sx(x * u - 16384) * d) / d,
        Q = Math.round(sx((x + 1) * u - 16384) * d) / d,
        A = Math.round(sy(16384 - y * u) * d) / d,
        B = Math.round(sy(16384 - (y + 1) * u) * d) / d;
      let t = tile(z, y, x, true);
      if (t) {
        cx.drawImage(t, L, A, Q - L, B - A);
        continue;
      }
      for (let k = 1; k <= z; k++) {
        const q = 2 ** k;
        t = tile(z - k, Math.floor(y / q), Math.floor(x / q), k == z);
        if (t) {
          const c = 256 / q;
          cx.drawImage(t, (x % q) * c, (y % q) * c, c, c, L, A, Q - L, B - A);
          break;
        }
      }
    }
}
/* which places get their icon at this zoom: worked out for the whole map, so nothing flickers while it moves. The rest are dots. */
const DULL = [
    'Infrastructure',
    'Industrial',
    'Neighborhoods',
    'Offices',
    'Airports',
    'Other',
    'Services',
    'Discoverables',
  ],
  base = () =>
    F.tab == 'live'
      ? all.filter(
          (p) => p.k == 'places' && ((!DULL.includes(p.c) && !F.off.includes(hue(p))) || p.m & 1 || p == sel),
        )
      : shown;
let spot = {},
  icons = new Set();
function place() {
  const z = v.s,
    list = shown,
    k =
      spot.z == z &&
      spot.list == list &&
      spot.live == liveKey &&
      spot.tab == F.tab &&
      spot.sel == sel &&
      spot.off == F.off.join();
  if (k) return;
  const on = [...live, ...pins];
  spot = { z, list, live: liveKey, tab: F.tab, sel, off: F.off.join() };
  icons = new Set();
  const gap = (z > 0.4 ? 25 : 23) / z,
    cell = new Map(),
    key2 = (a, b) => a * 100003 + b,
    free = (p, d) => {
      const a = Math.floor(p.x / gap),
        b = Math.floor(p.y / gap);
      for (let i = -1; i < 2; i++)
        for (let j = -1; j < 2; j++)
          for (const o of cell.get(key2(a + i, b + j)) || [])
            if (Math.hypot(o.x - p.x, o.y - p.y) < d) return false;
      return true;
    },
    put = (p) => {
      const c = key2(Math.floor(p.x / gap), Math.floor(p.y / gap));
      cell.has(c) ? cell.get(c).push(p) : cell.set(c, [p]);
    };
  on.forEach(put);
  const rank = (p) => (p == sel ? 0 : p.m & 1 ? 1 : DULL.includes(p.c) ? 3 : 2);
  for (const p of base()
    .filter((p) => !p.g)
    .map((p) => [rank(p), p])
    .sort((a, b) => a[0] - b[0] || a[1].id - b[1].id)
    .map((a) => a[1]))
    if (p == sel || free(p, gap)) {
      put(p);
      icons.add(p);
    }
}
let seaColor = '';
function readSeaColor() {
  seaColor = getComputedStyle(document.documentElement).getPropertyValue('--sea').trim() || '#2f90b0';
}
function draw() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!seaColor) readSeaColor();
      const d = devicePixelRatio || 1,
        acc = '#e0255c';
      cx.setTransform(d, 0, 0, d, 0, 0);
      cx.fillStyle = seaColor;
      cx.fillRect(0, 0, W, H);
      if (tiles) land(d);
      place();
      const big = v.s > 0.4,
        IR = big ? 11 : 9.5,
        put = (n, X, Y, z, c) => {
          cx.save();
          cx.translate(X - z / 2, Y - z / 2);
          cx.scale(z / 24, z / 24);
          cx.strokeStyle = c;
          cx.lineWidth = 2.1;
          cx.lineCap = cx.lineJoin = 'round';
          cx.stroke(glyph(n));
          cx.restore();
        };
      const r = Math.min(6, Math.max(1.8, 2 + v.s * 7));
      cx.lineWidth = r > 3 ? 1.5 : 1;
      cx.fillStyle = '#fff';
      cx.strokeStyle = '#1a1614';
      const seen = (X, Y) => X > -12 && Y > -12 && X < W + 12 && Y < H + 12;
      if (F.tab != 'live')
        for (const p of shown) {
          if (p.g || icons.has(p)) continue;
          const X = sx(p.x),
            Y = sy(p.y);
          if (!seen(X, Y)) continue;
          cx.fillStyle = p.m & 1 ? acc : p.m & 2 ? '#8b8480' : '#fff';
          cx.beginPath();
          cx.arc(X, Y, r, 0, 7);
          cx.fill();
          cx.stroke();
        }
      cx.lineWidth = 1.5;
      for (const p of icons) {
        const X = sx(p.x),
          Y = sy(p.y);
        if (!seen(X, Y)) continue;
        const h = p.m & 1 ? acc : p.m & 2 ? '#6f6965' : hue(p);
        cx.fillStyle = h || '#fff';
        cx.strokeStyle = h ? '#fff' : '#1a1614';
        cx.beginPath();
        cx.arc(X, Y, IR, 0, 7);
        cx.fill();
        cx.stroke();
        put(p.ic, X, Y, IR * 1.35, h ? '#fff' : '#1a1614');
      }
      const isPolice = trainer.isPoliceOnMap();
      for (const p of dots) {
        const X = sx(p.x),
          Y = sy(p.y),
          law = p.heli || (p.near && isPolice);
        if (!seen(X, Y)) continue;
        cx.strokeStyle = '#fff';
        cx.fillStyle = law ? '#1f56d8' : '#1a1614';
        cx.lineWidth = 2;
        cx.beginPath();
        cx.arc(X, Y, p.heli ? 11 : law ? 8 : 5, 0, 7);
        cx.fill();
        cx.stroke();
        if (law) put(p.heli ? 'heli' : 'shield', X, Y, p.heli ? 15 : 11, '#fff');
      }
      cx.fillStyle = '#fff';
      cx.strokeStyle = '#1a1614';
      const onMap = [...(F.tab == 'live' ? shown : live), ...pins];
      for (const p of [...onMap].reverse()) {
        const X = sx(p.x),
          Y = sy(p.y),
          R = p.g == 'o' || p.g == 'm' ? 12 : 11;
        cx.save();
        cx.translate(X, Y);
        cx.beginPath();
        if (p.g == 'o' || p.g == 'm' || p.g == 's') {
          cx.rotate(Math.PI / 4);
          cx.roundRect(-R * 0.85, -R * 0.85, R * 1.7, R * 1.7, 3);
        } else if (p.g == 'w' || p.g == 'h' || p.g == 'p') cx.arc(0, 0, R, 0, 7);
        else cx.roundRect(-R, -R, R * 2, R * 2, 6);
        cx.strokeStyle = '#fff';
        cx.lineWidth = p.way ? 7 : 4;
        cx.stroke();
        cx.fillStyle = p.g == 'a' || p.g == 'v' ? '#1a1614' : p.g == 's' ? '#6f6965' : acc;
        cx.fill();
        cx.restore();
        if (p.ic) put(p.ic, X, Y, 14, '#fff');
        else {
          cx.fillStyle = '#fff';
          cx.font = '700 13px Archivo,system-ui,sans-serif';
          cx.textAlign = 'center';
          cx.fillText(p.let, X, Y + 4.5);
          cx.textAlign = 'start';
        }
      }
      cx.fillStyle = '#fff';
      cx.strokeStyle = '#1a1614';
      const tags = v.s > 0.06 ? onMap.filter((p) => p.g == 'o' || p.g == 'm') : [],
        hot = [...new Set([sel, hover, ...tags])].filter((p) => p && p.k);
      if (v.s > 0.45 || hot.length) {
        cx.font = '600 13px Archivo,system-ui,sans-serif';
        cx.lineWidth = 3.5;
        cx.lineJoin = 'round';
        const used = [];
        for (const p of [...hot, ...(v.s > 0.45 ? icons : [])]) {
          const X = sx(p.x) + (p.g ? (p == sel ? 27 : 20) : p == sel ? 20 : icons.has(p) ? IR + 4 : r + 5),
            Y = sy(p.y) + 4;
          if (X < 0 || Y < 0 || X > W || Y > H) continue;
          const lbl = displayName(p);
          const w = cx.measureText(lbl).width + 12;
          if (used.some((u) => Math.abs(u[1] - Y) < 17 && X < u[0] + u[2] && u[0] < X + w)) continue;
          used.push([X, Y, w]);
          cx.strokeText(lbl, X, Y);
          cx.fillText(lbl, X, Y);
        }
      }
      if (sel) {
        for (const [w, s] of [
          [6, '#fff'],
          [3, acc],
        ]) {
          cx.strokeStyle = s;
          cx.lineWidth = w;
          cx.beginPath();
          cx.arc(sx(sel.x), sy(sel.y), sel.g ? 21 : sel.k ? 14 : 11, 0, 7);
          cx.stroke();
        }
      }
      if (me) {
        cx.save();
        cx.translate(sx(me.x), sy(me.y));
        cx.rotate(me.h);
        cx.fillStyle = acc;
        cx.strokeStyle = '#fff';
        cx.lineWidth = 4;
        cx.lineJoin = 'round';
        cx.beginPath();
        cx.moveTo(0, -14);
        cx.lineTo(10, 11);
        cx.lineTo(0, 6);
        cx.lineTo(-10, 11);
        cx.closePath();
        cx.stroke();
        cx.fill();
        cx.restore();
      }
    });
}
function size() {
  W = cv.clientWidth;
  H = cv.clientHeight;
  const d = devicePixelRatio || 1;
  cv.width = W * d;
  cv.height = H * d;
  draw();
}
new ResizeObserver(size).observe(cv);
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => {
  readSeaColor();
  draw();
});
document.fonts.ready.then(draw);
function hold() {
  v.x = Math.max(-14000, Math.min(14000, v.x));
  v.y = Math.max(-14000, Math.min(14000, v.y));
  draw();
}
function zoom(f, X = W / 2, Y = H / 2) {
  if (follow) {
    X = W / 2;
    Y = H / 2;
  }
  const x = v.x + (X - W / 2) / v.s,
    y = v.y - (Y - H / 2) / v.s;
  v.s = Math.min(5, Math.max(0.025, v.s * f));
  v.x = x - (X - W / 2) / v.s;
  v.y = y + (Y - H / 2) / v.s;
  hold();
}
function setFollow(f) {
  follow = f;
  $('me').setAttribute('aria-pressed', f);
}
$('zi').onclick = () => zoom(1.6);
$('zo').onclick = () => zoom(1 / 1.6);
$('me').onclick = () => {
  if (!me) return;
  setFollow(!follow);
  if (follow) {
    v.x = me.x;
    v.y = me.y;
    v.s = Math.max(v.s, 0.6);
    draw();
  }
};
cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.offsetX, e.offsetY);
  },
  { passive: false },
);
const at = (X, Y) => ({
  n: 'Point on the map',
  c: 'Lands on the ground here',
  x: v.x + (X - W / 2) / v.s,
  y: v.y - (Y - H / 2) / v.s,
});
function near(X, Y) {
  let b = null,
    bd = 14;
  for (const p of new Set([...(F.tab == 'live' ? icons : live), ...pins, ...shown])) {
    const d = Math.hypot(sx(p.x) - X, sy(p.y) - Y);
    if (d < bd) {
      bd = d;
      b = p;
    }
  }
  return b;
}
function hit(X, Y) {
  pick(near(X, Y) || at(X, Y));
}
cv.addEventListener('pointermove', (e) => {
  if (P.size || e.pointerType == 'touch') return;
  const h = near(e.offsetX, e.offsetY);
  if (h != hover) {
    hover = h;
    cv.style.cursor = h ? 'pointer' : '';
    draw();
  }
});
cv.onpointerleave = () => {
  if (hover) {
    hover = null;
    draw();
  }
};
cv.onkeydown = (e) => {
  const s = 80 / v.s,
    k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
  if (k) {
    setFollow(false);
    v.x += k[0];
    v.y += k[1];
    hold();
  } else if (e.key == '+' || e.key == '=') zoom(1.6);
  else if (e.key == '-') zoom(1 / 1.6);
  else if (e.key == 'Enter') hit(W / 2, H / 2);
  else if (e.key == 'Escape') pick(null);
  else return;
  e.preventDefault();
};
const P = new Map();
let moved = 0;
cv.onpointerdown = (e) => {
  cv.setPointerCapture(e.pointerId);
  if (!P.size) moved = 0;
  P.set(e.pointerId, [e.offsetX, e.offsetY]);
};
cv.onpointermove = (e) => {
  const a = P.get(e.pointerId);
  if (!a) return;
  const n = [e.offsetX, e.offsetY];
  moved += Math.hypot(n[0] - a[0], n[1] - a[1]);
  P.set(e.pointerId, n);
  if (P.size == 1) {
    if (moved > 6) setFollow(false);
    if (!follow) {
      v.x -= (n[0] - a[0]) / v.s;
      v.y += (n[1] - a[1]) / v.s;
      hold();
    }
  } else {
    const o = [...P].find((p) => p[0] != e.pointerId)[1];
    moved = 99;
    zoom(
      Math.hypot(n[0] - o[0], n[1] - o[1]) / Math.max(1, Math.hypot(a[0] - o[0], a[1] - o[1])),
      (n[0] + o[0]) / 2,
      (n[1] + o[1]) / 2,
    );
  }
};
cv.onpointercancel = (e) => P.delete(e.pointerId);
cv.onpointerup = (e) => {
  if (P.delete(e.pointerId) && !P.size && moved <= 6) hit(e.offsetX, e.offsetY);
};
function relocalize() {
  i18n.applyStatic();
  for (const p of all) if (p.unnamed) p.n = i18n.tr('Unnamed place');
  for (const p of live) {
    p.low = (
      i18n.searchText(p.n) +
      ' ' +
      i18n.searchText(p.who) +
      ' ' +
      p.c +
      ' ' +
      trPlaceCat(p, 'ru') +
      ' ' +
      trPlaceCat(p, 'uk') +
      ' ' +
      (told.get(p.t) || '')
    ).toLowerCase();
  }
  if (!$('stars').hidden) {
    const stitle = i18n.wantedStars(wasStars);
    $('stars').title = stitle;
    $('stars').setAttribute('aria-label', stitle);
  }
  progRows = null;
  stKey = '';
  stepKey = '';
  buildChips();
  if (!$('filt').hidden) catList();
  filter(true);
  panel();
  trainer.relocalize();
  draw();
}
$('lang').onchange = () => {
  i18n.setLang($('lang').value);
  relocalize();
};
function start() {
  i18n.applyStatic();
  buildChips();
  filter();
  panel();
  poll();
  refreshProgress().then(pollLive);
}
