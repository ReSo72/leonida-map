/* Commands are FIFO and run before background scans. Session resets and user
 * edits invalidate older background responses before they can enter the cache. */
function createMenuQueue() {
  const known = new Map();
  const urgent = [];
  const background = [];
  const pending = new Map();
  const failed = { ok: false, message: 'The PS5 did not answer.' };
  const obsolete = { cancelled: true };
  let active = false;
  let session = 0;
  let revision = 0;

  const pathText = (steps) => steps.join('/');
  const rowKey = (steps, id) => pathText(steps) + ':' + id;
  const hasPendingRow = (steps, id) => pending.has(rowKey(steps, id));

  function enqueue(queue, task) {
    return new Promise((resolve) => {
      queue.push({ task, resolve });
      runNext();
    });
  }
  async function runNext() {
    if (active) return;
    active = true;
    try {
      while (urgent.length || background.length) {
        const job = urgent.shift() || background.shift();
        try {
          job.resolve(await job.task());
        } catch {
          job.resolve(failed);
        }
      }
    } finally {
      active = false;
    }
  }

  async function requestJson(url, options) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
    const body = await response.json();
    if (!body || typeof body !== 'object') return failed;
    return { responseOk: response.ok, body };
  }

  function validPage(body) {
    return (
      Array.isArray(body?.rows) &&
      body.rows.every((row) => row && typeof row.kind === 'string' && (row.kind === 'section' || typeof row.id === 'string'))
    );
  }

  async function fetchPage(steps, valid) {
    const key = pathText(steps);
    if (!valid()) return obsolete;
    const result = await requestJson('/menu?p=' + key);
    if (!valid()) return obsolete;
    if (result === failed) return failed;
    const { responseOk, body } = result;
    if (!responseOk || !validPage(body))
      return { ok: false, message: body.message || body.problem || body.msg || failed.message };
    const page = { ...body, steps: [...steps] };
    known.set(key, page);
    return page;
  }

  function load(steps, isUrgent) {
    const epoch = session;
    const at = revision;
    const valid = () => session === epoch && (isUrgent || revision === at);
    return enqueue(isUrgent ? urgent : background, () => fetchPage(steps, valid));
  }

  async function change(steps, row, value) {
    const epoch = session;
    const id = rowKey(steps, row.id);
    revision++;
    pending.set(id, (pending.get(id) || 0) + 1);
    try {
      return await enqueue(urgent, async () => {
        if (epoch !== session) return obsolete;
        const key = pathText(steps);
        const current = known.get(key)?.rows.find((r) => r.id === row.id);
        if (!current || current.available === false || current.kind !== row.kind || current.label !== row.label)
          return { ok: false, message: 'The rows changed. Try again.' };
        const payload = value === undefined ? { path: key, row: current.id } : { path: key, row: current.id, value };
        const result = await requestJson(value === undefined ? '/press' : '/set', {
          method: 'POST',
          headers: { 'X-Leonida': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (epoch !== session) return obsolete;
        if (result === failed) return failed;
        const { responseOk, body } = result;
        const ok = responseOk && body.ok !== false;
        const message = body.message || body.problem || body.msg || (ok ? '' : failed.message);
        const refreshed = await fetchPage(steps, () => session === epoch);
        if (refreshed.cancelled) return obsolete;
        return {
          ok,
          message,
          page: refreshed.rows ? refreshed : null,
        };
      });
    } finally {
      const left = pending.get(id) - 1;
      if (left) pending.set(id, left);
      else pending.delete(id);
    }
  }

  function reset() {
    session++;
    revision++;
    known.clear();
  }

  return {
    known,
    pathText,
    hasPendingRow,
    load,
    change,
    reset,
    get busy() {
      return active || pending.size > 0;
    },
    get revision() {
      return revision;
    },
  };
}
