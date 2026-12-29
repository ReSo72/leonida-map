/* Stored pins have a persistent ID in column four. Original three-column
 * rows get the same ID in every client until the next successful save. */
const mapProgress = (() => {
  const saveError = 'Could not save that on the PS5.';
  const loadError = 'Could not load progress.';
  const pendingKey = 'leonidaNoteChanges';
  const headers = { 'X-Leonida': '1' };
  const coordinate = (n) => Number.isFinite(n) && Math.abs(n) < 20000;
  const validPin = (p) =>
    Array.isArray(p) && typeof p[0] === 'string' && coordinate(p[1]) && coordinate(p[2]);
  const validMission = (r) =>
    Array.isArray(r) && typeof r[0] === 'string' && Number.isInteger(r[1]) && coordinate(r[2]) && coordinate(r[3]);
  const validId = (id) => typeof id === 'string' && id.length > 0;
  function validEdit(edit) {
    if (!edit || typeof edit !== 'object') return false;
    if (edit.add) return validPin(edit.add) && validId(edit.add[3]);
    if (edit.remove) return validId(edit.remove);
    if (edit.rename) return validId(edit.rename) && typeof edit.name === 'string';
    return Array.isArray(edit.seen) && edit.seen.every(validMission);
  }

  function decode(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(loadError);
    const { pins = [], seen = [] } = data;
    if (!Array.isArray(pins) || !Array.isArray(seen) || !seen.every(validMission)) throw Error(loadError);
    const unique = new Set();
    const rows = pins.map((p, i) => {
      if (!validPin(p)) throw Error(loadError);
      const id = p[3] ?? 'legacy-' + i;
      if (!validId(id) || unique.has(id)) throw Error(loadError);
      unique.add(id);
      return [p[0], p[1], p[2], id];
    });
    return { ...data, pins: rows, seen };
  }

  /* Only replay local edits after a conflict. An old copy of the list cannot
   * remove somebody else's pins or restore a pin deleted by another device. */
  function apply(data, edits) {
    const pins = new Map(data.pins.map((p) => [p[3], p]));
    const seen = new Map(data.seen.map((m) => [m[0], m]));
    for (const edit of edits) {
      if (edit.add) {
        if (!pins.has(edit.add[3])) pins.set(edit.add[3], edit.add);
      } else if (edit.remove) pins.delete(edit.remove);
      else if (edit.rename && pins.has(edit.rename)) {
        const p = pins.get(edit.rename);
        pins.set(edit.rename, [edit.name, p[1], p[2], p[3]]);
      } else if (edit.seen) {
        for (const row of edit.seen) {
          const old = seen.get(row[0]);
          if (old) seen.set(row[0], [row[0], old[1] | row[1], ...row.slice(2)]);
          else seen.set(row[0], row);
        }
      }
    }
    return { ...data, pins: [...pins.values()], seen: [...seen.values()].slice(-300) };
  }

  function notes({ update, error, maxBytes }) {
    let tag = '', remote = { pins: [], seen: [] }, edits = [], running = null, timer = 0;
    let reload = true, reported = '', sending = 0;
    const encode = new TextEncoder();
    let saved;
    try { saved = sessionStorage.getItem(pendingKey); } catch {}
    if (saved) {
      try {
        const stored = JSON.parse(saved);
        if (!Array.isArray(stored)) throw Error(loadError);
        edits = stored.filter(validEdit);
        if (edits.length !== stored.length) report(loadError);
      } catch {
        report(loadError);
      }
      remember();
    }
    function remember() {
      try {
        if (edits.length) sessionStorage.setItem(pendingKey, JSON.stringify(edits));
        else sessionStorage.removeItem(pendingKey);
      } catch {
        // Private browsing can disable storage. The network write still runs.
      }
    }
    function report(message) {
      if (reported !== message) error(message);
      reported = message;
    }

    async function sync() {
      let conflicts = 0;
      while (reload || edits.length) {
        if (reload) {
          reload = false;
          const response = await fetch('/notes', { signal: AbortSignal.timeout(4000) });
          if (!response.ok) throw Error(loadError);
          const etag = response.headers.get('ETag');
          if (!etag) throw Error('Reload the map before saving.');
          if (tag !== etag) {
            remote = decode(await response.json());
            tag = etag;
            update(apply(remote, edits));
          }
          if (!edits.length) continue;
        }

        const count = edits.length;
        const merged = apply(remote, edits);
        const body = JSON.stringify(merged);
        if (body === JSON.stringify(remote)) {
          // The previous request may have succeeded even though its reply was lost.
          edits.splice(0, count);
          remember();
          continue;
        }
        if (encode.encode(body).length > maxBytes) {
          report('Too much to save.');
          return false;
        }
        sending = count;
        const response = await fetch('/notes', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': tag },
          body,
          keepalive: true,
          signal: AbortSignal.timeout(6000),
        });
        if (response.status === 412 && ++conflicts <= 4) {
          sending = 0;
          reload = true;
          continue;
        }
        const next = response.headers.get('ETag');
        if (!response.ok || !next || !(await response.json()).ok) throw Error(saveError);
        tag = next;
        remote = merged;
        edits.splice(0, count);
        sending = 0;
        remember();
        conflicts = 0;
      }
      reported = '';
      return true;
    }

    function flush() {
      clearTimeout(timer);
      if (!running && !reload && !edits.length) return Promise.resolve(true);
      if (!running) {
        running = sync()
          .catch((e) => {
            reload = true;
            report(e.message === 'Reload the map before saving.' ? e.message : edits.length ? saveError : loadError);
            return false;
          })
          .finally(() => { running = null; sending = 0; });
      }
      return running;
    }
    function change(edit) {
      if (!validEdit(edit)) {
        error(saveError);
        return false;
      }
      const next = apply(remote, [...edits, edit]);
      const size = encode.encode(JSON.stringify(next)).length;
      if (size > maxBytes && !edit.remove &&
          size >= encode.encode(JSON.stringify(apply(remote, edits))).length) {
        error('Too much to save.');
        return false;
      }
      // Never replace a rename already included in an in-flight request.
      if (edit.rename && edits.length > sending && edits.at(-1).rename === edit.rename)
        edits[edits.length - 1] = edit;
      else edits.push(edit);
      remember();
      clearTimeout(timer);
      if (edit.rename) timer = setTimeout(flush, 300);
      else flush();
      return true;
    }
    return {
      change, flush,
      refresh() {
        reload = true;
        return flush();
      },
    };
  }

  /* Commits to one place are ordered. Only the affected flag is sent so that
   * independent browsers can star a place and mark it found concurrently. */
  function marks({ catalogue, count, update, error }) {
    const pending = new Map();
    // The previous screen value may itself be an unconfirmed click.
    const confirmed = new Uint8Array(count);
    let generation = 0, refreshing = false, failed = false;
    async function refresh() {
      if (refreshing || pending.size) return;
      refreshing = true;
      const at = generation;
      try {
        const response = await fetch('/marks', { signal: AbortSignal.timeout(4000) });
        const text = await response.text();
        if (!response.ok || text.length !== count || /[^0-3]/.test(text)) throw Error(loadError);
        if (at === generation) {
          for (let i = 0; i < count; i++) confirmed[i] = Number(text[i]);
          update(text);
        }
        failed = false;
      } catch {
        if (!failed) error(loadError);
        failed = true;
      } finally {
        refreshing = false;
      }
    }

    async function set(index, bit, enabled, result) {
      generation++;
      const previous = pending.get(index);
      const submit = async () => {
        const url = '/mark?n=' + index + '&bit=' + bit + '&v=' + Number(enabled) + '&c=' + catalogue;
        const response = await fetch(url, {
          method: 'POST', headers, keepalive: true, signal: AbortSignal.timeout(6000),
        });
        const body = await response.json();
        if (!response.ok || !body.ok || !Number.isInteger(body.value) || body.value < 0 || body.value > 3)
          throw Error(saveError);
        confirmed[index] = body.value;
      };
      const task = previous ? previous.then(submit, submit) : submit();
      pending.set(index, task);
      try {
        await task;
      } catch {
        error(saveError);
      } finally {
        if (pending.get(index) === task) {
          pending.delete(index);
          result(confirmed[index]);
        }
      }
    }
    return { refresh, set };
  }

  return { notes, marks };
})();
